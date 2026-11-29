// Checks what the model read from a scorecard photo or screenshot. JavaScript only (pasted by hand into the
// n8n "WhosOn Match - Read scorecards" workflow: change both). tests/test_scorecard.py runs it in Node.js.
// Only our own players are kept; opponents' names are never stored.

const nameKey = (name) => {
  const s = String(name || '').toLowerCase();
  const parts = s.includes(',') ? s.split(',').reverse() : [s]; // ALTA writes "LAST, FIRST"
  return parts.join(' ').replace(/[^a-z ]/g, '').replace(/ +/g, ' ').trim();
};

// "6-3" is written from the home side. Returns 'home', 'away' or '' when the sets don't settle it.
function lineWinner(sets) {
  let home = 0;
  let away = 0;
  for (const set of sets || []) {
    const m = /^ *([0-9]{1,2}) *- *([0-9]{1,2})/.exec(String(set));
    if (!m || Number(m[1]) === Number(m[2])) continue;
    if (Number(m[1]) > Number(m[2])) home += 1;
    else away += 1;
  }
  return home >= 2 && home > away ? 'home' : away >= 2 && away > home ? 'away' : '';
}

// card: { match_date, lines: [{ line, home_players, away_players, sets }] }. roster: [name].
function checkCard(card, roster, lines = 5) {
  const known = new Map(roster.map((n) => [nameKey(n), n]));
  const found = Array.isArray(card.lines) ? card.lines : [];
  const hits = (side) => found.reduce((n, l) => n + (l[side] || []).filter((p) => known.has(nameKey(p))).length, 0);
  const homeHits = hits('home_players');
  const awayHits = hits('away_players');
  const side = homeHits >= awayHits ? 'home' : 'away';
  const problems = [];
  if (!Math.max(homeHits, awayHits)) problems.push('None of the names match your roster. Is this the right scorecard?');
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(card.match_date || '')) problems.push('I could not read the match date.');
  const used = new Set();
  const rows = [];
  for (let line = 1; line <= lines; line++) {
    const l = found.find((x) => Number(x.line) === line);
    if (!l) { problems.push(`Line ${line} is missing.`); continue; }
    const players = (l[side + '_players'] || []).filter(Boolean).map((p) => {
      const name = known.get(nameKey(p));
      if (!name) problems.push(`Line ${line}: "${p}" is not on your roster.`);
      else if (used.has(name)) problems.push(`Line ${line}: ${name} appears on two lines.`);
      used.add(name);
      return name || String(p);
    });
    if (players.length !== 2) problems.push(`Line ${line}: I read ${players.length} of 2 players.`);
    const winner = lineWinner(l.sets);
    if (!winner) problems.push(`Line ${line}: I could not tell who won.`);
    rows.push({ line, player1: players[0] || '', player2: players[1] || '', won: winner ? (winner === side ? 'yes' : 'no') : '', sets: (l.sets || []).join(', ') });
  }
  return { side, match_date: card.match_date || '', rows, problems };
}
