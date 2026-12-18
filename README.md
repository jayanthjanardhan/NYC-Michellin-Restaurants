# NYC Michelin Availability Tracker

A personal, read-only tracker of reservation openings at NYC's Michelin-starred restaurants. It watches for cancellations and shows them on a local web page. You book the table yourself through the links it gives you.

## What it does

- **Tracks all 71 starred restaurants** (MICHELIN Guide New York 2026) from `restaurants.yaml`.
  - The **36 on Resy** are checked automatically.
  - The rest (Tock, OpenTable, SevenRooms, unknown) are listed as **Offline**, with their booking link or phone number.
- **Covers party sizes 2 and 3** across a rolling **90-day** window.
- **Alerts** on new openings in the next **14 days** during preferred seating (5–8 pm daily, plus 12–3 pm on weekends).
  - Alerts are shown on the page only: unseen ones are highlighted, the tab title counts them, and each slot shows whether it is still open.
  - An opening usually shows up within about 25 minutes, and at worst within about an hour.
- **The Board** (http://127.0.0.1:8000) shows Alert cards on top, then a restaurant × day grid of every open slot. Each time links to booking, and each address links to Google Maps.
- **Reads Resy gently:**
  - requests are spaced 1–2 s apart;
  - a Check makes at most **100 requests**;
  - a Check stops when Resy keeps refusing;
  - a failed read counts as "unknown", never as "no tables".

## Run it

Requires Python 3.12 and [uv](https://docs.astral.sh/uv/).

```bash
uv sync
uv run python -m nyc_michelin   # options: --restaurants, --db, --host, --port
```

This serves the Board and runs a Check every 5 minutes. On the owner's Mac it runs as a login service. Install, redeploy and logs are in [docs/running-on-the-mac.md](docs/running-on-the-mac.md).

## Develop

```bash
git config core.hooksPath .githooks   # once per clone
uv run pytest
uv run ruff check .
```

Every commit runs ruff and the full test suite, which must finish within 5 seconds. Tests never call Resy or any live site.

| Path | What's there |
|---|---|
| `src/nyc_michelin/` | The app: checker, Resy access, scheduler, storage, web page |
| `tests/` | pytest suite |
| `restaurants.yaml` | The restaurant list |
| [SPEC.md](SPEC.md) · [GLOSSARY.md](GLOSSARY.md) | What it does, and the words for it |
| [docs/adr/](docs/adr/) | Decisions since the spec |
| [docs/research/](docs/research/) | Platform research behind the spec |

## Software factory

AI agents in GitHub Actions work on issues when you add a label:

| Label | Does |
|---|---|
| `agent:explore` | Investigates an issue and posts its findings |
| `agent:implement` | Builds an issue and opens a draft PR |
| `agent:review` | Reviews a PR, fixes what it can, and posts a verdict |
| `agent:implement-spec` | Splits a spec into issues and builds them in order |

Setup and retries are in [docs/agents/software-factory.md](docs/agents/software-factory.md). `package.json` holds only the factory's tooling; the app itself is Python.
