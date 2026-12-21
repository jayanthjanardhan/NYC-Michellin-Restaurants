# One failed Read after a long wait for the budget silences a restaurant's Alerts

From #44, part 1. The owner has decided how to fix it (below).

## What's wrong

A restaurant gets a silent Baseline on its next good Read when its own Reads "kept failing for more than 1 hour" (SPEC §7.2 rule 4). Today that is measured from the restaurant's last good calendar Read: any failure since then, with that Read over an hour ago, counts.

When every near date is open, only about 3 restaurants fit in a Check, and a full rotation takes over an hour. A failed Read sends a restaurant to the back of the order. So one stray 500 means its next turn comes more than an hour after its last good Read, and its next good Read becomes a silent Baseline. Its New Slots don't alert. The same happens to the few restaurants a block hits before the Check stops.

## Decision

A failing spell is measured by the failures themselves: from the restaurant's **first** failed calendar Read since its last good one to its **last** failed calendar Read.

- More than an hour is an outage. Exactly an hour is not.
- A single failure is a spell of zero, however long the restaurant then waits for its turn.
- Repeated failures more than an hour apart are still an outage, even when the restaurant is tried only once an hour.

The tracker-stopped rule doesn't change.

## What should happen

- The tests that pin the old measurement (in `test_read_log.py`) change on purpose to the new one: e.g. failures from 10:05 to 11:06 are an outage, failures from 10:05 to 11:05 are not.
- SPEC rule 4 and ADR 0007 state how a failing spell is measured.
