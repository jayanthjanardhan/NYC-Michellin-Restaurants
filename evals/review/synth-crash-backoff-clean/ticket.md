# A Check that keeps crashing floods the log every 5 minutes

## What's wrong

When a Check raises (it happened with a corrupt database file), the scheduler logs the traceback and starts the next Check 5 minutes later, as it should. But if every Check crashes for the same reason, that's a full traceback every 5 minutes, all night: about 300 lines an hour in the app's log, and the real cause is lost in the noise.

## What should happen

- After **3 Checks in a row** have raised, the next Check starts **30 minutes** after the last one started, instead of 5. It stays at 30 minutes while Checks keep raising.
- A Check that succeeds brings back the 5-minute schedule.
- A success between failures restarts the count.
- When the scheduler starts waiting 30 minutes, it logs one warning saying so. Not one per Check.
- Checks still never overlap, and a Check that overruns still delays the next, as now.
