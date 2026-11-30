// Reading players' email replies. JavaScript only (runs in the n8n "WhosOn Weekly B" Code nodes,
// pasted by hand: change both together). tests/test_replies.py runs it in Node.js.

const STATUSES = ['available', 'unavailable', 'conditional', 'unknown'];

// The match a reply belongs to, from the tag in the subject: "Re: Can you play ...? [WhosOn 2026-12-06]".
function matchKey(subject) {
  const m = /\[WhosOn ([0-9]{4}-[0-9]{2}-[0-9]{2}(?:-[a-z0-9]+)?)\]/.exec(String(subject || ''));
  return m ? m[1] : null;
}

// People see a shorter reference, "(ref 1206-d1bff8)" (month, day, team). The Gmail nodes apply this.
const friendlyMatchRef = (subject) => subject.replace(/\[WhosOn [0-9]{4}-([0-9]{2})-([0-9]{2})-([a-z0-9]+)\]/, '(ref $1$2-$3)');

// Whether a reply's subject belongs to this match, in either form.
function subjectIsFor(subject, key) {
  const short = /\(ref ([0-9]{4})-([a-z0-9]+)\)/.exec(String(subject || ''));
  if (short) return key.slice(5, 7) + key.slice(8, 10) === short[1] && key.slice(11) === short[2];
  return matchKey(subject) === key;
}

// Dates are plain 'YYYY-MM-DD' strings in Atlanta time.
const atlantaDate = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
const addDays = (date, n) => new Date(Date.parse(date + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);

// Monday's email is only sent when a team plays in the next six days, so nothing goes out off season.
const matchThisWeek = (date, today) => date > today && date <= addDays(today, 6);

// Replies are due Wednesday 11:59 PM of the week the email goes out.
function deadline(today) {
  const weekday = new Date(today + 'T12:00:00Z').getUTCDay(); // 0 Sunday ... 3 Wednesday
  return addDays(today, (3 - weekday + 7) % 7);
}
const isLate = (repliedAtIso, due) => atlantaDate(repliedAtIso) > due;

// Some mail apps (iPhone Mail among them) send replies with no plain-text part, so read the HTML instead.
// Everything from the first quoted block on is our own email, and is dropped.
function htmlText(html) {
  return String(html || '').split(/<blockquote/i)[0].replace(/<(head|style|script)[\s\S]*?<\/\1>/gi, '').replace(/<br[^>]*>|<\/(div|p|li|tr)>/gi, '\n').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ').replace(/&#39;|&apos;/gi, "'").replace(/&quot;/gi, '"').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&amp;/gi, '&');
}

// Only what the player typed: cut the quoted email, signatures and phone footers.
function newText(body) {
  const out = [];
  for (const line of String(body || '').replace(/\r/g, '').split('\n')) {
    const t = line.trim();
    if (t.startsWith('>') || /^On .{5,}(wrote:)?$/.test(t) && /[0-9]{4}|wrote:/.test(t)) break;
    if (/^_{10,}$/.test(t) || /^From: .*WhosOn/i.test(t) || t === '--' || /^Sent from my /i.test(t) || /^-+ ?(Original|Forwarded) [Mm]essage/.test(t)) break;
    out.push(line);
  }
  return out.join('\n').trim().slice(0, 1000);
}

// The model's JSON, checked. Anything unreadable becomes "unknown" so a person looks at it.
function readModel(text) {
  let got = {};
  try { got = JSON.parse(String(text).slice(String(text).indexOf('{'), String(text).lastIndexOf('}') + 1)); } catch (e) { got = {}; }
  const status = STATUSES.includes(got.status) ? got.status : 'unknown';
  const confidence = typeof got.confidence === 'number' && got.confidence >= 0 && got.confidence <= 1 ? got.confidence : 0;
  const unsure = status === 'unknown' || confidence < 0.8;
  return {
    status: unsure ? 'unknown' : status,
    time_window: got.time_window ? String(got.time_window).replace(/^from ([0-9]{1,2}:[0-9]{2})$/i, 'after $1') : '',
    conditions: got.conditions ? String(got.conditions) : '',
    confidence,
    follow_up: unsure ? String(got.follow_up || 'Just to confirm, can you play this match?') : '',
  };
}

// One list for the captain. rows: everyone who was asked, with their latest status.
function whoIsOn(rows) {
  const groups = [['In', 'available'], ['In, with a condition', 'conditional'], ['Out', 'unavailable'], ['Not sure (ask again)', 'unknown'], ['No reply yet', 'no reply']];
  const lines = [];
  for (const [title, status] of groups) {
    const these = rows.filter((r) => r.status === status);
    if (!these.length) continue;
    lines.push(`${title} (${these.length})`);
    for (const r of these) {
      const detail = [r.time_window, r.conditions].filter(Boolean).join(', ');
      const late = r.late === 'yes' ? ' (after the deadline)' : '';
      const said = r.reply_text ? ` - said: "${r.reply_text.replace(/\s+/g, ' ')}"` : '';
      lines.push(`  ${r.player_name}${detail ? ' [' + detail + ']' : ''}${said}${late}`);
      if (r.follow_up) lines.push(`    Suggested follow-up (not sent): ${r.follow_up}`);
    }
  }
  return lines.join('\n') || 'Nobody has been asked yet.';
}
