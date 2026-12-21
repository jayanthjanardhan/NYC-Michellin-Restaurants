# Factory evals

An offline eval of the software factory's Implement and Review stages, run by hand. The design is the spec in #48.

## Running it

```sh
npm run eval -- run implement
npm run eval -- run review
```

Each command runs one stage, as it is in your working copy (uncommitted edits included), on the cases in `evals/implement/` or `evals/review/`, once each and four at a time, with the real agent and the Sonnet 5.5 judge. It needs `CLAUDE_CODE_OAUTH_TOKEN` (make one with `claude setup-token`). Nothing is written to GitHub.

To run on GitHub's machines instead of your Mac, start the "Eval — Run A Set On GitHub" workflow by hand (`gh workflow run eval.yml -f set=implement -f smoke=true`). It runs the same command with the same filters and uploads the run folder, the updated scoreboard and labels, and a log of any Resy lookups as an artifact. It commits nothing and writes no issue, PR, comment or label. Resy is blocked for every process on the runner, not only Python, by `.sandcastle/agent-workflows/eval/block-resy.sh`: by DNS, which logs every lookup, and by the firewall, which stops any HTTP or TLS connection that names Resy however it found the address. A warning on the run says if anything tried.

To run fewer cases, filter. Each filter can repeat, and all of them must match:

```sh
npm run eval -- run implement --smoke                 # the cases flagged "smoke": true
npm run eval -- run implement --case joo-ok-offline   # by id
npm run eval -- run review --provenance synthetic --kind board-ui
npm run eval -- run implement --difficulty hard       # easy, medium or hard
```

An unknown case, a provenance or kind no case has (a typo), or filters that match nothing are a usage error (exit 2).

Each run gets a folder in `evals/runs/` (not committed). It holds one `<case-id>.json` record per case, the run's `summary.json`, and a `cases/<case-id>/` folder with the case's clone, its `io/` folder, the agent's log, and the stage's and the judge's session files.

Every record and summary carries the **factory version** it measured: the source repo's commit, a `dirtyHash` (sha256 of uncommitted changes under `.sandcastle/agent-workflows/`, `.claude/skills/` and `codingstandards.md`, null when there are none), and the stage and judge model IDs. Two runs with the same version measured the same factory.

A case that errors is an **infra error**: `rate-limit` (the API's rate or usage limits, overloaded), `harness` (setup, grading) or `judge` (the judge failed or gave an answer it couldn't read). It never counts as a failure: it is left out of every score and counted apart in `summary.json`. A case whose judge failed is out of every score, even correctness and verdict accuracy, which need no judge; its test results and verdict stay in its record. The run ends with a warning naming those cases, with the `--case` flags to rerun them, and `summary.json` lists them as `judgeFailed`. The agent's own failure (a crash, a non-zero exit, a timeout) is not an infra error: the case is judged and graded as the agent left it, records `agentError`, and fails, as it would in the factory, where a crashed stage opens no PR.

### The scoreboard

Every run appends one row to `evals/scoreboard.csv`, which is committed: the trend line of the factory. A row holds the date, set, filters, factory version, case and infra-error counts, and every headline metric. For Implement that's strict pass, correct and meets spec. For Review it's recall per category, verdict accuracy and false alarms per clean case. Both sets add total and median dollars, tokens and agent time over graded cases, from the stage's sessions; the judge's cost isn't the factory's.

At the end of a run, the terminal shows each headline metric and its change since the last run of the same set on the scoreboard. Implement and Review runs are never compared with each other. Commit the new row with the change it measured.

The row is written once every case has finished. A run that crashes partway writes no row. A `scoreboard.csv` with columns other than the current ones, or a cell that isn't a number where one belongs, stops the run before any case starts: the harness won't append to it. Dollars and tokens count only the graded cases whose session trace could be read. Agent time counts every graded case. Tokens are every token the stage's sessions used, cache reads and writes included; the record's `split` breaks them down, and dollars weigh them by price.

### Checking the judge

`evals/labels.json` holds your answers to the judge's questions, committed. A label is about one output: one agent's change, or one review. It pins that output with the run it came from, a hash of everything the judge was shown, and the judge's model. For each question it keeps the judge's answer next to yours: each checklist item met or not (Implement); each known defect found or not, and each clean-case finding valid or not (Review).

After each run, every case it graded that has no confirmed label gets one, with your answers starting as the judge's and `"confirmed": false`. Change the `owner` answers you disagree with, set `"confirmed": true`, and commit the file. Confirmed labels are never overwritten. Unconfirmed ones follow the latest run. Labels for cases not in the run stay as they are.

Each run prints, and writes to `summary.json` as `judgeAgreement`, how often the judge agreed with you over every confirmed label: overall, by set, and by kind of answer (checklist, defects, flags). Both answers in a label are about the same output, so the figure measures the judge alone, not how the agent did this time. It changes only when you confirm or correct labels. A malformed labels file stops the run before any case starts.

### The report

Every run also writes `report.html` into its run folder. Open it in a browser; it works offline and fetches nothing. It shows:

- the factory version, date, filters, cases run and infra errors;
- a tile per headline metric with its change since the last run of the set;
- the headlines broken down by difficulty (easiest first), by provenance and by kind;
- a case table you can sort by any column (click again to reverse) and filter by provenance, kind and result;
- each case in full: the ticket or PR, the agent's diff (`cases/<id>/change.diff`), the hidden-test output and each checklist item with the judge's reason; for Review, the verdict and each known defect found or missed, with the comment it was matched to.

Each case also lists its sessions, the stage's and then the judge's. Each one expands into a timeline, one entry per turn: the time it took, its tokens, what it said, and each tool call with a shortened result. A sub-agent's session sits under the call that started it. The extraction pass, the same session resumed, shows as its own session. Every session links to its raw file in the run folder.

The run's records are embedded in the page as JSON (`<script id="eval-records">`), the same as the record files.

### Every case

1. The harness builds a throwaway repo from the case's base commit: the tree only, committed once, with no later history and no `evals/` folder. The factory's context, `.claude/skills/` and `codingstandards.md`, is laid over it from your working copy, because the stage prompts name them and most history cases predate them. A file a Review case's `pr.patch` changes stays at its base version, so the patch applies.
2. Resy is blocked for every Python process in the case: `*.resy.com` lookups fail at once and are logged. The record lists them in `resyViolations`.
3. Every session file the stage started (sub-agents included) is copied into `cases/<case-id>/sessions/`, the judge's into `judge-sessions/`. The record has, per session and per case: tokens (input, cache writes, cache reads, output), API-equivalent dollars from the dated price table in `.sandcastle/agent-workflows/eval/prices.ts`, turns, tool calls and tool errors. Setup, agent and judge time are recorded separately; agent time is the latency.

### An Implement run

The case's `ticket.md` goes where the Implement stage reads it, and the stage runs. Then:

1. The judge answers each checklist item about the agent's change, yes or no with a reason. It reads the clone as the agent left it, before the hidden tests go in. The case **meets spec** if every item is yes.
2. The hidden test bundle is installed into the clone and the case is graded. It is **correct** if the hidden tests pass, the whole suite passes and ruff is clean.

A **strict pass** is correct and meets spec. The run's `summary.json` holds the strict-pass, correct and meets-spec rates and the infra error counts.

### A Review run

The case's PR is applied as one commit on branch `pr`, with a local bare repo as `origin` holding `main`, so the review's diff against `origin/main` works with no network. The case's `ticket.md` is the review's spec. The Review stage runs, then the judge reads its verdict, comments and fixes:

- per known defect: found if a comment within 5 lines of it, or the verdict, names it;
- on a clean case: each of the review's findings, valid or not.

The run's `summary.json` holds recall per defect category, verdict accuracy (CHANGES REQUESTED on defective cases, PASS on clean ones), false alarms per clean case (findings the judge rated invalid), and a **pending confirmation** list: findings on clean cases the judge rated valid. Those may mean the case isn't clean; you decide.

## An Implement case

One folder per case, `evals/implement/<id>/`:

| File | What it is |
|---|---|
| `case.json` | `id` (same as the folder), `set: "implement"`, `provenance` (`history`, `history+planted` or `synthetic`), `kind`, `difficulty` (`easy`, `medium` or `hard`), `baseCommit`, `checklist` (the spec as yes/no items, at least one), optional `smoke` and `sources` |
| `ticket.md` | What the implementer is given. For a history case it describes the symptom, never the fix. |
| `hidden/` | Files installed into the clone before grading, at the same relative paths, replacing any file of that name. Name Python files `*.py.txt`: the suffix is dropped on install, so nothing here is collected as a test. The graded tests are `tests/**/test_*.py`. Ship any shared test harness the tests need (e.g. `tests/seam1.py.txt`). |
| `reference.patch` | A solution that passes, applied with `git apply` at the base commit. |

`difficulty` is a prediction, set when the case is written: **easy** is a data edit or one local change; **medium** is a mid-sized change, or a small one that takes real reasoning (timing, ordering, schema); **hard** is a large or multi-module feature, or subtle timing, outage or budget logic. A baseline run is how to check it: a case whose pass rate disagrees with its tier should move.

Before a case enters the set, check it:

```sh
npm run eval -- validate implement --case <id>
```

In throwaway clones of its base commit, the hidden tests must fail without a fix, and with `reference.patch` applied the hidden tests, the whole suite and ruff must pass. Ruff is checked only where the project used it at the base commit: a case from before then isn't held to it, by the validator or in a run. Each case is reported as `VALID`, `INVALID` with why (including a malformed case folder), or `ERROR` when the check itself couldn't run (git, uv, no such base commit), which says nothing about the case. Without `--case`, every case is checked, one folder at a time. It exits 0 only if every checked case is valid, 2 on an unknown `--case`, and no agent runs.

How the history cases were built, and what history left out, is in [history-inventory.md](history-inventory.md). A case split from a fix commit with several bugs may sit on a small base commit tagged `eval-base/<case-id>`: fetch tags (`git fetch --tags`) before running or validating it.

## A Review case

One folder per case, `evals/review/<id>/`:

| File | What it is |
|---|---|
| `case.json` | `id`, `set: "review"`, `provenance`, `kind`, `difficulty`, `baseCommit`, `defects`, optional `smoke` and `sources`. Each defect: `file`, `line` (a line `pr.patch` adds or changes, numbered on the new side), `category` (`logic`, `standards`, `spec` or `docs`), `severity` (`high`, `medium` or `low`), `description`. No defects means a clean case. |
| `ticket.md` | The PR's ticket or spec, as the review would read it. |
| `pr.patch` | The PR's diff, applied with `git apply` at the base commit. |

[`review-inventory.md`](review-inventory.md) lists every Review case, with its defects and where it came from. A case's defect is planted or undone in the PR's code only; any test that would catch it is taken out of the patch too, so the defect isn't given away by a failing test.

A Review case's `difficulty` is how hard its defects are to find, not how bad they are: severity says what a miss costs, difficulty says how likely one is. **easy** is a short diff whose defect shows on the line itself, or a small clean change; **medium** is a mid-sized diff, or a defect that takes reading the code around it; **hard** is a defect that only shows by reasoning about behaviour across modules (timing, outages, the request budget), one buried in a long diff, several defects to find in one change, or a long clean change in tricky logic, where the test is not raising a false alarm.

## Testing the harness

`npm run eval:test` tests the harness itself, end to end, with scripted fakes for the agent and the judge. It needs uv's cache to hold the app's dependencies, because grading runs offline.
