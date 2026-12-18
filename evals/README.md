# Factory evals

An offline eval of the software factory's Implement and Review stages, run by hand. The design is the spec in #48.

## Running it

```sh
npm run eval -- run implement
```

It runs the Implement stage, as it is in your working copy, on every case in `evals/implement/`, once each, with the real agent. It needs `CLAUDE_CODE_OAUTH_TOKEN` (make one with `claude setup-token`). Nothing is written to GitHub.

Each run gets a folder in `evals/runs/` (not committed). It holds one `<case-id>.json` record per case and a `cases/<case-id>/` folder with the case's clone, its `io/` folder and the agent's log.

For each case the harness:

1. builds a throwaway repo from the case's base commit: the tree only, committed once, with no later history and no `evals/` folder;
2. blocks Resy for every Python process in the case. `*.resy.com` lookups fail at once and are logged to `resy-violations.log`;
3. puts the case's `ticket.md` where the Implement stage reads it, and runs the stage;
4. installs the hidden test bundle into the clone, then grades. The case is **correct** if the hidden tests pass, the whole suite passes and ruff is clean;
5. asks the judge (Sonnet 5.5, in its own folder) each checklist item about the agent's change, yes or no with a reason. The case **meets spec** if every item is yes. A **strict pass** is correct and meets spec. The judge's sessions are copied into `cases/<case-id>/judge-sessions/`, and its tokens and cost are recorded apart from the stage's, under `judge`.
6. copies every session file the stage started (sub-agents included) into `cases/<case-id>/sessions/` and records, per session and per case: tokens (input, cache writes, cache reads, output), API-equivalent dollars from the dated price table in `.sandcastle/agent-workflows/eval/prices.ts`, turns, tool calls and tool errors. Setup, agent, grading and judge time are recorded separately; agent time is the latency. Any Resy attempt is listed in the record's `resyViolations`.

## An Implement case

One folder per case, `evals/implement/<id>/`:

| File | What it is |
|---|---|
| `case.json` | `id` (same as the folder), `set: "implement"`, `provenance` (`history`, `history+planted` or `synthetic`), `kind`, `baseCommit`, `checklist` (the spec as yes/no items, at least one), optional `smoke` and `sources` |
| `ticket.md` | What the implementer is given. For a history case it describes the symptom, never the fix. |
| `hidden/` | Files installed into the clone before grading, at the same relative paths, replacing any file of that name. Name Python files `*.py.txt`: the suffix is dropped on install, so nothing here is collected as a test. The graded tests are `tests/**/test_*.py`. Ship any shared test harness the tests need (e.g. `tests/seam1.py.txt`). |
| `reference.patch` | A solution that passes, applied with `git apply` at the base commit. |

`npm run eval:test` tests the harness itself, end to end, with a scripted fake agent. It needs uv's cache to hold the app's dependencies, because grading runs offline.
