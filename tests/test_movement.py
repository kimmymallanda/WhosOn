"""Every lineup suggested by n8n/src/movement_core.js must pass src/rules_checker.py."""
import json
import random
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
import rules_checker as rc  # noqa: E402

CORE = ROOT / "n8n" / "src" / "movement_core.js"
pytestmark = pytest.mark.skipif(not shutil.which("node"), reason="needs Node.js")
CONFIG = {"lines": 5, "players_per_line": 2, "pair_move_limit": 1, "individual_move_limit": 2}


def scenario(seed: int):
    rng = random.Random(seed)
    names = [f"P{i:02d}" for i in range(14)]
    rows, matches = [], []
    for week in range(rng.randint(1, 4)):
        picked = rng.sample(names[:12], 10)
        lineup = [picked[i:i + 2] for i in range(0, 10, 2)]
        results = [rng.random() < 0.5 for _ in range(5)]
        matches.append({"lineup": lineup, "results": results, "provisional": False})
        rows += [{"card_id": f"c{week}", "match_date": f"2026-09-{week + 10}", "line": i + 1, "player1": a, "player2": b,
                  "won": "yes" if results[i] else "no"} for i, (a, b) in enumerate(lineup)]
    available = rng.sample(names, rng.randint(10, 14))
    return names, rows, {"matches": matches}, available


def suggest(cases):
    payload = [{"rows": rows, "players": [{"name": n, "status": "available", "level_rank": 5} for n in av]} for _, rows, _, av in cases]
    code = CORE.read_text(encoding="utf-8") + (
        f"\nconsole.log(JSON.stringify({json.dumps(payload)}.map((c) => legalLineup(c.players, historyState(c.rows), ['13:00','14:00','15:00'], 5, false, () => true))));")
    return json.loads(subprocess.run(["node", "-e", code], capture_output=True, text=True, check=True).stdout)


def test_suggestions_pass_the_python_checker():
    cases = [scenario(s) for s in range(300)]
    found = 0
    for (names, _, history, available), got in zip(cases, suggest(cases)):
        if not got["lineup"]:
            continue
        found += 1
        roster = {"players": [{"id": n, "name": n} for n in names]}
        lineup = [line["players"] for line in got["lineup"]]
        assert rc.check_lineup(lineup, roster, CONFIG, set(available), rc.build_state(history)) == []
    assert found > 100
