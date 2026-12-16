# Stop a Check from calling Resy once Resy keeps refusing

A Check makes no more requests once Resy has refused 6 Reads in a row and that run of failures covers at least 2 restaurants. Each request made into a block makes the block worse, and the tracker runs from the owner's home IP (ADR 0005), which the owner also uses to book. Losing the rest of one Check (its restaurants are read again 5 minutes later, and a block that lasts over an hour ends in a silent Baseline) costs much less than getting that address blocked. The 2-restaurant condition is there because a single broken restaurant (for example, one whose times Reads all fail for that venue only) can fail many Reads in a row. That is that restaurant's problem, not a block, and it must not stop the restaurants after it from being read.

## Considered Options

- **Stop after N failures in a row from any restaurant.** This was the first version, dropped in review of #38: one restaurant with many available dates could trip it on every Check, and every restaurant after it then went unread.
- **Keep going and rely on spacing.** Rejected: spacing of 1.5 s did not prevent the Droplet block.
