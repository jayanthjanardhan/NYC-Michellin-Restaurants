# NYC Michelin Availability

The v1 spec is `SPEC.md`; research behind it is in `docs/research/`.

## Agent skills

### Issue tracker

Issues and specs live in this repo's GitHub Issues, managed with the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

## Coding standards

Follow `codingstandards.md`. Its top half is written for TypeScript; the "In this repo (Python)" section is how each rule applies here.

## Checks before every commit

Commits run `.githooks/pre-commit`: `ruff check`, then the test suite, which must finish within 5 seconds (`scripts/pre_commit.py`). Turn it on in a fresh clone with `git config core.hooksPath .githooks`. Don't skip it with `--no-verify`; fix the lint or the tests, and keep new tests fast.

## Software factory

Agents in GitHub Actions explore, build and review issues when you label them (`agent:explore`, `agent:implement`, `agent:review`, `agent:implement-spec`). See `docs/agents/software-factory.md`. `package.json` is for the factory's tooling only; the app is Python.

## Factory evals

`evals/` holds the offline eval of the factory (#48): its cases, hidden tests and reference solutions. Leave it untouched unless the ticket is about evals. `npm run eval -- run implement` runs it; `npm run eval:test` tests the harness. See `evals/README.md`.

## Cloud sessions

In a Claude Code cloud session (claude.ai/code or the Claude mobile app), `scripts/cloud_session_start.sh` runs at start-up from `.claude/settings.json`: it runs `uv sync` and turns on the pre-commit hook. It does nothing on a laptop. Cloud sessions can't see the tracker on the owner's Mac (its database and log), and must never call Resy or any live site.
