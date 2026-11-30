"""Tests the reply-reading helpers in n8n/src/replies_core.js."""
import json
import shutil
import subprocess
from pathlib import Path

import pytest

CORE = Path(__file__).resolve().parents[1] / "n8n" / "src" / "replies_core.js"
pytestmark = pytest.mark.skipif(not shutil.which("node"), reason="needs Node.js")


def js(expr: str):
    code = CORE.read_text(encoding="utf-8") + f"\nconsole.log(JSON.stringify({expr}));"
    return json.loads(subprocess.run(["node", "-e", code], capture_output=True, text=True, check=True).stdout)


def test_match_tag():
    assert js('matchKey("Re: Can you play? [WhosOn 2026-12-06]")') == "2026-12-06"
    assert js('matchKey("Re: lunch")') is None


def test_quoted_email_and_footer_are_cut():
    body = "yes but I leave by 4\n\nOn Wed, Nov 25, 2026 at 11:00 AM WhosOn wrote:\n> Can you play?"
    assert js(f"newText({json.dumps(body)})") == "yes but I leave by 4"
    assert js(f"newText({json.dumps(chr(10).join(['no, sorry', 'Sent from my iPhone']))})") == "no, sorry"
    assert js(f"newText({json.dumps('On vacation, sorry')})") == "On vacation, sorry"


def test_low_confidence_or_garbage_becomes_unknown():
    assert js("""readModel('{"status":"available","confidence":0.5}')""")["status"] == "unknown"
    assert js("readModel('sorry, I cannot')")["status"] == "unknown"
    assert js("""readModel('```json\\n{"status":"unavailable","confidence":0.95}\\n```')""")["status"] == "unavailable"


def test_list_groups_players():
    rows = [{"player_name": "A", "status": "available"}, {"player_name": "B", "status": "no reply"}]
    assert js(f"whoIsOn({json.dumps(rows)})") == "In (1)\n  A\nNo reply yet (1)\n  B"


def test_monday_send_and_wednesday_deadline():
    assert js('matchThisWeek("2026-12-06", "2026-11-30")') is True
    assert js('matchThisWeek("2026-12-13", "2026-11-30")') is False
    assert js('deadline("2026-11-30")') == "2026-12-02"


def test_late_is_judged_in_atlanta_time():
    assert js('isLate("2026-12-03T04:59:00Z", "2026-12-02")') is False  # Wed 11:59 PM in Atlanta
    assert js('isLate("2026-12-03T05:00:00Z", "2026-12-02")') is True


EMAILS = CORE.parent / "emails_core.js"


def draft(players, mixed=False):
    code = EMAILS.read_text(encoding="utf-8") + f"\nconsole.log(JSON.stringify(draftLineup({json.dumps(players)}, ['13:00','14:00','15:00'], 5, {str(mixed).lower()})));"
    return json.loads(subprocess.run(["node", "-e", code], capture_output=True, text=True, check=True).stdout)


def team(n, **extra):
    return [{"name": f"P{i:02d}", "status": "available", "level_flight": "AA-3", **extra} for i in range(n)]


def test_draft_needs_enough_confirmed_players():
    assert "9 of 10" in draft(team(9) + [{"name": "Z", "status": "unknown"}])["reason"]


def test_draft_uses_each_player_once_and_respects_a_time_limit():
    players = team(10) + [{"name": "Early", "status": "conditional", "time_window": "until 14:00", "level_flight": "AA-1"}]
    lines = draft(players)["lineup"]
    names = [n for line in lines for n in line["players"]]
    assert len(names) == 10 == len(set(names))
    assert "Early" in lines[0]["players"] and not any(line["warn"] for line in lines)


def test_mixed_puts_one_man_and_one_woman_on_every_line():
    players = [{"name": f"{g}{i}", "status": "available", "gender": g} for g in "MF" for i in range(6)]
    lines = draft(players, mixed=True)["lineup"]
    assert all(sorted(n[0] for n in line["players"]) == ["F", "M"] for line in lines)
    assert len({n for line in lines for n in line["players"]}) == 10


def test_mixed_says_which_side_is_short():
    players = [{"name": f"M{i}", "status": "available", "gender": "M"} for i in range(8)]
    players += [{"name": f"F{i}", "status": "available", "gender": "F"} for i in range(4)]
    assert "8 men and 4 women" in draft(players, mixed=True)["reason"]


def test_from_is_saved_as_after():
    code = (Path(__file__).resolve().parents[1] / "n8n" / "src" / "replies_core.js").read_text(encoding="utf-8")
    code += "\nconsole.log(JSON.stringify(['from 13:00', 'until 12:00', 'from 12:00 until 15:00'].map((w) => readModel(JSON.stringify({status: 'conditional', time_window: w, confidence: 0.9})).time_window)));"
    out = subprocess.run(["node", "-e", code], capture_output=True, text=True, check=True).stdout
    assert json.loads(out) == ["after 13:00", "until 12:00", "from 12:00 until 15:00"]


def test_html_only_reply_from_a_phone_is_read():
    code = (Path(__file__).resolve().parents[1] / "n8n" / "src" / "replies_core.js").read_text(encoding="utf-8")
    html = '<html><head><meta charset="utf-8"></head><body>I can&#39;t play&nbsp;<div><br></div><blockquote type="cite">On Nov 30, 2026, WhosOn wrote:<br>Are you available?</blockquote></body></html>'
    code += f"\nconsole.log(JSON.stringify(newText(htmlText({json.dumps(html)}))));"
    assert json.loads(subprocess.run(["node", "-e", code], capture_output=True, text=True, check=True).stdout) == "I can't play"


def test_short_match_reference_is_recognised():
    subject = 'friendlyMatchRef("Can you play? [WhosOn 2026-12-06-d1bff8]")'
    assert js(subject) == "Can you play? (ref 1206-d1bff8)"
    assert js(f'subjectIsFor("Re: " + {subject}, "2026-12-06-d1bff8")') is True
    assert js(f'subjectIsFor("Re: " + {subject}, "2026-12-13-d1bff8")') is False
    assert js('subjectIsFor("Re: x [WhosOn 2026-12-06-d1bff8]", "2026-12-06-d1bff8")') is True
