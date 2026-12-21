# The Board counts bar seats as tables

## What's wrong

Some Resy restaurants sell seats at the bar alongside tables. Resy returns them in the same list of slots, with a seating type (`config.type` in the times response: "Bar", "Bar Counter", "Lounge", …). The tracker treats every one as an Open Slot.

So a restaurant whose dining room is fully booked still shows counts and raises Alerts, for bar seats I'd never book for a dinner of 2 or 3.

## What should happen

- A slot whose seating type contains the word **bar** or **lounge** (any case: "Bar", "bar", "Bar Counter", "Chef's Bar", "Cocktail Lounge") is not an Open Slot.
- Only the whole word counts: a "Barrel Room" is a table.
- A time open both at a table and at the bar is one Open Slot, as before. A time open only at the bar isn't one.
- A day open only at the bar reads as having no Open Slots: a successful Read showing nothing, not a failed one.
- GLOSSARY ("Open Slot") says bar and lounge seats aren't Open Slots.
