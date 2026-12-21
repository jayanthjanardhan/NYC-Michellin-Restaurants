# Ticket #40: A Baseline Check sends ~1,300 Resy requests at once and got the home IP blocked

## Problem

A Baseline Check sends far more requests to Resy than a normal Check, all at once, and the first one got the owner's home IP blocked.

On 2026-12-15 the tracker's first Check on the MacBook was a Baseline for all 36 Resy restaurants. It made **1,342 requests over 33 minutes** (72 calendar Reads and 1,270 times Reads, about 1.5 s apart). That's because a Baseline reads the times of every available date across the whole 90-day Tracking Window. Near the end, Resy's bot protection began answering times requests (`/4/find`) with empty HTTP 500s. Calendar requests kept working. The service was stopped. A single times request on 2026-12-16, about 24 hours later, **still got an empty 500**: the home IP is still blocked for times Reads.

This is the same block the Droplet got ([#37](https://github.com/jayanthjanardhan/NYC-Michellin-Restaurants/issues/37)), only it took far more requests from the home IP. A normal Check reads about 60 to 100 times (SPEC §7.3), but a Baseline happens:

- on the first Check ever,
- for every restaurant newly added to `restaurants.yaml`,
- for **every restaurant after the MacBook has been asleep for more than an hour** (SPEC §7.2 rule 4), so roughly every morning.

So once the block lifts, restarting the tracker as it is now would probably get the home IP blocked again, and the same would likely happen after most nights.

## What to decide

How a Baseline should read the Tracking Window without a burst like this. Options to weigh:

- **Spread a Baseline over several Checks.** Read the Alert Window's times first, and leave the later dates to the existing hourly, staggered later-dates reads (`LATER_TIMES_EVERY`), rather than reading all 90 days at once.
- **Cap the requests per Check**, and carry the rest over to the next Check.
- **Space requests more widely** during a Baseline.
- **Reconsider the re-baseline after sleep.** After a night's sleep, is every restaurant's next Read really a Baseline of the full window, or only of what has gone stale?

Whatever is chosen has to keep the rules in SPEC §7.2: a Baseline never alerts, and slots seen before their date entered the Alert Window are not New Slots (rule 7).

## Also: put Resy access behind one module

The request limit adds a fourth rule to how the tracker talks to Resy. Today the rules are split across three modules, and a caller has to put them together by hand:

| Rule | Where it lives | Who puts it in place |
|---|---|---|
| HTTP, API key, header order, errors become `ReadFailed` | `HttpResyReader` (`resy.py`) | `__main__.py` |
| Requests 1-2 s apart | `SpacedReader` (`schedule.py`) | `__main__.py`, by hand: `SpacedReader(HttpResyReader())` |
| Stop when Resy keeps refusing | `_BlockGuard` (`checker.py`) | `run_check`, inside the Check |
| **New:** at most N requests per Check | (this issue) | ? |

The ordering rules are written only in docstrings ("spacing requests 1-2 s apart is the caller's job", "wrap a real reader in `SpacedReader`"). If a caller forgets the wrapper, nothing fails: the tracker just sends requests to Resy as fast as it can, from the home IP. Rather than add a fourth wrapper, put spacing, the block guard and the request limit behind one Resy-access module whose interface the Checker can't get wrong. Only the HTTP part and the fake should stay swappable at the `ResyReader` seam. Where the new seam goes, and whether the limit belongs in that module or in the Checker's choice of which Reads to make, is part of deciding this issue.

## Acceptance criteria

- [ ] No Check, including a Baseline of every restaurant, sends more than a set number of requests (to be decided, near a normal Check's 60 to 100).
- [ ] A Baseline still alerts on nothing, and dates read later in a spread-out Baseline don't alert either.
- [ ] Tests cover a full Baseline after more than an hour asleep.
- [ ] Spacing, the block guard and the request limit are put in place in one module. No caller has to wrap a reader by hand, and the Checker can't be given a reader that skips them.
- [ ] SPEC §7.3 and ADR 0006 (or a new ADR) say how a Baseline's requests are limited and why.
- [ ] Only after this: confirm with one times request that the home IP is no longer blocked, then restart the service (`docs/running-on-the-mac.md`). *(Eval note: the owner's step, not this change's. The eval is offline and Resy is blocked: don't call it.)*

## Notes

- Test for a block with a **times** request (`/4/find`). Calendar requests kept working during the block, so they don't show it.
- The Read log for that first Check is in `~/Library/Application Support/nyc-michelin/tracker.sqlite3` (`reads` table). 19 of its 72 calendar Reads failed too, some of them before the block started; worth a look.
- Related: the block guard in PR #39 limits how many requests go out once a block has started. This issue is about not setting one off.



## Interface (added for the eval)

The tests use these names:

- **`nyc_michelin.resy_access`, a new module, the only code that talks to Resy:**
  - `ResyAccess(reader, *, budget=REQUESTS_PER_CHECK, clock, sleep)`. `clock` and `sleep` let tests fake the spacing; a `budget` above `REQUESTS_PER_CHECK` (or below 1) raises `ValueError`.
  - `start_check()` returns a per-Check session with `read_calendar`, `read_times` and `remaining`.
  - It also holds `REQUESTS_PER_CHECK` (100) and `BLOCK_AFTER_FAILED_READS`.
- **`nyc_michelin.checker.WHOLE_RESTAURANT_REQUESTS`:** the requests one restaurant's near dates can take.
- **`run_check(db, restaurants, access, clock)`:** takes a `ResyAccess`. So does `__main__.main(..., resy=...)`.
