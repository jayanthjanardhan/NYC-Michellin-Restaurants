# A failed read of later dates waits a whole hour to be tried again

## What's wrong

Times for available dates beyond the Alert Window are read about once an hour (#34). If one of those reads fails, or the restaurant's calendar Read fails in the Check where they were due, nothing is retried until the next hour comes round.

For up to an hour, the Board then shows those dates as they were before the failure. Slots that opened in the meantime go unseen.

## What should happen

- If any later-dates Read for a restaurant fails, or its calendar Read fails, in the Check where its later dates were due, its later dates are read again on the next Check.
- Once a Check reads them all successfully, they go back to their hourly schedule.
