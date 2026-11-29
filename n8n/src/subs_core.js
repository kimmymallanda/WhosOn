// Finding a sub after a late drop. JavaScript only (pasted by hand into the n8n "WhosOn Subs" workflow: change
// both). tests/test_subs.py runs it in Node.js. It decides who gets which email; it sends nothing itself.
// Rule IV.D: a player not on the lineup may take an open spot; nobody is moved. Movement history is NOT checked.

const AGENT = 'tenniscaptainagent@gmail.com';
const esc = (s) => String(s === null || s === undefined ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const longDate = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' });

function box(heading, inner) {
  return '<div style="background:#eef2ea;padding:24px 12px;font-family:Helvetica,Arial,sans-serif;color:#17251d"><div style="max-width:580px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden"><div style="background:#1f5d46;padding:18px 28px"><span style="display:inline-block;width:26px;height:26px;border-radius:50%;background:#d7ef3f;vertical-align:middle;margin-right:10px"></span><span style="vertical-align:middle;font-size:24px;font-weight:800;color:#ffffff">WhosOn</span><div style="color:#d7ef3f;font-size:13px;margin-top:6px">The premier sports scheduling agent. No more back-and-forth to confirm who can play.</div></div><div style="height:5px;background:#d7ef3f"></div><div style="padding:28px;font-size:15px;line-height:1.55"><h1 style="margin:0 0 14px;font-size:22px;line-height:1.25">' + esc(heading) + '</h1>' + inner + '</div></div></div>';
}

// A button that opens a ready-written email to the agent. Nothing happens until the captain presses Send.
function button(label, subject, color) {
  return '<a href="mailto:' + AGENT + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent('Just press Send.') + '" style="display:inline-block;background:' + color + ';color:#17251d;text-decoration:none;font-weight:700;padding:11px 20px;border-radius:10px;margin:6px 8px 0 0">' + label + '</a>';
}

const candidateTag = /\[WhosOn sub ([a-z0-9]+) c([0-9]+)\]/;
const pickTag = /\[WhosOn pick ([a-z0-9]+) c([0-9]+) (yes|no)\]/;

// Which inbox messages matter. messages: [{ id, from, subject, text, date }]
function sortMessages(messages, lineup, subs, today) {
  const out = [];
  const seen = new Set();
  for (const m of [...messages].sort((a, b) => (a.date < b.date ? 1 : -1))) {
    const key = (pickTag.exec(m.subject) || candidateTag.exec(m.subject) || [null])[0];
    if (key) { if (seen.has(key + m.from)) continue; seen.add(key + m.from); } // only a person's newest answer counts
    const pick = pickTag.exec(m.subject);
    const cand = candidateTag.exec(m.subject);
    if (pick) {
      const row = subs.find((r) => r.sub_id === pick[1] && r.cand_no === Number(pick[2]));
      const drop = subs.find((r) => r.sub_id === pick[1] && r.cand_no === 0);
      if (row && drop && drop.status === 'open' && m.from === row.captain_email) out.push({ ...m, type: 'pick', sub_id: pick[1], cand_no: Number(pick[2]), answer: pick[3] });
    } else if (cand) {
      const row = subs.find((r) => r.sub_id === cand[1] && r.cand_no === Number(cand[2]));
      const drop = subs.find((r) => r.sub_id === cand[1] && r.cand_no === 0);
      if (row && drop && drop.status === 'open' && m.from === row.cand_email && row.msg_id !== m.id) out.push({ ...m, type: 'reply', sub_id: cand[1], cand_no: Number(cand[2]) });
    } else {
      const spot = lineup.find((l) => l.line >= 1 && l.player_email === m.from && l.match_key.slice(0, 10) >= today && m.date > l.saved_at);
      if (spot && !subs.some((r) => r.msg_id === m.id)) out.push({ ...m, type: 'maybe_drop', match_key: spot.match_key, player_name: spot.player_name });
    }
  }
  return out;
}

// readings[i] is the model's word for items[i]: 'drop', 'yes', 'no' or 'unsure'.
function planActions(items, readings, lineup, subs, testMode, testTo) {
  const emails = [];
  const rows = [];
  const lineupChanges = [];
  const all = subs.map((r) => ({ ...r }));
  const touched = new Set();
  const to = (address) => (testMode ? testTo : address);
  const info = (r) => { try { return JSON.parse(r.info); } catch (e) { return {}; } };
  const put = (row) => {
    const i = all.findIndex((r) => r.sub_id === row.sub_id && r.cand_no === row.cand_no);
    if (i < 0) all.push(row); else all[i] = row;
    const j = rows.findIndex((r) => r.sub_id === row.sub_id && r.cand_no === row.cand_no);
    if (j < 0) rows.push(row); else rows[j] = row;
  };
  const mail = (address, subject, html, cc) => emails.push({ to: to(address), cc: cc ? to(cc) : '', subject: (testMode ? '[TEST] ' : '') + subject, html });

  items.forEach((m, n) => {
    if (m.type === 'maybe_drop') {
      const spot = lineup.find((l) => l.match_key === m.match_key && l.player_email === m.from && l.player_name === m.player_name);
      const sub_id = String(m.id).toLowerCase().replace(/[^a-z0-9]/g, '');
      const base = { sub_id, match_key: m.match_key, line: spot.line, out_name: spot.player_name, captain_email: spot.captain_email, info: spot.match_info, msg_id: m.id };
      if (readings[n] !== 'drop') { put({ ...base, cand_no: 0, cand_name: '', cand_email: '', status: 'ignored', reply_text: m.text }); return; }
      const a = info(base);
      const mixed = String(a.league || '').startsWith('Mixed');
      const bench = lineup.filter((l) => l.match_key === m.match_key && l.line === 0 && (!mixed || l.gender === spot.gender));
      put({ ...base, cand_no: 0, cand_name: '', cand_email: '', status: 'open', reply_text: m.text });
      const date = longDate(a.match_date || m.match_key.slice(0, 10));
      bench.forEach((p, i) => {
        const cand_no = i + 1;
        put({ ...base, msg_id: '', cand_no, cand_name: p.player_name, cand_email: p.player_email, status: 'asked', reply_text: '' });
        mail(p.player_email, 'Can you sub ' + date + '? [WhosOn sub ' + sub_id + ' c' + cand_no + ']',
          box('Can you sub this ' + date.split(',')[0] + (a.facility ? ' at ' + a.facility : '') + '?',
            '<p>' + esc(p.player_name.split(' ')[0]) + ', a spot opened on line ' + spot.line + ' for ' + esc(date) + '.</p><p><b>Reply to this email</b> with yes or no. Your captain is copied for visibility and chooses the sub.</p>'), spot.captain_email);
      });
      if (!bench.length) mail(spot.captain_email, spot.player_name + ' dropped and no one is waiting', box(spot.player_name + ' cannot play line ' + spot.line, '<p>They wrote: "' + esc(m.text) + '"</p><p>There is no available player outside the lineup to ask.</p>'));
    } else if (m.type === 'reply') {
      const row = all.find((r) => r.sub_id === m.sub_id && r.cand_no === m.cand_no);
      const status = readings[n] === 'yes' ? 'yes' : readings[n] === 'no' || readings[n] === 'drop' ? 'no' : 'unsure';
      put({ ...row, status, reply_text: m.text, msg_id: m.id });
      touched.add(m.sub_id);
    } else if (m.type === 'pick') {
      const drop = all.find((r) => r.sub_id === m.sub_id && r.cand_no === 0);
      const chosen = all.find((r) => r.sub_id === m.sub_id && r.cand_no === m.cand_no);
      if (m.answer !== 'yes' || drop.status !== 'open' || chosen.status !== 'yes') return; // "No" changes nothing
      const date = longDate(info(drop).match_date || drop.match_key.slice(0, 10));
      put({ ...drop, status: 'filled' });
      put({ ...chosen, status: 'chosen' });
      lineupChanges.push({ match_key: drop.match_key, out_name: drop.out_name, in_name: chosen.cand_name, in_email: chosen.cand_email, line: drop.line });
      mail(chosen.cand_email, "You're in for " + date, box("You're in for " + date, '<p>Your captain chose you to sub on line ' + drop.line + '. Thank you!</p>'), drop.captain_email);
      for (const r of all.filter((x) => x.sub_id === m.sub_id && x.cand_no > 0 && x.cand_no !== m.cand_no)) {
        put({ ...r, status: 'closed' });
        mail(r.cand_email, 'Sub spot filled for ' + date, box('The sub spot has been filled', '<p>Thanks, ' + esc(r.cand_name.split(' ')[0]) + '. A substitute has already been chosen for ' + esc(date) + '.</p>'));
      }
      mail(drop.captain_email, 'Done: ' + chosen.cand_name + ' replaces ' + drop.out_name, box(chosen.cand_name + ' replaces ' + drop.out_name, '<p>Line ' + drop.line + ' for ' + esc(date) + '. The others were told the spot is filled.</p><p><b>Update your lineup on ALTA and publish it again.</b></p>'));
    }
  });

  // One consolidated note to the captain per run, only when a new answer arrived.
  for (const sub_id of touched) {
    const drop = all.find((r) => r.sub_id === sub_id && r.cand_no === 0);
    if (drop.status !== 'open') continue;
    const people = all.filter((r) => r.sub_id === sub_id && r.cand_no > 0);
    const word = { yes: 'Can play', no: 'Cannot play', unsure: 'Not sure', asked: 'No answer yet' };
    const list = people.map((p) => '<div style="padding:10px 0;border-bottom:1px solid #e4e9e0"><b>' + esc(p.cand_name) + '</b> &middot; ' + word[p.status] + (p.reply_text ? '<div style="color:#55645a;font-size:13px">"' + esc(p.reply_text) + '"</div>' : '')
      + (p.status === 'yes' ? '<p style="margin:8px 0 0">Replace ' + esc(drop.out_name) + ' with ' + esc(p.cand_name) + ' and notify the other players that a substitute has already been chosen?</p>'
        + button('Yes', '[WhosOn pick ' + sub_id + ' c' + p.cand_no + ' yes] Replace ' + drop.out_name + ' with ' + p.cand_name, '#d7ef3f')
        + button('No', '[WhosOn pick ' + sub_id + ' c' + p.cand_no + ' no] Keep looking', '#eceee9') : '') + '</div>').join('');
    mail(drop.captain_email, 'Sub replies for line ' + drop.line, box('Sub replies: ' + drop.out_name + ' is out', list + '<p style="font-size:13px;color:#55645a">Yes opens a ready-written email; press Send to confirm. ALTA movement rules are not checked.</p>'));
  }
  return { emails, rows, lineupChanges };
}
