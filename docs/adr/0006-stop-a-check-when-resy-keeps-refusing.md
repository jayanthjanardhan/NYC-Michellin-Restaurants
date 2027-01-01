# Stop a Check from calling Resy once Resy keeps refusing

A Check skips the rest of a restaurant's Reads after 3 of them fail in a row, and makes no more requests at all after 6 failed Reads in a row. Each request made into a block makes the block worse, and the tracker runs from the owner's home IP (ADR 0005), which the owner also uses to book. Losing the rest of one Check costs much less than getting that address blocked: its restaurants are read again 5 minutes later, and a block that lasts over an hour ends in a silent Baseline. The per-restaurant cap has two jobs. When a block starts partway through a restaurant with many available dates, it stops the Check from sending a times request for every one of them into the block. And because one restaurant can then give at most 3 of the 6 failures, a single broken restaurant (even with a stray timeout after it) can never stop the restaurants after it from being read.

A good calendar Read takes back only failed calendar Reads, not failed times Reads; a good times Read restarts both counts. On 2026-12-28 Resy refused every times request from the home IP but kept answering calendars. Each good calendar restarted the count, so Checks kept sending about 70 requests each into the block.

## Considered Options

- **Stop after 6 failures in a row from any restaurant.** This was the first version, dropped in review of #38: one restaurant with many available dates could trip it on every Check, and every restaurant after it then went unread.
- **Stop after 6 failures in a row that span 2+ restaurants.** This was the second version, dropped in review of #39. A block that started inside a restaurant still sent all its remaining requests (about 20), and one broken restaurant plus one timeout at the next restaurant still stopped the Check.
- **Keep going and rely on spacing.** Rejected: spacing of 1.5 s did not prevent the Droplet block.

## Consequences

- A restaurant whose first 3 dates fail every Check (and only those) never has its other dates read. That is an unlikely pattern, and its Reads show in the Read log.
- Since the request budget (ADR 0007) a Check reads restaurants least recently read first, counting failed Reads as reads. A broken restaurant goes to the back after each try, so broken restaurants can't gather at the front and stop every Check. The restaurants a stopped Check never reached are not logged as failed: like those the budget left out, they wait for the next Check, which reads them first.
