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
const spot = (line, name, gender) => ({ match_key: '2026-11-29-x', line, player_name: name, player_email: name.toLowerCase() + '@x.co', gender, captain_email: 'cap@x.co', match_info: info, saved_at: '2026-11-27T00:00:00Z' });
const lineup = [spot(1, 'Kim', 'F'), spot(1, 'Al', 'M'), spot(0, 'Susan', 'F'), spot(0, 'Dee', 'F'), spot(0, 'Bob', 'M')];
let subs = [];
const apply = (p) => { for (const r of p.rows) { const i = subs.findIndex((x) => x.sub_id === r.sub_id && x.cand_no === r.cand_no); if (i < 0) subs.push(r); else subs[i] = r; } };
const run = (msg, reading) => { const items = sortMessages([msg], lineup, subs, '2026-11-27'); const p = planActions(items, [reading], lineup, subs, false, ''); apply(p); return { n: items.length, ...p }; };
const m = (id, from, subject, text) => ({ id, from, subject, text, date: '2026-11-27T13:00:00Z' });
const drop = run(m('d1', 'kim@x.co', 'sorry', 'I am sick, cannot play'), 'drop');
const stranger = run(m('z', 'zed@x.co', 'hi', 'hello'), 'drop');
const yes = run(m('r1', 'susan@x.co', 'Re: [WhosOn sub d1 c1]', 'yes!'), 'yes');
const again = run(m('r1', 'susan@x.co', 'Re: [WhosOn sub d1 c1]', 'yes!'), 'yes');
const forged = run(m('p0', 'susan@x.co', '[WhosOn pick d1 c1 yes]', 'x'), 'unsure');
const pick = run(m('p1', 'cap@x.co', '[WhosOn pick d1 c1 yes]', 'Just press Send.'), 'unsure');
const late = run(m('p2', 'cap@x.co', '[WhosOn pick d1 c2 yes]', 'x'), 'unsure');
console.log(JSON.stringify({ drop, stranger, yes, again, forged, pick, late }));
"""


@pytest.fixture(scope="module")
def story():
    code = CORE.read_text(encoding="utf-8") + SCRIPT
    return json.loads(subprocess.run(["node", "-e", code], capture_output=True, text=True, check=True).stdout)


def test_drop_asks_only_available_players_of_the_same_gender_and_copies_captain(story):
    emails = story["drop"]["emails"]
    assert [e["to"] for e in emails] == ["susan@x.co", "dee@x.co"] and {e["cc"] for e in emails} == {"cap@x.co"}


def test_strangers_and_repeats_are_ignored(story):
    assert story["stranger"]["n"] == 0 and story["again"]["n"] == 0


def test_yes_gives_the_captain_buttons(story):
    (note,) = story["yes"]["emails"]
    assert note["to"] == "cap@x.co" and "Replace Kim with Susan and notify the other players" in note["html"]


def test_only_the_captain_can_choose_and_only_once(story):
    assert story["forged"]["n"] == 0 and story["late"]["n"] == 0
    assert story["pick"]["lineupChanges"][0]["in_name"] == "Susan"
    assert sorted(e["to"] for e in story["pick"]["emails"]) == ["cap@x.co", "dee@x.co", "susan@x.co"]
