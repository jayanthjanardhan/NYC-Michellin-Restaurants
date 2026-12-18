# A request budget per Check, read whole restaurants least recently read first

A Check sends at most 100 requests to Resy (`REQUESTS_PER_CHECK`). It reads whole restaurants, its calendars and the times of its next 15 days, least recently read first, and starts one only while the worst case for it (32 requests) still fits. Whatever is left goes to the hourly reads of later dates. A restaurant the budget leaves out waits for the next Check, and nothing about it changes, as with a failed Read. The tracker's first real Check from the MacBook was a Baseline of all 36 Resy restaurants: 1,342 requests in 33 minutes, which got the home IP blocked ([#40](https://github.com/jayanthjanardhan/NYC-Michellin-Restaurants/issues/40)). Even a normal Check sent 300 to 350, one every 1.5 s with no break. Now a Check is a burst of at most 100 requests, about 2.5 minutes, then a pause until the next one.

The budget, the 1-2 s spacing and the block guard (ADR 0006) all live in one module, `resy_access.py`. The Checker can reach Resy only through it, so no caller can forget to wrap a reader.

## Why whole restaurants

A Baseline cut short would be worse than none. If a Check read a restaurant's calendar but not all its near dates' times, its next Check would no longer be a Baseline, and the dates it missed would alert as New Slots (SPEC §7.2 rule 7). Reading a restaurant whole or not at all keeps the budget from doing that without a new column to mark a Baseline as unfinished, so the database stays as it is. A failed Read can still leave a Baseline short, as before this ADR: if a near date's times Read fails (a stray error, the block guard), its slots are first seen on a later, normal Read and can alert. Later dates can be cut short: they're outside the Alert Window, so their slots never alert, and an unread later date keeps its slots as last read.

## Consequences

- **Alerts are slower.** With about 36 restaurants and a few available dates each, a Check reads 5 to 10 restaurants, so each is read every 15 to 25 minutes, not every 5. A New Slot can take up to about 25 minutes to alert, not 10. At worst, when every near date is open at every restaurant, only 3 fit in a Check and each is read about hourly. That was the trade the owner chose ([#40](https://github.com/jayanthjanardhan/NYC-Michellin-Restaurants/issues/40#issuecomment-7819662737)).
- **A Baseline is spread out.** After the MacBook sleeps for more than an hour, every restaurant is re-baselined over the next few Checks, never in one burst, and none of them alerts. A slot that opens after the MacBook wakes but before its restaurant's turn is part of that Baseline, so it doesn't alert either: up to about an hour of openings after waking go unalerted.
- **Waiting for the budget is not an outage.** A restaurant unread for more than an hour used to be re-baselined (SPEC §7.2 rule 4), which silently drops its Alerts. With every near date open, a full rotation takes over an hour (the review of #43 lost 13 of 37 Alerts that way). So rule 4 now counts only an hour of the tracker not running, or of the restaurant's own Reads failing; a restaurant that waited its turn compares normally and its Alert is late, not lost ([decided on #40](https://github.com/jayanthjanardhan/NYC-Michellin-Restaurants/issues/40#issuecomment-7819662737)). Each Check logs "Check read N of M restaurants with K Resy requests"; if N stays small and Alerts feel slow, raise the budget.
- **Later dates are read less often than hourly** when the budget is tight: they get only what the near dates leave.

## Considered Options

- **Cap the requests and cut a restaurant off partway.** Rejected: the dates left unread alert on the next Check (rule 7), unless a "Baseline pending" marker is stored, which changes the database on the Mac (a one-way door).
- **Space a Baseline's requests more widely.** Rejected: it spreads the same 1,300 requests over longer, and the block came from the volume.
- **Re-read only what has gone stale after sleep.** Rejected for now: the re-baseline after an hour (rule 4) is what stops a night's openings alerting in the morning, and the budget already keeps that Baseline small.
- **A time budget as well as a request budget.** Not needed: 100 requests at 1-2 s apart is at most about 3.5 minutes.
