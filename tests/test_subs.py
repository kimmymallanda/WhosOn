"""Tests the sub finder in n8n/src/subs_core.js."""
import json
import shutil
import subprocess
from pathlib import Path

import pytest

CORE = Path(__file__).resolve().parents[1] / "n8n" / "src" / "subs_core.js"
pytestmark = pytest.mark.skipif(not shutil.which("node"), reason="needs Node.js")

SCRIPT = """
const info = JSON.stringify({ match_date: '2026-11-29', league: 'Mixed Doubles (Winter)' });
const key = '2026-11-29-abc123';
const spot = (line, name, gender) => ({ match_key: key, line, player_name: name, player_email: name.toLowerCase() + '@x.co', gender, captain_email: 'cap@x.co', match_info: info, saved_at: '2026-11-27T00:00:00Z' });
const card = (date, line, player1, player2, won) => ({ team_id: 'ABC123', status: 'confirmed', card_id: 'c' + date, match_date: date, line, player1, player2, won });
function world(history = []) {
  const lineup = [spot(1, 'Kim', 'F'), spot(1, 'Al', 'M'), spot(0, 'Susan', 'F'), spot(0, 'Dee', 'F'), spot(0, 'Fay', 'F'), spot(0, 'Bob', 'M')];
  const subs = [];
  return (...msgs) => {
    const messages = msgs.map(([id, who, subject, minute]) => ({ id, from: who + '@x.co', subject, text: id, date: '2026-11-27T13:' + minute + ':00Z' }));
    const items = sortMessages(messages, lineup, subs, '2026-11-27');
    const readings = items.map((i) => ({ y: 'yes', n: 'no', u: 'unsure', d: 'drop' })[i.id[0]]);
    const p = planActions(items, readings, lineup, subs, false, '', history);
    for (const r of p.rows) { const i = subs.findIndex((x) => x.sub_id === r.sub_id && x.cand_no === r.cand_no); if (i < 0) subs.push(r); else subs[i] = r; }
    for (const c of p.lineupChanges) { Object.assign(lineup.find((l) => l.player_name === c.out_name), { player_name: c.in_name, player_email: c.in_email }); lineup.find((l) => l.line === 0 && l.player_name === c.in_name).line = -1; }
    return { n: items.length, ...p };
  };
}
const drop = ['d1', 'kim', 'sorry', '00'];
const tag = (n) => 'Re: [WhosOn sub d1 c' + n + ']';
const out = {};

let run = world();
out.drop = run(drop);
out.stranger = run(['d9', 'zed', 'hi', '01']);
// Dee (c2) answered before Susan (c1); both arrive in the same check, newest first.
out.race = run(['y-susan', 'susan', tag(1), '09'], ['y-dee', 'dee', tag(2), '05']);
out.after = run(['y-susan', 'susan', tag(1), '09'], ['y-dee', 'dee', tag(2), '05'], ['y-fay', 'fay', tag(3), '20']);
out.chosenDrops = run(['y-dee', 'dee', tag(2), '05'], ['d2', 'dee', tag(2), '30']);

run = world(); run(drop);
out.thenThanks = run(['y1', 'susan', tag(1), '05'], ['u1', 'susan', tag(1), '06']);
run = world(); run(drop);
out.retracted = run(['y1', 'susan', tag(1), '05'], ['n1', 'susan', tag(1), '06']);
run = world(); run(drop);
out.unsure = run(['u1', 'susan', tag(1), '05']);
out.unsureAgain = run(['u1', 'susan', tag(1), '05'], ['u2', 'susan', tag(1), '07']);
out.allNo = run(['n1', 'susan', tag(1), '08'], ['n2', 'dee', tag(2), '08'], ['n3', 'fay', tag(3), '08']);

// Susan last played line 5; Dee last played with Al at line 3; Fay has no history.
run = world([card('2026-11-15', 5, 'Susan', 'Zoe', 'yes'), card('2026-11-22', 3, 'Dee', 'Al', 'no')]);
out.movement = run(drop);
console.log(JSON.stringify(out));
"""


@pytest.fixture(scope="module")
def story():
    code = CORE.read_text(encoding="utf-8") + SCRIPT
    return json.loads(subprocess.run(["node", "-e", code], capture_output=True, text=True, check=True).stdout)


def to(result):
    return sorted(e["to"] for e in result["emails"])


def test_drop_asks_only_available_players_of_the_same_gender_and_copies_captain(story):
    assert to(story["drop"]) == ["dee@x.co", "fay@x.co", "susan@x.co"]
    assert {e["cc"] for e in story["drop"]["emails"]} == {"cap@x.co"}
    assert story["stranger"]["n"] == 0


def test_first_reply_wins_and_the_others_are_told(story):
    race = story["race"]
    assert [c["in_name"] for c in race["lineupChanges"]] == ["Dee"]
    assert to(race) == ["cap@x.co", "dee@x.co", "fay@x.co", "susan@x.co"]
    assert sum("no longer needed" in e["html"] for e in race["emails"]) == 2


def test_late_yes_and_repeat_checks_change_nothing(story):
    assert story["after"]["emails"] == [] and story["after"]["lineupChanges"] == []


def test_the_chosen_sub_can_drop_out_too(story):
    asked = story["chosenDrops"]["emails"]
    assert sorted(e["to"] for e in asked) == ["fay@x.co", "susan@x.co"]


def test_a_follow_up_message_does_not_lose_a_yes_but_a_no_does(story):
    assert story["thenThanks"]["lineupChanges"][0]["in_name"] == "Susan"
    assert story["retracted"]["lineupChanges"] == []


def test_unclear_reply_is_asked_once_more(story):
    assert to(story["unsure"]) == ["susan@x.co"] and story["unsure"]["lineupChanges"] == []
    assert story["unsureAgain"]["emails"] == []


def test_captain_hears_when_everyone_says_no(story):
    (note,) = story["allNo"]["emails"]
    assert note["to"] == "cap@x.co" and note["subject"].startswith("Sub replies")


def test_players_who_would_break_movement_rules_are_not_asked(story):
    assert to(story["movement"]) == ["fay@x.co"]


def test_short_reference_in_the_subject_still_finds_the_request():
    code = CORE.read_text(encoding="utf-8") + """
const subs = [{ sub_id: '1a22dad2dabd6d79', cand_no: 0, status: 'open' }, { sub_id: '1a22dad2dabd6d79', cand_no: 1, cand_email: 's@x.co', msg_id: '' }];
const subject = friendlySubject('Can you sub Sunday? [WhosOn sub 1a22dad2dabd6d79 c1]');
const got = sortMessages([{ id: 'r', from: 's@x.co', subject: 'Re: ' + subject, text: 'yes', date: '2026-11-30T00:00:00Z' }], [], subs, '2026-11-30');
console.log(JSON.stringify([subject, got.map((m) => [m.type, m.sub_id, m.cand_no])]));
"""
    out = subprocess.run(["node", "-e", code], capture_output=True, text=True, check=True).stdout
    assert json.loads(out) == ["Can you sub Sunday? (ref 6d79-1)", [["reply", "1a22dad2dabd6d79", 1]]]


def test_time_limit_is_a_warning_on_the_two_emails_only():
    code = CORE.read_text(encoding="utf-8") + """
const t = ['13:00', '14:00', '15:00'];
const mailOf = (s) => ({ subject: s, html: '<div><div><div>x</div></div></div>' });
const emails = [mailOf("You're in for Sunday [WhosOn sub d1 c2]"), mailOf('Sub spot filled [WhosOn sub d1 c1]'), mailOf('Done: Jules replaces Kim')];
const out = addTimeWarnings(emails, [{ match_key: 'm', sub_id: 'd1', cand_no: 2, cand_name: 'Jules', status: 'chosen' }], [{ match_key: 'm', in_name: 'Jules', line: 4 }], [{ match_key: 'm', player_name: 'Jules', time_window: 'until 16:00' }], [{ match_key: 'm', match_info: '{}' }]);
console.log(JSON.stringify({ hit: out.map((e) => e.html.includes('Check the time')), words: [timeWarning('until 16:00', 4, t), timeWarning('until 18:00', 4, t), timeWarning('after 14:30', 3, t), timeWarning('after 13:00', 3, t), timeWarning('', 1, t)] }));
"""
    got = json.loads(subprocess.run(["node", "-e", code], capture_output=True, text=True, check=True).stdout)
    assert got["hit"] == [True, False, True]
    assert "could run past 4:00 PM" in got["words"][0] and got["words"][1] == "" and "before the 2:30 PM" in got["words"][2]
    assert got["words"][3] == "" and got["words"][4] == ""
