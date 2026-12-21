# Give the outage rules their own module

## What I want

The rules for when a restaurant's next good Read is a silent Baseline (SPEC §7.2 rule 4) are spread through the Checker core, between the reading and the recording code. They've been changed three times (#31, #40, #44) and each time it was hard to see the whole rule. Move them to their own module.

## What should happen

- A new module holds the outage rules: the first-Read Baseline, the restaurant whose own Reads kept failing for more than an hour, and the tracker stopped for more than an hour. The Checker asks it once per restaurant per Check.
- **No behaviour change.** Every outcome stays as it is: the same restaurants get a Baseline at the same moments. In particular, an hour or less exactly still compares normally, and waiting for the request budget is never an outage (ADR 0007).
- The existing tests pass unchanged.
