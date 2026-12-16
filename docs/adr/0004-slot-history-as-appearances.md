# Store slot history as Appearances, with the Alert decision made once

Open Slot history is stored as Appearances: one row each time a slot opens, with first seen, last seen and gone at. A slot that closes and opens again gets a new row. Whether an Appearance alerts is decided once, when it starts, and stored on it together with the reason it didn't alert (Baseline, outside the Alert Window, outside Preferred Seating, too soon, back within 1 hour). It is never worked out again later. That gives one place to answer "is it open now", "how long was it gone" (for the 1-hour reappearance rule) and "why didn't this alert". A separate Read log records each Read's success or failure, and that drives the failure banner and the re-baseline in ADR 0003. Decided in [#24](https://github.com/jayanthjanardhan/NYC-Michellin-Restaurants/issues/24) (SPEC.md §7.9).

## Considered Options

- **Snapshots of each Read's raw response, diffed later.** Rejected: storage grows with every Check, a New Slot would have to be worked out again from pairs of snapshots, and the Alert decision would depend on code that may since have changed. No raw platform responses are stored.

## Consequences

- No backups in v1. If the database is lost, the tracker starts again from a fresh Baseline. That is safe, because a Baseline never alerts.
