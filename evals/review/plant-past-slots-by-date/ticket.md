# Slots whose time has passed stay open forever

## What's wrong

Once a slot's date and time have passed, nothing ever ends its Appearance. Past dates leave the Tracking Window and are never read again, and a failed Read changes nothing.

So on the "Since your last visit" cards, a slot from last week still shows **Book**, as if it were still open.

## What should happen

- After a slot's start time has passed, the next Check ends its Appearance, even if that Check's Reads of the restaurant failed. A Read that still shows the slot, at its current time, leaves it open.
- On an Alert card, such a slot shows **gone**.
- Its history is kept and deleted on the usual schedule, a year after it was last seen.
