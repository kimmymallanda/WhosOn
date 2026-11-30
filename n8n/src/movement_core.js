// A suggested lineup that passes ALTA's movement and sandbagging rules (R5-R7) against confirmed scorecards.
// JavaScript only (pasted by hand into "Check movement rules" in the Weekly B workflow: change both).
// The rules match src/rules_checker.py; tests/test_movement.py checks every suggestion with it.

const pairKey = (pair) => [...pair].sort().join('|');

// rows: confirmed scorecard rows [{ card_id, match_date, line, player1, player2, won: 'yes'|'no'|'' }]
function historyState(rows) {
  const newest = {}; // a re-sent card for the same date replaces the earlier one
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

const standing = (s, pair) => { const [w, l] = s.record[pairKey(pair)] || [0, 0]; return w > l ? 'winning' : l > w ? 'losing' : 'none'; };

// players: [{ name, status, time_window, level_rank, gender }]. fits(player, start) -> bool.
function legalLineup(players, state, startTimes, lines, mixed, fits) {
  const firm = players.filter((p) => p.status === 'available' || (p.status === 'conditional' && /(after|until) /.test(p.time_window || '')));
  const men = firm.filter((p) => p.gender === 'M').length;
  const women = firm.filter((p) => p.gender === 'F').length;
  if (mixed && (men < lines || women < lines)) return { lineup: null, reason: `Mixed needs ${lines} men and ${lines} women. So far ${men} men and ${women} women can play.` };
  if (firm.length < lines * 2) return { lineup: null, reason: `${firm.length} of ${lines * 2} players can play so far, so ${lines * 2 - firm.length} more are needed.` };

  const start = (line) => startTimes[Math.min(Math.ceil(line / 2), startTimes.length) - 1];
  const options = [];
  for (let line = 1; line <= lines; line++) {
    const rows = [];
    for (let i = 0; i < firm.length; i++) {
      for (let j = i + 1; j < firm.length; j++) {
        const a = firm[i];
        const b = firm[j];
        if (mixed && !((a.gender === 'M' && b.gender === 'F') || (a.gender === 'F' && b.gender === 'M'))) continue;
        if (!fits(a, start(line)) || !fits(b, start(line))) continue;
        if ([a, b].some((p) => p.name in state.lastLine && Math.abs(line - state.lastLine[p.name]) > 2)) continue; // R6
        const key = pairKey([a.name, b.name]);
        if (key in state.pairLast && Math.abs(line - state.pairLast[key]) > 1) continue; // R5
        let cost = 0;
        for (const p of [a, b]) {
          cost += p.name in state.lastLine ? 4 * Math.abs(line - state.lastLine[p.name]) : 0;
          cost += Math.min(p.level_rank, 30) * (lines + 1 - line) * 0.2 + (p.status === 'conditional' ? 3 : 0);
        }
        if (!(key in state.pairLast)) cost += 6;
        rows.push({ pair: [a.name, b.name], cost });
      }
    }
    options.push(rows.sort((x, y) => x.cost - y.cost || pairKey(x.pair).localeCompare(pairKey(y.pair))));
  }

  const cheapest = options.map((o) => (o.length ? o[0].cost : Infinity));
  let best = null;
  let steps = 0;
  const search = (line, used, chosen, total, down, up) => {
    if (steps > 200000) return;
    const rest = cheapest.slice(line - 1).reduce((x, y) => x + y, 0);
    if (best && total + rest >= best.total) return;
    if (line > lines) { best = { total, chosen }; return; }
    for (const row of options[line - 1]) {
      steps += 1;
      if (row.pair.some((p) => used.has(p))) continue;
      const key = pairKey(row.pair);
      const last = state.pairLast[key];
      const movedDown = down || (last !== undefined && line > last && standing(state, row.pair) === 'winning');
      const movedUp = up || (last !== undefined && line < last && standing(state, row.pair) === 'losing');
      if (movedDown && movedUp) continue; // R7 sandbagging
      search(line + 1, new Set([...used, ...row.pair]), [...chosen, row.pair], total + row.cost, movedDown, movedUp);
    }
  };
  search(1, new Set(), [], 0, false, false);
  if (!best) return { lineup: null, reason: 'No combination of the available players passes the movement, sandbagging and time limits together.' };
  return { lineup: best.chosen.map((players_, i) => ({ line: i + 1, start: start(i + 1), players: players_ })), reason: '' };
}

// Dates of this season's earlier matches that have been played but have no confirmed scorecard. "Earlier" goes by
// week number, so nothing is expected before week 1. matches: this team's schedule [{ week, match_date }].
function playedWithoutCard(matches, matchDate, today, cardDates) {
  const week = Number((matches.find((m) => m.match_date === matchDate) || {}).week);
  return matches.filter((m) => m.match_date < matchDate && m.match_date < today && !(week && Number(m.week) >= week) && !cardDates.includes(m.match_date)).map((m) => m.match_date);
}

// Order of the captain's summary: match details, then the suggested lineup, then everyone's replies.
function arrangeDigest(html) {
  const replies = html.indexOf('<div style="margin:0 0 16px">');
  const lineup = html.indexOf('<h2 style="margin:22px 0 8px');
  const facts = html.indexOf('<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;background:#f4f7f1', lineup);
  const close = '</table></td></tr></table>';
  const end = html.indexOf(close, facts) + close.length;
  if (replies < 0 || lineup < replies || facts < 0 || end < close.length) return html;
  return html.slice(0, replies) + html.slice(facts, end) + html.slice(lineup, facts) + '<h2 style="margin:26px 0 10px;font-size:18px;color:#1f5d46">Player replies</h2>' + html.slice(replies, lineup) + html.slice(end);
}
