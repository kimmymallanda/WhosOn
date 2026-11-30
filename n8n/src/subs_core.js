// Finding a sub after a late drop. JavaScript only (pasted by hand into the n8n "WhosOn Subs" workflow: change
// both). tests/test_subs.py runs it in Node.js. It decides who gets which email; it sends nothing itself.
// Captain's rule: every eligible player on the bench is asked, the first clear yes gets the spot, the others are told.
// Rule IV.D: a player not on the lineup may take an open spot; nobody is moved. Movement and sandbagging (III.E)
// are checked against confirmed scorecards only.

const AGENT = 'tenniscaptainagent@gmail.com';
const esc = (s) => String(s === null || s === undefined ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const longDate = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' });

function box(heading, inner) {
  return '<div style="background:#eef2ea;padding:24px 12px;font-family:Helvetica,Arial,sans-serif;color:#17251d"><div style="max-width:580px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden"><div style="background:#1f5d46;padding:18px 28px"><span style="display:inline-block;width:26px;height:26px;border-radius:50%;background:#d7ef3f;vertical-align:middle;margin-right:10px"></span><span style="vertical-align:middle;font-size:24px;font-weight:800;color:#ffffff">WhosOn</span><div style="color:#ffffff;font-size:14px;margin-top:6px">The premier sports scheduling agent. No more back-and-forth to confirm who can play.</div></div><div style="height:5px;background:#d7ef3f"></div><div style="padding:28px;font-size:15px;line-height:1.55"><h1 style="margin:0 0 14px;font-size:22px;line-height:1.25">' + esc(heading) + '</h1>' + inner + '</div></div></div>';
}

// The reference that ties a reply to a request: "(ref 6d79-1)" in subjects, or the older "[WhosOn sub <id> c1]".
const candidateTag = /(?:\[WhosOn sub |\(ref )([a-z0-9]+)(?: c|-)([0-9]{1,2})[\])]/;
// Applied by the Gmail node, so people see a short reference instead of the long internal one.
const friendlySubject = (subject) => subject.replace(/\[WhosOn sub [a-z0-9]*?([a-z0-9]{1,4}) c([0-9]+)\]/, '(ref $1-$2)');

// Which inbox messages matter, oldest first. messages: [{ id, from, subject, text, date }]
function sortMessages(messages, lineup, subs, today) {
  const out = [];
  const newest = {}; // newest message id for each person and request
  const sorted = [...messages].sort((a, b) => (a.date < b.date ? -1 : 1));
  const key = (t, from) => t[1].slice(-4) + ' ' + t[2] + ' ' + from;
  for (const m of sorted) { const t = candidateTag.exec(m.subject); if (t) newest[key(t, m.from)] = m.id; }
  for (const m of sorted) {
    const tag = candidateTag.exec(m.subject);
    if (tag) {
      const row = subs.find((r) => String(r.sub_id).endsWith(tag[1]) && r.cand_no === Number(tag[2]) && r.cand_email === m.from);
      const drop = row && subs.find((r) => r.sub_id === row.sub_id && r.cand_no === 0);
      if (!drop || row.msg_id === newest[key(tag, m.from)]) continue; // nothing new
      if (drop.status === 'open') { out.push({ ...m, type: 'reply', sub_id: row.sub_id, cand_no: row.cand_no }); continue; }
      if (row.status !== 'chosen' || m.id !== newest[key(tag, m.from)]) continue; // a chosen sub may drop out too
    }
    const spot = lineup.find((l) => l.line >= 1 && l.player_email === m.from && l.match_key.slice(0, 10) >= today && m.date > l.saved_at);
    if (spot && m.text !== '' && !subs.some((r) => r.msg_id === m.id || (r.cand_no === 0 && r.status === 'open' && r.match_key === spot.match_key && r.out_name === spot.player_name)) && !out.some((o) => o.type === 'maybe_drop' && o.match_key === spot.match_key && o.player_name === spot.player_name)) out.push({ ...m, type: 'maybe_drop', match_key: spot.match_key, player_name: spot.player_name });
  }
  return out;
}

const pairKey = (pair) => [...pair].sort().join('|');

// rows: confirmed scorecard rows for one team, as in movement_core.js.
function historyState(rows) {
  const newest = {};
  for (const r of rows) if (!newest[r.match_date] || r.card_id > newest[r.match_date]) newest[r.match_date] = r.card_id;
  const s = { lastLine: {}, pairLast: {}, record: {}, dates: Object.keys(newest).sort() };
  for (const date of s.dates) {
    for (const r of rows.filter((x) => x.match_date === date && x.card_id === newest[date] && x.line >= 1)) {
      const pair = [r.player1, r.player2];
      const key = pairKey(pair);
      s.pairLast[key] = r.line;
      s.record[key] = s.record[key] || [0, 0];
      if (r.won === 'yes') s.record[key][0] += 1;
      if (r.won === 'no') s.record[key][1] += 1;
      for (const p of pair) s.lastLine[p] = r.line;
    }
  }
  return s;
}

const teamState = (history, matchKey) => historyState(history.filter((r) => r.status === 'confirmed' && String(r.team_id).slice(0, 6).toLowerCase() === matchKey.slice(11) && r.match_date < matchKey.slice(0, 10)));

// '' when `name` may take the open spot on drop.line, otherwise the reason. gone: others who dropped and are not replaced.
function whyNot(name, drop, lineup, gone, state) {
  const here = lineup.filter((l) => l.match_key === drop.match_key && l.line >= 1 && l.player_name !== drop.out_name && !gone.includes(l.player_name));
  const partner = here.find((l) => l.line === drop.line);
  if (name in state.lastLine && Math.abs(drop.line - state.lastLine[name]) > 2) return 'last played line ' + state.lastLine[name] + ', and a player may move only two lines';
  if (!partner) return '';
  const key = pairKey([name, partner.player_name]);
  if (key in state.pairLast && Math.abs(drop.line - state.pairLast[key]) > 1) return 'last played with ' + partner.player_name + ' at line ' + state.pairLast[key] + ', and a pair may move only one line';
  const moved = (pair, line) => {
    const k = pairKey(pair);
    const last = state.pairLast[k];
    const [w, l] = state.record[k] || [0, 0];
    return { down: last !== undefined && line > last && w > l, up: last !== undefined && line < last && l > w };
  };
  const mine = moved([name, partner.player_name], drop.line);
  const others = [];
  for (let line = 1; line <= 5; line++) {
    const pair = here.filter((l) => l.line === line).map((l) => l.player_name);
    if (line !== drop.line && pair.length === 2) others.push(moved(pair, line));
  }
  if ((mine.down && others.some((o) => o.up)) || (mine.up && others.some((o) => o.down))) return 'would move a winning pair down and a losing pair up (sandbagging)';
  return '';
}

// readings[i] is the model's word for items[i]: 'drop', 'yes', 'no' or 'unsure'.
function planActions(items, readings, lineup, subs, testMode, testTo, history = []) {
  const emails = [];
  const rows = [];
  const lineupChanges = [];
  const all = subs.map((r) => ({ ...r }));
  const now = lineup.map((l) => ({ ...l })); // the lineup as it changes during this run
  const to = (address) => (testMode ? testTo : address);
  const info = (r) => { try { return JSON.parse(r.info); } catch (e) { return {}; } };
  const dateOf = (r) => longDate(info(r).match_date || r.match_key.slice(0, 10));
  const dropOf = (id) => all.find((r) => r.sub_id === id && r.cand_no === 0);
  const candidates = (id) => all.filter((r) => r.sub_id === id && r.cand_no > 0);
  const tagOf = (r) => ' [WhosOn sub ' + r.sub_id + ' c' + r.cand_no + ']';
  const first = (name) => esc(name.split(' ')[0]);
  const gone = (drop) => all.filter((r) => r.cand_no === 0 && r.status === 'open' && r.match_key === drop.match_key && r.sub_id !== drop.sub_id).map((r) => r.out_name);
  const put = (row) => {
    const i = all.findIndex((r) => r.sub_id === row.sub_id && r.cand_no === row.cand_no);
    if (i < 0) all.push(row); else all[i] = row;
    const j = rows.findIndex((r) => r.sub_id === row.sub_id && r.cand_no === row.cand_no);
    if (j < 0) rows.push(row); else rows[j] = row;
  };
  const mail = (address, subject, html, cc) => emails.push({ to: to(address), cc: cc ? to(cc) : '', subject: (testMode ? '[TEST] ' : '') + subject, html });
  const left = (skipped) => (skipped.length ? '<p>Not asked or not used because of ALTA movement rules:<br>' + skipped.map(esc).join('<br>') + '</p>' : '');

  items.forEach((m, n) => {
    if (m.type !== 'maybe_drop') return;
    const spot = now.find((l) => l.match_key === m.match_key && l.player_email === m.from && l.player_name === m.player_name);
    const sub_id = String(m.id).toLowerCase().replace(/[^a-z0-9]/g, '');
    const base = { sub_id, match_key: m.match_key, line: spot.line, out_name: spot.player_name, captain_email: spot.captain_email, info: spot.match_info, msg_id: m.id };
    if (readings[n] !== 'drop') { put({ ...base, cand_no: 0, cand_name: '', cand_email: '', status: 'ignored', reply_text: m.text }); return; }
    const a = info(base);
    const mixed = String(a.league || '').startsWith('Mixed');
    const state = teamState(history, m.match_key);
    put({ ...base, cand_no: 0, cand_name: '', cand_email: '', status: 'open', reply_text: m.text });
    const skipped = [];
    const bench = now.filter((l) => l.match_key === m.match_key && l.line === 0 && (!mixed || l.gender === spot.gender)).filter((p) => {
      const reason = whyNot(p.player_name, base, now, gone(base), state);
      if (reason) skipped.push(p.player_name + ': ' + reason);
      return !reason;
    });
    const date = dateOf(base);
    bench.forEach((p, i) => {
      const row = { ...base, msg_id: '', cand_no: i + 1, cand_name: p.player_name, cand_email: p.player_email, status: 'asked', reply_text: '' };
      put(row);
      mail(p.player_email, 'Can you sub ' + date + '?' + tagOf(row),
        box('Can you sub this ' + date.split(',')[0] + (a.facility ? ' at ' + a.facility : '') + '?',
          '<p>' + first(p.player_name) + ', a spot opened on line ' + spot.line + ' for ' + esc(date) + '.</p><p><b>Reply to this email</b> with yes or no. The first yes gets the spot.</p><p style="font-size:13px;color:#55645a">Your captain is copied.</p>'), spot.captain_email);
    });
    if (!bench.length) mail(spot.captain_email, spot.player_name + ' dropped and no one is ' + (skipped.length ? 'eligible' : 'waiting'), box(spot.player_name + ' cannot play line ' + spot.line, '<p>They wrote: "' + esc(m.text) + '"</p><p>There is no eligible, available player outside the lineup to ask.</p>' + left(skipped)));
  });

  // Each person's answer: their latest clear yes or no. "since" is when their current yes was first sent.
  const answers = {};
  items.forEach((m, n) => {
    if (m.type !== 'reply') return;
    const k = m.sub_id + ' ' + m.cand_no;
    const a = answers[k] || (answers[k] = { sub_id: m.sub_id, cand_no: m.cand_no, status: 'unsure', since: '' });
    const word = readings[n] === 'yes' ? 'yes' : readings[n] === 'no' || readings[n] === 'drop' ? 'no' : '';
    if (word === 'yes' && a.status !== 'yes') a.since = m.date;
    if (word) a.status = word;
    a.msg_id = m.id;
    a.text = m.text;
  });
  const before = {};
  const touched = new Set();
  for (const a of Object.values(answers)) {
    const row = all.find((r) => r.sub_id === a.sub_id && r.cand_no === a.cand_no);
    before[a.sub_id + ' ' + a.cand_no] = row.status;
    const status = a.status === 'unsure' && (row.status === 'yes' || row.status === 'no') ? row.status : a.status;
    put({ ...row, status, msg_id: a.msg_id, reply_text: a.text });
    touched.add(a.sub_id);
  }

  // First clear yes wins.
  const refused = {};
  for (const a of Object.values(answers).filter((x) => x.status === 'yes').sort((x, y) => (x.since < y.since ? -1 : 1))) {
    const drop = dropOf(a.sub_id);
    const chosen = all.find((r) => r.sub_id === a.sub_id && r.cand_no === a.cand_no);
    if (drop.status !== 'open' || now.some((l) => l.match_key === drop.match_key && l.line >= 1 && l.player_name === chosen.cand_name)) continue;
    const state = teamState(history, drop.match_key);
    const reason = whyNot(chosen.cand_name, drop, now, gone(drop), state);
    if (reason) { (refused[a.sub_id] = refused[a.sub_id] || []).push(chosen.cand_name + ': ' + reason); continue; }
    const date = dateOf(drop);
    put({ ...drop, status: 'filled' });
    put({ ...chosen, status: 'chosen' });
    lineupChanges.push({ match_key: drop.match_key, out_name: drop.out_name, in_name: chosen.cand_name, in_email: chosen.cand_email, line: drop.line });
    const spot = now.find((l) => l.match_key === drop.match_key && l.line === drop.line && l.player_name === drop.out_name);
    if (spot) Object.assign(spot, { player_name: chosen.cand_name, player_email: chosen.cand_email });
    mail(chosen.cand_email, "You're in for " + date + tagOf(chosen), box("You're in for " + date, '<p>' + first(chosen.cand_name) + ', you replied first, so line ' + drop.line + ' is yours. Thank you!</p>'), drop.captain_email);
    for (const r of candidates(a.sub_id).filter((x) => x.cand_no !== a.cand_no)) {
      const answeredNo = r.status === 'no';
      put({ ...r, status: 'closed' });
      if (!answeredNo) mail(r.cand_email, 'Sub spot filled for ' + date + tagOf(r), box('You are no longer needed', '<p>Thanks, ' + first(r.cand_name) + '. The sub spot for ' + esc(date) + ' has been filled.</p>'));
    }
    const checked = state.dates.length ? 'Movement rules were checked against ' + state.dates.length + ' confirmed scorecard(s).' : 'No confirmed scorecards yet, so movement rules had nothing to compare against.';
    mail(drop.captain_email, 'Done: ' + chosen.cand_name + ' replaces ' + drop.out_name, box(chosen.cand_name + ' replaces ' + drop.out_name, '<p>Line ' + drop.line + ' for ' + esc(date) + '. ' + esc(chosen.cand_name) + ' replied yes first. The others were told they are not needed.</p><p style="font-size:13px;color:#55645a">' + checked + '</p><p><b>Update your lineup on ALTA and publish it again.</b></p>'));
  }

  // Still open: ask an unclear player once more, and tell the captain only if the captain has to act.
  for (const sub_id of touched) {
    const drop = dropOf(sub_id);
    if (drop.status !== 'open') continue;
    for (const r of candidates(sub_id)) {
      if (r.status !== 'unsure' || before[sub_id + ' ' + r.cand_no] !== 'asked') continue;
      mail(r.cand_email, 'Yes or no for ' + dateOf(drop) + '?' + tagOf(r), box('Can you play? Yes or no', '<p>' + first(r.cand_name) + ', the spot is still open. <b>Reply with yes</b> if you can definitely play, or no if you cannot.</p>'), drop.captain_email);
    }
    const everyoneNo = candidates(sub_id).every((r) => r.status === 'no');
    if (everyoneNo || refused[sub_id]) mail(drop.captain_email, 'Sub replies for line ' + drop.line + ': spot still open', box(drop.out_name + ' is out and the spot is still open', (everyoneNo ? '<p>Everyone who was asked said no.</p>' : '') + left(refused[sub_id] || [])));
  }
  return { emails, rows, lineupChanges };
}

// A chosen sub's time limit is a warning, not a block: a line can run 1 to 3 hours. '' when there is nothing to say.
function timeWarning(window, line, startTimes) {
  const w = /(after|from|until) ([0-9]{1,2}):([0-9]{2})/.exec(String(window || ''));
  if (!w) return '';
  const mins = (t) => Number(t.split(':')[0]) * 60 + Number(t.split(':')[1]);
  const clock = (n) => (Math.floor(n / 60) % 12 || 12) + ':' + String(n % 60).padStart(2, '0') + ' ' + (n < 720 ? 'AM' : 'PM');
  const start = mins(startTimes[Math.min(Math.ceil(line / 2), startTimes.length) - 1]);
  const limit = Number(w[2]) * 60 + Number(w[3]);
  const lead = 'Line ' + line + ' starts at ' + clock(start);
  if (w[1] !== 'until') return start < limit ? lead + ', before the ' + clock(limit) + ' arrival time given.' : '';
  if (start + 60 > limit) return lead + ' and is unlikely to finish by ' + clock(limit) + ', the leaving time given.';
  return start + 180 > limit ? lead + ' and a long match could run past ' + clock(limit) + ', the leaving time given.' : '';
}

// Adds the warning to the chosen sub's "You're in" email and the captain's "Done" email.
// changes: lineupChanges. rows: the records being saved. availability: WhosOn availability rows.
function addTimeWarnings(emails, rows, changes, availability, lineup) {
  const out = emails.map((e) => ({ ...e }));
  for (const c of changes) {
    const said = availability.find((a) => a.match_key === c.match_key && a.player_name === c.in_name);
    const spot = lineup.find((l) => l.match_key === c.match_key && l.match_info);
    let info = {};
    try { info = JSON.parse(spot.match_info); } catch (e) { info = {}; }
    const text = said ? timeWarning(said.time_window, c.line, info.start_times || ['13:00', '14:00', '15:00']) : '';
    if (!text) continue;
    const chosen = rows.find((r) => r.match_key === c.match_key && r.cand_name === c.in_name && r.status === 'chosen');
    for (const e of out) {
      const theirs = chosen && e.subject.includes("You're in") && e.subject.includes('[WhosOn sub ' + chosen.sub_id + ' c' + chosen.cand_no + ']');
      if (!theirs && !e.subject.includes('Done: ' + c.in_name + ' replaces')) continue;
      const at = e.html.lastIndexOf('</div></div></div>');
      const note = '<p style="background:#fff0c2;border-radius:10px;padding:10px 14px;font-size:14px"><b>Check the time:</b> ' + text + (theirs ? ' Please tell your captain if that is a problem.' : '') + '</p>';
      e.html = at < 0 ? e.html + note : e.html.slice(0, at) + note + e.html.slice(at);
    }
  }
  return out;
}
