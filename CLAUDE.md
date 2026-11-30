# WhosOn

**Tagline (show it wherever the brand appears):** "The premier sports scheduling agent. No more back-and-forth to confirm who can play." n8n emails add it in each Gmail node's message expression, not in the Code nodes.

Course project for the Master Agentic AI Certification (Maven, Nov 2026 – Jan 2027). Pitch Day: Jan 11–12, 2027.

## What we're building
An agent that acts as co-captain for an adult league tennis team (USTA or similar). It texts each player one-on-one for availability, reads their messy plain-language replies, builds a valid and fair lineup, and finds a sub when someone drops at 9pm. The captain approves with one tap.

- PRD (Claude doc): https://claude.ai/artifact/1SrD5p3L9pPizfviMSjTwD
- PRD (Word copy): `docs/WhosOn_PRD.docx`
- Project plan: https://claude.ai/artifact/AKoMJWQbiubj2SHJyM59ia

## League: ALTA
Built for ALTA (Atlanta Lawn Tennis Association) adult leagues, first team **Sunday Women AA-3**, designed so any adult ALTA team works by changing the league in `data/league_config.json`. Source: ALTA General Rules Adult Leagues, Fall 2026 (PDF in the folder above this project). **Regular season only. Playoffs are out of scope** (the movement rules do not apply there; ordering uses a separate win/loss value).
- Five doubles lines (1D to 5D), two players each. Lines 1-2 start together, lines 3-4 an hour later, line 5 an hour after that. A line can take 1 to 3 hours, so later lines can start late.
- The captain decides the line order. The agent offers only lineups that fit availability and ALTA's movement and sandbagging rules, and explains the trade-offs.
- A sub must be on the roster (up to six add-ons, level at or below the team's, until the scheduled start). A player never moves down once the lineup is exchanged.

## Architecture
One orchestrator (n8n + Claude) with four skills, backed by a rules knowledge base and a season memory:

1. **Messaging connector**: one-on-one messages to each player. Email or Slack DMs for the MVP; SMS via Twilio is a stretch goal. Do not try to read iMessage/WhatsApp group chats (no practical API).
2. **Availability parser (LLM)**: free-text reply → `{status, time_window, note}`. Prompt in `prompts/availability_parser.md`.
3. **League rules knowledge base (RAG)**: the league's rulebook, retrieved with citations.
4. **Rules checker (code)**: `src/rules_checker.py`. Deterministic. Can veto any lineup. ALTA rules R1 to R8: format, roster, one line, availability, pair movement, player movement, sandbagging, roster add-ons. Also gives each player's and pair's allowed lines. `src/line_times.py` compares a time limit ("until 16:00") with line start times. `src/messages.py` builds each player's text from the lineup, so times and line numbers never come from a model.
5. **Lineup planner (code first)**: `src/planner.py` searches the legal lineups and ranks them (stability against last week or the current lineup, fairness, time limits, preferred side, the captain's ranking, fixed pairs, rested players), with a reason and rule ID for every line, and says why when no legal lineup exists. The captain decides the order. A model may phrase the message to the captain; it never decides who is legal.
6. **Season memory**: each player's last legal line, each pair's last line together and win/loss record (the movement and sandbagging rules need these), matches played, reliability.
7. **Messenger and sub finder**: confirmations, nudges, sub requests.

## Non-negotiable design rules
- **Hard eligibility rules live in code, never in the model.** The LLM proposes; `rules_checker.check_lineup()` must return no violations before anything is sent.
- **Ask, don't guess.** Low-confidence parses trigger a clarifying message to the player.
- **Captain approves** every lineup and any message to the whole team.
- **Explain every slot** with a one-line reason and the rule ID it relied on.
- Store only roster data: names, contact handles, ratings, availability, results.

## Data (all synthetic)
- `data/roster.json`: 16 fictional players on a Sunday Women AA-3 team (level flights like AA-3 or A-2, preferred side).
- `data/alta_leagues.json`: line counts and start times for every adult ALTA league (from the Fall 2026 rules).
- `data/league_config.json`: this team's league, level and the movement limits.
- `data/season_history.json`: made-up weeks 1 and 2 (lineups and results), the input to the movement and sandbagging checks.
- `data/schedule_sunday_women_A.json`: six synthetic regular-season Sundays. (`data/schedule.json` is the old Saturday sample, kept only because the parser eval sets refer to its matches.)
- `data/league_rules_ALTA.md`: the rules the checker implements, with section references. Use as the starting point for rules retrieval (RAG). The old `league_rules_SAMPLE.md` is superseded and can be deleted.
- `data/labeled_replies.jsonl`: labeled availability replies (tuning set: the parser prompt was written against these). Grow to ~200.
- `data/heldout_replies.jsonl`: 30 held-out replies for match m02. **Never tune the prompt on these.** Run them to get the real accuracy number. If you read the results and change the prompt, write a fresh held-out set before quoting accuracy again.

## Commands
```bash
pip install -r requirements.txt
pytest -q                                   # rules checker, line-time and message tests
python evals/score_parser.py preds.jsonl    # score parser predictions against the tuning set
python evals/score_parser.py preds.jsonl --heldout   # score against the held-out set
python evals/heldout_to_n8n.py              # print the held-out replies as JS for the n8n Code node
python n8n/build_nodes.py                   # regenerate the n8n Code-node files (see "n8n nodes" below)
```

## n8n nodes
n8n Cloud cannot run the Python modules, so the rules and time-fit logic also exist as JavaScript in n8n Code nodes:
- `n8n/src/rules_core.js`, `n8n/src/time_fit_core.js` and `n8n/src/planner_core.js` are JavaScript copies of `src/rules_checker.py`, `src/line_times.py` and `src/planner.py`. `n8n/src/setup_core.js` has no Python copy.
- `python n8n/build_nodes.py` combines them with the data in `data/*.json` and writes `n8n/nodes/*.js` (paste into Code nodes) and `n8n/checker_cases.json` (test cases plus the Python answers).
- `tests/test_n8n_nodes.py` runs the generated node code in Node.js and requires the same output as Python, messages included. **When you change a rule, change both the Python and the JavaScript, rebuild, and keep the tests green.**
- Live n8n workflows, each on its own canvas with a note explaining what it does and how it connects:
  - **Weekly 1 of 3 - Read player replies**: the parser, the follow-up question, and which lines fit a time limit. Uses 20 sample replies for now.
  - **Weekly 2 of 3 - Check a lineup (ALTA rules)**: the rules checker (R1-R7). Called by workflow 3, and runnable by hand with sample lineups.
  - **Weekly 3 of 3 - Plan lineups (ALTA rules)**: the planner. It sends every option it proposes to workflow 2 for a second, independent check.
  - Roster, config and season history are still embedded as sample data in the planner and checker nodes. They move to the data tables below next.
- Setup workflows (all built, tested with sample data), each its own canvas named "Setup N of 5 - ...": **1 Invite a captain (email)** (you run it; saves the invite, Gmail send off), **2 Confirm league and season** (form path `tca-setup-2-league`), **3 Upload the roster** (`tca-setup-3-roster`), **4 Upload the schedule** (`tca-setup-4-schedule`; accepts Excel, CSV, or the printed ALTA division schedule PDF as is, which it reads by text with no AI: the captain types her team number, or it is matched from her name against the captains listed, and home/away and facility come from the "Team 8 at Team 1" pairings; the PDF's league, season and year must match what she confirmed in step 2. **Setup 4's "Prepare the check" node has `TEST_MODE = true` for now, which skips those matches and defaults to team 1. Set it to false before a real launch.**), **5 Review and send intro emails** (`tca-setup-5-send`, marks the team `ready`; the Gmail node is ON but a `TEST_MODE = true` node sends only one copy to the tester, **set it to false before a real launch or real players get emailed**), **Weekly 4 - Send the captain the ALTA entry sheet** (lineup laid out like ALTA's page for the captain to copy and publish herself; the agent never logs in to ALTA; Gmail off). Pages 2 to 4 call **Setup helper - Check what the captain entered**, which runs `setup_core.js`. As of Nov 25, Setup 2 to 5 are published in n8n. The real browser file upload has only been tried with test data.
- Setup flow: the captain gets an invite email with a private link, confirms league and season, then uploads a roster and a schedule (CSV or Excel). The checks are in `n8n/src/setup_core.js` (JavaScript only, tested by `tests/test_setup_import.py` with made-up files in `tests/fixtures`). Templates for the captain are in `templates/`. Data tables in n8n: **WhosOn captain invites and teams**, **WhosOn team players**, **WhosOn team matches**. Email is the first channel; nothing is sent until an inbox is connected and you approve.
- Planner weights (move 4, newcomer 3, new pair 6, risky time limit 12, matches played 1, same side 2, ranking 2, reserve 10) are whole numbers in `WEIGHTS`, in both languages, so results match exactly. They are a first guess; tune them with a real captain.

## Rules retrieval (RAG)
- `python src/build_rulebook.py` splits ALTA's General Rules text into about 70 citable sections (`data/rulebook/sections.json`). **`data/rulebook/` is gitignored: the repo is public, so never commit ALTA's rulebook text.** Source text: `osascript -l JavaScript src/pdf_text.jxa.js /full/path/rules.pdf > data/rulebook/general_rules_fall2026.txt`.
- `src/rules_search.py` (keyword search, no embeddings) with a JavaScript copy in `n8n/src/search_core.js`. The n8n Code nodes in "WhosOn Rules 2" hold a hand-pasted compact copy (not built by `build_nodes.py`): change all together.
- First-run score: right section in the top 4 for 23/24 questions (`data/rules_questions.json`) and 9/10 unseen ones (`data/rules_questions_heldout.json`; top 1: 6/10). `python evals/score_rules_search.py`. Known miss: "two lines in the same match day" (I.B).
- n8n: **WhosOn Rules 1 - Load the rulebook** (upload `sections.json` once) and **WhosOn Rules 2 - Ask the ALTA rules** (Claude Haiku answers only from retrieved sections; code rejects bad citations). Table **WhosOn rulebook sections** holds only III.E, III.F and IV.G until the file is uploaded. Both unpublished.

## Landing page
- **Product name (Nov 25, "for now"): WhosOn**, formerly Tennis Captain Agent. Not cleared for trademark (Parker Software owns a WHOSON mark) or domain. GitHub repo is kimmymallanda/WhosOn. Unchanged on purpose: local folder, agent Gmail address, and `tca-` form/webhook paths.
- `site/index.html`: flashy front page; the visitor picks ALTA (beta), USTA or Custom League incl. pickleball (both waitlist only, not built). `site/join.html?league=alta|usta|custom`: detail page and email signup.
- **Messaging priority (captain's call):** the headline benefit is ending the 50-text chase to confirm availability ("Messy replies, sorted"). Lineups and rules are secondary.
- Signup posts to n8n **WhosOn Website - Beta signup** (table **WhosOn beta signups**; `source` records the league; one test row, test.signup@example.com). The workflow is unpublished and the pages are not hosted yet.

## Weekly availability by email (Nov 25)
- **Captain's rule:** the request goes out each Monday during the season; replies are due Wednesday 11:59 PM (Atlanta time). "During the season" = a team with status `ready` has a match in the next six days.
- **Captain's rule:** no alerts as replies arrive. One digest at 12:00 AM Thursday: who's on, who hasn't replied, suggested follow-ups and a suggested lineup.
- n8n **WhosOn Weekly A - Ask who can play (Mondays)** (Mon 9 AM; `TEST_MODE = true` in "Write the emails") and **WhosOn Weekly B - Read replies and show who's on** (hourly Mon-Wed collects; digest emailed Thu 12:00 AM only). Both unpublished, so nothing is scheduled yet. Inbox: tenniscaptainagent@gmail.com. Table **WhosOn availability**. Logic: `n8n/src/replies_core.js` (hand-copied into the Code nodes), tests in `tests/test_replies.py`.
- **Captain's rule (Nov 25): captains never chase.** Weekly B emails an unclear player one follow-up (before the deadline, `TEST_MODE` on, `followed_up` column).
- Known gaps: the list is not yet fed to the planner; a Tuesday league would have its Wednesday deadline after the match; the captain's address is hard-coded to the tester.

## Email design
- All emails use `layout()` in `n8n/src/emails_core.js` (logo drawn in HTML). n8n Code nodes hold hand-pasted copies: change both. `SITE_URL` is empty until the website is hosted, so the logo does not link yet.
- **Captain's rule:** the digest lineup must include movement and sandbagging rules. "Check movement rules" in Weekly B replaces the draft with one passing R5-R7 against **confirmed** rows in **WhosOn match results** (`n8n/src/movement_core.js`; `tests/test_movement.py` checks it with the Python checker). It warns when a past match has no scorecard. Not checked: stronger-below-weaker (III.E, level is only a preference), provisional lineups, and sub picks.

## Scorecards (match history)
- **Captain's rule:** after each match the captain emails the agent a photo of the signed paper scorecard or a screenshot of ALTA's scorecard page.
- n8n **WhosOn Match - Read scorecards** (hourly, unpublished; Claude Sonnet reads the image, code checks it, the captain replies CONFIRM). Table **WhosOn match results** (our players only; only `status = confirmed` counts). JPG/PNG only, not PDF or HEIC. Logic: `n8n/src/scorecard_core.js`, `tests/test_scorecard.py`. Test image: `demo/make_sample_scorecard.py`.

- **Captain's rule (Nov 29):** every communication shows the help address tenniscaptainagent@gmail.com. `layout()` has it (`SUPPORT_EMAIL`), as do the web pages. In n8n it is appended in each Gmail node's message (text added there, not in the Code nodes); if you re-paste a Code node built from the new `layout()`, remove it from that Gmail node or it shows twice. Nothing alerts the user to help requests: that inbox must be checked.

- **Captain's rule (Nov 30):** every website sign-up (ALTA, USTA or custom) emails a notice to tenniscaptainagent@gmail.com (node in "Website - Beta signup", published). Nothing is sent to the person. Repeat sign-ups notify again.
- **Website live (Nov 29):** https://kimmymallanda.github.io/WhosOn/ publishes only `site/` (`.github/workflows/pages.yml`, on push to main). "Website - Beta signup" is **published**, so signups are real. This replaces the earlier "not hosted / unpublished" notes. In n8n the logo link is added by a `.replace()` in each Gmail node's message; the pasted Code nodes still have `SITE_URL = ''` (keep it empty there, or remove the `.replace()`).

## Mock week with the beta captain (Dec 7-13)
- **One switch for her mail:** the `captain_email` on the `practice` row in **WhosOn captain invites and teams** (status `practice`). It is the user's address now. Changing it to the tester needs the user's approval (it makes workflows email her). Weekly B (summary) and Subs (captain mail, cc) read it in their Gmail node expressions, only for mock `-practi` matches. Remove those expressions before real teams run.
- **WhosOn Practice - Pretend week** makes the summary and lineup. **WhosOn Practice - Drop-outs and sub answers** acts for a made-up player; wait a minute, then run **WhosOn Subs** ("Check now"). Everything is run by hand (unpublished).
- Rehearsed Nov 29 with all mail going to the user: summary, lineup, drop-out, bench asked, sub says yes. Not yet done: the captain's Yes button for this run, a mock scorecard with the practice names, the Monday email preview (forward a test copy).

## Owner-only mock week (restarted from sign-up, Mon Nov 30; first match Sun Dec 6)
- The owner signs up on the website, gets the Setup 1 invite, and does Setup 2-5. Files: `private/mock-week/roster.csv` and `schedule.csv` (gitignored). Players A and B are the owner's addresses; C-O are agent plus-addresses with hand-filled replies.
- Mock-only edits in n8n (not in `n8n/src`), keyed on an `OWN` address list: Setup 5 "Test mode: only email Kim" (published), Weekly A "Mock team goes to its players", Weekly B "Send the follow-up", Subs "Emails to send". Remove after testing and republish Setup 5.
- The earlier shortcut team `mockme` is status `retired`; its and the old practice team's Dec 6 requests were re-dated to Nov 1 so they stay closed.

## Mixed Doubles and test modes
- **ALTA Mixed (captain's rule):** 5 lines, each 1 man and 1 woman. Roster needs a Gender column (Setup 3 reads it into **WhosOn team players**). `draftLineup(..., mixed)` handles it; `src/planner.py` and the rules checker do not yet.
- `TEST_MODE` is **true** in Weekly A, Weekly B ("Who is on": digest goes to the tester) and Setup 5. It is **false** in Setup 4 (schedule must match the league). Do not turn the others off without the user's approval.
- Beta-tester drafts live in `private/` (gitignored). Never commit a tester's name or address.

## Email replies and look (Nov 30)
- Weekly subjects show "(ref 1206-d1bff8)". Code still writes `[WhosOn <match key>]`; the Gmail nodes shorten it, and Weekly B accepts either. Its inbox search is `{subject:WhosOn subject:ref}`: keep both if you change it.
- iPhone Mail can send replies with **no plain-text part**. Weekly B, Subs and Scorecards fall back to the HTML (`htmlText` in `replies_core.js`). Any new inbox reader needs the same.
- The header tagline is white 14px (was lime, hard to read in iPhone dark mode). In n8n it is set in each Gmail node's message, or swapped there for tagline built inside Code nodes.

## Sub finder (late drops)
- **Time limits warn, never block:** if the chosen sub's availability has a time limit that clashes with the line (1 to 3 hours long), the "You're in" and captain "Done" emails say so (`addTimeWarnings`; n8n node "Add time warnings", reads **WhosOn availability**).
- Sub subjects show a short reference, "(ref 6d79-1)". Code still writes `[WhosOn sub <id> cN]`; the "Send the emails" Gmail node shortens it (`friendlySubject`). Replies with either form are matched.
- **Captain's rule (Nov 30, replaces the captain's Yes/No pick):** a dropping player emails the agent; the agent emails every eligible available player not in the lineup, copying the captain; **the first clear yes gets the spot**; the others are told they are not needed and the captain is notified. A conditional yes does not count: the player is asked once more for a plain yes or no. The captain does not approve the pick (an exception to "Captain approves").
- Eligibility: bench only (same gender in Mixed), plus R5-R7 against **confirmed** rows in **WhosOn match results** (`whyNot` in `subs_core.js`). With missing scorecards the check only covers what is recorded.
- n8n **WhosOn Subs - Find a replacement** (every 5 minutes, unpublished, `TEST_MODE` on), so notices can lag a reply by up to 5 minutes once published. Tables **WhosOn lineups** (line 0 = available, not selected), **WhosOn sub requests**, **WhosOn match results**. Logic `n8n/src/subs_core.js` (hand-pasted into the Code nodes: change both), tests `tests/test_subs.py`.
- Rehearsed Nov 30: drop-out sent by real email; the bench yeses were made up. All run by hand.

## Updated lineups, practice page, tests (Nov 25)
- **Captain's rule:** lineups update automatically as things change. After the digest, Weekly B (hourly until match day) emails "UPDATED lineup" only when the suggestion section changes (table **WhosOn digests**). Sub finder marks a dropped player unavailable.
- **WhosOn Practice - Pretend week** (unpublished; Execute workflow opens the page): 15 made-up mixed players, runs Weekly B for that match through its "When asked for a digest" trigger.
- **WhosOn Test - Email the agent as a pretend player**: testing only, mails the agent from itself.
- Tested live: follow-up and its answer, updated-lineup email, drop -> ask -> reply -> captain pick -> lineup change, practice week. With pinned data: Monday schedule path, scorecard checks. **Not tested:** Claude reading a real scorecard image; anything running on its own schedule (all weekly/sub/scorecard workflows are unpublished).
- Test rows remain in the WhosOn tables (match keys ending `-sample`, `-practi`, `-e2e`, `-e2esub`).

## Rules question web page (Week 1 lab: webhook)
- `webapp/ask.html` (open from disk; keep it off the public site) posts `{message}` to the n8n webhook `whoson-rules` and shows `{response, citation[], reasoning}`. Test mode uses `/webhook-test/` (click Execute workflow before each question).
- `python3 n8n/build_webhook.py` writes `private/whoson-rules-webhook.json` (**WhosOn Rules 3**), with the rulebook sections embedded, so it stays in `private/`. Import it in n8n (Import from File).
- Tested Nov 29 only against a local stand-in running the workflow's Code-node text with a faked Claude answer. Later that day it was imported (id `at8HN1atGCtGbeUf`, unpublished); the Claude node needed re-adding to get Gateway credits (the generated file has no credential). A manual run in n8n returned a correct cited answer (III.E). **Confirmed working end to end** the same day: the captain clicked Execute workflow, then asked from the page in test mode (execution 226). Left unpublished.

## Course plan
| Week | Dates | Build | Gate |
| --- | --- | --- | --- |
| 1 Foundations | Nov 16–22 | First n8n agent: parse availability replies | 10 messy replies parsed |
| 2 Retrieval | Nov 23–29 | RAG over league rules; rules checker in code | Cites the rule it applies |
| 3 Evals | Nov 30–Dec 6 | Subagents + connectors (email/Slack); judge-model eval | Baseline accuracy set |
| 4–5 Build | Dec 7–20 | Season memory, sub-finding, captain approval loop | 9pm-drop demo works |
| Break | Dec 21–Jan 10 | Interview 3–5 captains, harden demo, pitch | A real captain tries it |
| Pitch Day | Jan 11–12 | Live demo: the 9pm drop | Judges' feedback |

## Targets
Parsing accuracy 95%+ · lineup validity 100% · captain acceptance 80%+ · sub filled within 2 hours · captain time under 10 min per match.

## Conventions
- Python 3.11+, type hints, small pure functions; every rule check returns a rule ID.
- n8n workflows are built in the n8n UI (or by Claude through the n8n tools); export them to `n8n/` as JSON when stable. Code-node logic comes from `n8n/src/` via `n8n/build_nodes.py`, never hand-edited in n8n.
- Keep secrets (Anthropic API key, Twilio) in `.env`, never committed.
