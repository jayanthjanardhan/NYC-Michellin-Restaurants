# A failed times Read during a Baseline lets that date's old slots alert later

From #44, part 2.

## What's wrong

A restaurant's first good Read, or its first after an outage, is a silent Baseline: everything it shows is recorded without alerting. But a Baseline can be left unfinished. If the times Read of one near date fails (a stray 500, or the block guard), the calendar Read still succeeds. So the next Check is a normal one, that date's slots are seen for the first time, and they alert as New Slots (rule 7), though they were open all along.

ADR 0007 records this as a known gap. A real fix needs the database to remember which dates' Baselines are unfinished. That's a change to the database on the Mac, and the owner has accepted it.

## What should happen

- In a Baseline, each near date that the calendar shows available but whose times Read failed is recorded as **Baseline pending**, per restaurant, date and party size. The record lives in the database, so it survives restarts.
- The next successful Read that shows that date and party size finishes its Baseline silently:
  - if it reads the times, those slots are recorded with reason `baseline` and don't alert;
  - if the calendar shows the date unavailable, there is nothing to baseline, and the pending mark just goes.

  Either way the date then compares normally, and later New Slots there alert.
- While its times Reads keep failing, the date stays pending.
- The rest of the restaurant compares normally throughout.
- A failed times Read outside a Baseline still changes nothing.
- Pending dates that have passed are cleaned up.
- SPEC rule 4 and ADR 0007 describe it.
