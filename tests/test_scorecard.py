"""Tests the scorecard checks in n8n/src/scorecard_core.js."""
import json
import shutil
import subprocess
from pathlib import Path

import pytest

CORE = Path(__file__).resolve().parents[1] / "n8n" / "src" / "scorecard_core.js"
pytestmark = pytest.mark.skipif(not shutil.which("node"), reason="needs Node.js")
ROSTER = [f"Player {c}" for c in "ABCDEFGHIJ"]


def js(expr: str):
    code = CORE.read_text(encoding="utf-8") + f"\nconsole.log(JSON.stringify({expr}));"
    return json.loads(subprocess.run(["node", "-e", code], capture_output=True, text=True, check=True).stdout)


def card(**change):
    lines = [{"line": i + 1, "home_players": ["Other One", "Other Two"], "away_players": [ROSTER[2 * i], ROSTER[2 * i + 1]],
              "sets": ["3-6", "4-6"]} for i in range(5)]
    return {"match_date": "2026-11-29", "lines": lines, **change}


def check(c):
    return js(f"checkCard({json.dumps(c)}, {json.dumps(ROSTER)})")


def test_finds_our_side_and_results():
    r = check(card())
    assert r["side"] == "away" and r["problems"] == [] and [x["won"] for x in r["rows"]] == ["yes"] * 5
    assert "Other One" not in json.dumps(r)


def test_alta_name_order_matches():
    assert js('nameKey("CHEN, AVA") === nameKey("Ava Chen")') is True


def test_problems_are_reported_not_guessed():
    c = card()
    c["lines"][0]["sets"] = ["6-3"]
    c["lines"][1]["away_players"] = ["Player A", "Stranger"]
    del c["lines"][4]
    text = " ".join(check(c)["problems"])
    for expected in ("who won", "not on your roster", "two lines", "Line 5 is missing"):
        assert expected in text, expected
