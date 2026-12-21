# Show how many tables are open each day, across all restaurants

## What I want

When I'm deciding which evening to go out, the first question is which days have anything at all. Today I have to scan 36 rows to find out.

Add a last row to the Board, **All restaurants**, that totals each day's Open Slots across the checked restaurants.

## Details

- One total per day column, the sum of the counts in that column.
- It follows the party-size filter and the page you're on, like the cells.
- Offline Restaurants aren't counted (they have no counts). The row sits below them, as the Board's footer.
- A day with no Open Slots shows an empty cell, as the restaurant rows do.
- The Page view carries the totals as `day_totals`: one number per day in `days`. The page renders each one as a cell with `data-day="<YYYY-MM-DD>" data-total="<n>"`, like the count cells' `data-day` and `data-count`.
- SPEC §7.4 describes the row.
