// Email text for the setup flow: the captain's invite and the players' intro. JavaScript only (runs in n8n Code nodes).
// tests/test_setup_import.py runs it in Node.js. Nothing here sends anything; a separate, switched-off Gmail node does that.

const esc = (s) => String(s === null || s === undefined ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const firstName = (name) => String(name || '').trim().split(/\s+/)[0] || 'there';

// The one branded look for every WhosOn email. Tables and inline styles, because email apps ignore most CSS.
// No image files: the logo is drawn with HTML, so it shows even when images are blocked.
const TAGLINE = 'The premier sports scheduling agent. No more back-and-forth to confirm who can play.';
// SITE_URL: the website (GitHub Pages); the logo and footer link to it.
const SITE_URL = 'https://kimmymallanda.github.io/WhosOn/';
const SUPPORT_EMAIL = 'tenniscaptainagent@gmail.com';

// o: { preheader, heading, facts?: [[label, value]], body: html, button?: [label, url], small?: html }. Callers escape body and small.
function layout(o) {
  const link = (inner) => (SITE_URL ? '<a href="' + SITE_URL + '" style="text-decoration:none;color:inherit">' + inner + '</a>' : inner);
  const logo = link('<span style="display:inline-block;width:26px;height:26px;border-radius:50%;background:#d7ef3f;vertical-align:middle;margin-right:10px"></span><span style="vertical-align:middle;font-size:24px;font-weight:800;color:#ffffff">WhosOn</span>');
  const facts = (o.facts || []).filter((f) => f[1]).map((f) => '<tr><td style="padding:5px 14px 5px 0;color:#55645a;font-size:13px;vertical-align:top;white-space:nowrap">' + esc(f[0]) + '</td><td style="padding:5px 0;font-size:14px;font-weight:600">' + esc(f[1]) + '</td></tr>').join('');
  return '<div style="display:none;max-height:0;overflow:hidden">' + esc(o.preheader || '') + '</div>'
    + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef2ea;padding:24px 12px;font-family:Helvetica,Arial,sans-serif;color:#17251d"><tr><td align="center">'
    + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;background:#ffffff;border-radius:16px;overflow:hidden;text-align:left">'
    + '<tr><td style="background:#1f5d46;padding:18px 28px">' + logo + '<div style="color:#ffffff;font-size:14px;margin-top:6px">' + TAGLINE + '</div></td></tr>'
    + '<tr><td style="height:5px;background:#d7ef3f;font-size:0">&nbsp;</td></tr>'
    + '<tr><td style="padding:28px;font-size:15px;line-height:1.55">'
    + '<h1 style="margin:0 0 16px;font-size:23px;line-height:1.25">' + esc(o.heading) + '</h1>'
    + o.body
    + (facts ? '<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;background:#f4f7f1;border-radius:12px;margin:18px 0"><tr><td style="padding:12px 18px"><table role="presentation" cellpadding="0" cellspacing="0">' + facts + '</table></td></tr></table>' : '')
    + (o.after || '')
    + (o.button ? '<p style="margin:22px 0"><a href="' + esc(o.button[1]) + '" style="display:inline-block;background:#d7ef3f;color:#17251d;text-decoration:none;padding:13px 24px;border-radius:10px;font-weight:700">' + esc(o.button[0]) + '</a></p>' : '')
    + (o.small ? '<p style="color:#55645a;font-size:13px;margin:18px 0 0">' + o.small + '</p>' : '')
    + '</td></tr><tr><td style="padding:16px 28px;background:#f4f7f1;color:#55645a;font-size:12px">' + link('<b>WhosOn</b>') + ' &middot; Less chasing, more playing.<div style="margin-top:6px">Help or support: <a href="mailto:' + SUPPORT_EMAIL + '" style="color:#1f5d46">' + SUPPORT_EMAIL + '</a></div></td></tr>'
    + '</table></td></tr></table>';
}

const para = (t) => '<p style="margin:0 0 12px">' + t + '</p>';
const longDate = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' });
const weekdayName = (d) => longDate(d).split(',')[0];
const teamName = (a) => [a.league, a.level_flight].filter(Boolean).join(' ');
const seasonName = (a) => [a.season, a.year].filter(Boolean).join(' ');
const matchName = (a) => longDate(a.match_date) + ' · ' + (a.home_away === 'home' ? 'home vs ' : 'away at ') + a.opponent;

// The Monday request. a: { name, captain_name, league, level_flight, season, year, match_date, opponent, home_away, facility, due, key, test }
function makeAvailabilityRequest(a) {
  const place = a.facility ? ' at ' + a.facility : '';
  const html = layout({
    preheader: 'Reply by ' + longDate(a.due) + ' at 11:59 PM.',
    heading: 'Are you available to play this ' + weekdayName(a.match_date) + place + '?',
    body: '',
    facts: [['League', teamName(a)], ['Season', seasonName(a)], ['Captain', a.captain_name], ['Match', matchName(a)], ['Where', a.facility], ['Reply by', longDate(a.due) + ' at 11:59 PM']],
    after: '<ul style="margin:0;padding-left:20px"><li style="margin-bottom:8px"><b>Reply to this email in your own words.</b> DO NOT email or text your captain directly: scheduling can only happen with the WhosOn agent.</li><li>This is sent on behalf of Captain ' + esc(a.captain_name || 'of your team') + '.</li></ul>',
  });
  return { subject: (a.test ? '[TEST] ' : '') + 'Can you play ' + longDate(a.match_date) + '? [WhosOn ' + a.key + ']', html };
}

// A first draft for the captain when no season history is stored: confirmed players only (R4), one line each (R3),
// strongest level on line 1, time limits respected where possible. Movement and sandbagging (R5-R7) need history
// and are NOT checked here; with history, src/planner.py is the planner to use.
const levelRank = (t) => { const m = /^(AA|A|B|C)-?([0-9])?/.exec(String(t || '').toUpperCase()); return m ? { AA: 0, A: 3, B: 11, C: 19 }[m[1]] + Number(m[2] || 5) : 99; };
const minutes = (hhmm) => Number(hhmm.split(':')[0]) * 60 + Number(hhmm.split(':')[1]);

function fits(player, start) {
  const w = /(after|until) ([0-9]{1,2}:[0-9]{2})/.exec(player.time_window || '');
  if (!w) return true;
  return w[1] === 'after' ? minutes(start) >= minutes(w[2]) : minutes(start) + 60 <= minutes(w[2]);
}

// players: [{ name, status, time_window, conditions, level_flight, gender }]
// mixed: ALTA Mixed Doubles, one man and one woman on every line (captain's rule). gender is 'M' or 'F'.
function draftLineup(players, startTimes, lines, mixed) {
  const firm = players.filter((p) => p.status === 'available' || (p.status === 'conditional' && /(after|until) /.test(p.time_window || '')));
  const order = (list) => [...list].sort((a, b) => levelRank(a.level_flight) - levelRank(b.level_flight) || (a.status === 'available' ? 0 : 1) - (b.status === 'available' ? 0 : 1) || a.name.localeCompare(b.name));
  let groups;
  if (mixed) {
    const men = firm.filter((p) => p.gender === 'M');
    const women = firm.filter((p) => p.gender === 'F');
    const unknown = firm.length - men.length - women.length;
    if (men.length < lines || women.length < lines) {
      return { lineup: null, reason: `Mixed needs ${lines} men and ${lines} women. So far ${men.length} men and ${women.length} women can play.` + (unknown ? ` ${unknown} who can play have no gender on the roster.` : '') };
    }
    groups = [{ need: lines, all: order(men) }, { need: lines, all: order(women) }];
  } else {
    if (firm.length < lines * 2) return { lineup: null, reason: `${firm.length} of ${lines * 2} players can play so far, so ${lines * 2 - firm.length} more are needed.` };
    groups = [{ need: lines * 2, all: order(firm) }];
  }
  for (const g of groups) { g.pool = g.all.slice(0, g.need); g.spare = g.all.slice(g.need); }
  const lineup = [];
  for (let line = 1; line <= lines; line++) {
    const start = startTimes[Math.min(Math.ceil(line / 2), startTimes.length) - 1];
    const take = (g) => {
      let i = g.pool.findIndex((p) => fits(p, start));
      if (i < 0) {
        const s = g.spare.findIndex((p) => fits(p, start));
        if (s >= 0) g.pool.unshift(g.spare.splice(s, 1)[0]);
        i = 0;
      }
      return g.pool.splice(i, 1)[0];
    };
    const pair = mixed ? [take(groups[0]), take(groups[1])] : [take(groups[0]), take(groups[0])];
    lineup.push({ line, start, players: pair.map((p) => p.name), warn: pair.filter((p) => !fits(p, start)).map((p) => `${p.name} may not fit this start time`) });
  }
  return { lineup, reason: '' };
}

// The captain's list. a: { captain_name, league, level_flight, season, year, match_date, opponent, home_away, facility }, rows: availability rows
function makeWhosOn(a, rows, draft) {
  const groups = [['In', 'available', '#d9f2e1'], ['In, with a condition', 'conditional', '#fff0c2'], ['Out', 'unavailable', '#fbe0dc'], ['Not sure (ask again)', 'unknown', '#e2e8fb'], ['No reply yet', 'no reply', '#eceee9']];
  const body = groups.map(([title, status, color]) => {
    const these = rows.filter((r) => r.status === status);
    if (!these.length) return '';
    const people = these.map((r) => {
      const detail = [r.time_window, r.conditions].filter(Boolean).join(', ');
      return '<div style="padding:8px 2px;border-bottom:1px solid #e4e9e0"><b>' + esc(r.player_name) + '</b>' + (detail ? ' &middot; ' + esc(detail) : '') + (r.late === 'yes' ? ' <i>(after the deadline)</i>' : '')
        + (r.reply_text ? '<div style="color:#55645a;font-size:13px">"' + esc(r.reply_text) + '"</div>' : '')
        + (r.follow_up ? '<div style="font-size:13px">Suggested follow-up (not sent): ' + esc(r.follow_up) + '</div>' : '') + '</div>';
    }).join('');
    return '<div style="margin:0 0 16px"><div style="display:inline-block;background:' + color + ';border-radius:99px;padding:4px 14px;font-weight:700">' + title + ' (' + these.length + ')</div>' + people + '</div>';
  }).join('');
  const date = a.match_date ? longDate(a.match_date) : '';
  let suggested = '';
  if (draft && draft.lineup) {
    suggested = '<h2 style="margin:22px 0 8px;font-size:18px;color:#1f5d46">Suggested lineup (draft)</h2>'
      + draft.lineup.map((l) => '<div style="padding:8px 2px;border-bottom:1px solid #e4e9e0"><b>' + l.line + 'D</b> &middot; ' + esc(clock12(l.start)) + ' &middot; ' + l.players.map(esc).join(' &amp; ') + (l.warn.length ? '<div style="color:#b35c00;font-size:13px">' + l.warn.map(esc).join('; ') + '</div>' : '') + '</div>').join('')
      + '<p style="font-size:13px;color:#55645a">You decide the order. ALTA movement and sandbagging rules are <b>not</b> checked in this draft, because no match history is stored yet.</p>';
  } else if (draft) {
    suggested = '<h2 style="margin:22px 0 8px;font-size:18px;color:#1f5d46">Suggested lineup</h2>' + para('No lineup yet: ' + esc(draft.reason));
  }
  const html = layout({
    preheader: rows.filter((r) => r.status === 'available').length + ' confirmed in so far.',
    heading: "Who's on for " + (date || 'your match'),
    body: para('Hi ' + esc(firstName(a.captain_name)) + ', here is where your team stands.') + (body || para('Nobody has been asked yet.')) + suggested,
    facts: [['League', teamName(a)], ['Season', seasonName(a)], ['Captain', a.captain_name], ['Match', a.match_date ? matchName(a) : ''], ['Where', a.facility]],
    small: 'Nothing has been sent to your players. Approve and publish the lineup yourself.',
  });
  return { subject: "Who's on for " + (date || 'your match'), html };
}

// args: { captain_name, captain_email, base_url, form_path, team_id, now_iso }
function makeInvite(a) {
  const link = `${a.base_url}/form/${a.form_path}?team_id=${encodeURIComponent(a.team_id)}`;
  const expires = new Date(Date.parse(a.now_iso) + 7 * 86400000).toISOString();
  const first = firstName(a.captain_name);
  const html = layout({
    preheader: 'Your private link to set up your team.',
    heading: 'Stop chasing your team every week',
    body: para('Hi ' + esc(first) + ',')
      + para('<b>WhosOn</b> helps ALTA captains with the weekly scramble. It emails each of your players to ask who can play, reads their replies (even messy ones like "can\'t, my kid has a recital"), and puts together lineups that follow ALTA\'s rules.')
      + para('<b>You stay in charge.</b> You approve every lineup, and every message to your team, before anything goes out.')
      + para('Setup takes about 10 minutes, once per season. You will confirm your league and season, then upload your roster and your schedule (Excel or CSV).'),
    facts: [['Captain', a.captain_name]],
    button: ['Set up my team', link],
    small: 'This link is private to you and works for 7 days. If it stops working, reply to this email and we will send a new one.',
  });
  return {
    team_id: a.team_id,
    captain_name: a.captain_name,
    captain_email: String(a.captain_email).trim().toLowerCase(),
    invited_at: a.now_iso,
    expires_at: expires,
    link,
    subject: 'Set up your team with WhosOn',
    html,
  };
}

// args: { captain_name, league, level_flight?, season, year?, players: [{ name, email }] }. Returns one email per player.
function makeIntroEmails(a) {
  const captain = a.captain_name || 'Your captain';
  return a.players.map((p) => ({
    to: p.email,
    name: p.name,
    subject: `${captain} is using WhosOn for your ${a.league} team`,
    html: layout({
      preheader: 'Just reply in your own words when asked if you can play.',
      heading: 'Your team is on WhosOn',
      body: para('Hi ' + esc(firstName(p.name)) + ',')
        + para(esc(captain) + ' has set up <b>WhosOn</b> to help run your ' + esc(a.league) + ' team this ' + esc(a.season) + ' season.')
        + para('On Mondays before a match you will get a short email asking if you can play. <b>Just reply in your own words</b>, like "yes", "can\'t, out of town", or "I can play but I have to leave by 4".')
        + para('<b>Replies are due Wednesday at 11:59 PM</b> (Atlanta time). Please answer WhosOn, not your captain, about whether you can play.')
        + para('<b>Plans changed after you said yes?</b> Email tenniscaptainagent@gmail.com as soon as you know and say you cannot play. WhosOn looks for a substitute and your captain is told.')
        + para(esc(captain) + ' decides every lineup.'),
      facts: [['League', teamName(a)], ['Season', seasonName(a)], ['Captain', a.captain_name]],
      small: 'If you would rather not get these emails, reply "no thanks" and your captain will be told.',
    }),
  }));
}

// ---------------------------------------------------------------- the lineup entry sheet (sent to the captain after she approves)

const MONTH_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ordinal = (n) => `${n}${[11, 12, 13].includes(n % 100) ? 'th' : { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th'}`;

function clock12(hhmm) {
  const [h, m] = String(hhmm).split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

// Standard ALTA start time for a line: lines 1-2 first slot, 3-4 second slot, 5 third slot.
const startFor = (line, startTimes) => startTimes[Math.min(Math.ceil(line / 2), startTimes.length) - 1];

// args: { captain_name, league, season, year, level_flight, week, date (YYYY-MM-DD), home_away, opponent, facility,
//         start_times: ['13:00','14:00','15:00'], lineup: [[nameA, nameB] x lines], line_times?: { 3: '10:00' }, comment?, reasons?: [text per line] }
// Lays the lineup out like ALTA's lineup page so the captain can copy it across. Sending nothing; the captain presses Publish herself on ALTA.
function makeEntrySheet(a) {
  const [y, mo, d] = a.date.split('-').map(Number);
  const dateShort = `${MONTH_ABBR[mo - 1]} ${d}`;
  const dateUS = `${String(mo).padStart(2, '0')}/${String(d).padStart(2, '0')}/${y}`;
  const where = a.home_away === 'home' ? 'HOME' : 'AT';
  const title = `${a.year} ${a.season} ${a.league}${a.level_flight ? ' ' + a.level_flight : ''}`;
  const overrides = a.line_times || {};
  const TD = 'padding:8px 12px;border-bottom:1px solid #d9dfda;vertical-align:top';
  const rows = a.lineup.map((pair, i) => {
    const line = i + 1;
    const time = overrides[line] || startFor(line, a.start_times);
    const changed = !!overrides[line] && overrides[line] !== startFor(line, a.start_times);
    const reason = a.reasons && a.reasons[i] ? `<div style="color:#56625a;font-size:12px;margin-top:4px">${esc(a.reasons[i])}</div>` : '';
    return `<tr><td style="${TD};font-weight:700">${line}D</td>`
      + `<td style="${TD}">${esc(String(pair[0]).toUpperCase())}<br>${esc(String(pair[1]).toUpperCase())}${reason}</td>`
      + `<td style="${TD};white-space:nowrap">${dateUS} ${clock12(time)}${changed ? '<br><span style="color:#b35c00;font-size:12px">different from the usual time</span>' : ''}</td></tr>`;
  }).join('');
  const comment = a.comment
    ? `<p style="margin:16px 0 4px;font-weight:700">Comment to paste into ALTA</p><div style="background:#f2f5f3;border-radius:6px;padding:10px 12px;white-space:pre-wrap">${esc(a.comment)}</div>`
    : '';
  const html = layout({
    preheader: 'Your approved lineup, ready to copy into ALTA.',
    heading: `Week ${a.week} lineup: copy it into ALTA`,
    body: para('Hi ' + esc(firstName(a.captain_name)) + ',')
      + para("Your lineup is approved. Here it is laid out like ALTA's lineup page, so you can copy it across in a couple of minutes.")
      + `<h2 style="margin:20px 0 2px;color:#1f5d46;font-size:18px">${esc(title)}</h2>`
      + `<div style="color:#55645a;margin-bottom:12px">Week ${a.week} (${esc(dateShort)}) ${where} ${esc(String(a.facility || a.opponent || '').toUpperCase())}${a.opponent && a.facility ? ' vs ' + esc(a.opponent) : ''}</div>`
      + `<table style="border-collapse:collapse;width:100%"><tr><th style="${TD};text-align:left">Line</th><th style="${TD};text-align:left">Players</th><th style="${TD};text-align:left">Match time</th></tr>${rows}</table>`
      + comment
      + '<p style="margin-top:20px"><b>To finish:</b> open your lineup on the ALTA site, pick these players on each line, check the match times, then press <b>Publish</b> yourself. The agent never logs in to ALTA or publishes for you.</p>',
    facts: [['League', teamName(a)], ['Season', seasonName(a)], ['Captain', a.captain_name]],
    small: "The agent checked this lineup against ALTA's movement and sandbagging rules before sending it. ALTA's own lineup page will also check it when you publish.",
  });
  return { subject: `Week ${a.week} lineup for ${a.league}: copy it into ALTA`, html };
}
