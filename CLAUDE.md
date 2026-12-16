# NYC Michelin Availability

The v1 spec is `SPEC.md`; research behind it is in `docs/research/`.

## Agent skills

### Issue tracker

Issues and specs live in this repo's GitHub Issues, managed with the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

## Checks before every commit

Commits run `.githooks/pre-commit`: `ruff check`, then the test suite, which must finish within 5 seconds (`scripts/pre_commit.py`). Turn it on in a fresh clone with `git config core.hooksPath .githooks`. Don't skip it with `--no-verify`; fix the lint or the tests, and keep new tests fast.
