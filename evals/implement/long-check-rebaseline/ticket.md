# A long Check makes the next one re-baseline restaurants that were read minutes ago

## What's wrong

With the live schedule (#34), a Check spaces its Resy requests 1–2 seconds apart, so a Check over the full restaurant list takes many minutes. A first Check with many available later dates can take over an hour.

When that happens, the next Check treats restaurants as if they had been unread for more than an hour, and gives them a silent Baseline, even though each one was read successfully well within the hour. New Slots at those restaurants are swallowed without an Alert.

The Read log is also misleading: every Read of a Check shows the same time, however long the Check ran.

## What should happen

- A restaurant gets a silent Baseline after an outage only when more than an hour has really passed since its last successful calendar Read (SPEC §7.2).
- A Check that ran long must not, by itself, make the next Check re-baseline restaurants that were read within the hour.
- Each Read in the Read log shows when that Read happened. The failure banner still counts failed Checks, not failed Reads.

## Interface

The tests drive a Check as `run_check(db, restaurants, reader, clock)`. `clock` is a zero-argument callable that returns the current time (a timezone-aware datetime), and the time it returns can move on while the Check runs. The scheduler passes its own clock.
