# Show each restaurant's next good table on the Board

## What I want

The Board shows 14 days at a time, so to find a restaurant's next good table I page through up to 7 pages. I want a column that just tells me.

## What should happen

- A **Next** column on the Board, after the address: each restaurant's soonest **Preferred Seating** Open Slot anywhere in the Tracking Window, whatever 14 days the Board is showing. It shows the date, time and party size, as a Book link to Resy on that date and party size. A restaurant with none shows a dash.
- Preferred Seating as everywhere else (SPEC §7.2 rule 9): dinner every day, lunch on Saturday and Sunday too.
- It follows the party-size filter: with "party 3" on, it's the soonest Preferred slot for 3.
- The Offline Restaurants' grey rows still span the whole row.
- SPEC §7.4 describes the column.
