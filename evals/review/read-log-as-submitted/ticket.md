# Ticket #31: Read log: failure banner, status line, re-baseline after an outage

## Parent

#25

## What to build

The Read log (one entry per Read: restaurant, time, success or failure, error text) and what it drives. A red banner tops the page once Resy fails for 3 Checks in a row, and one success clears it. The header's status line shows when Resy was last checked successfully and lists the platforms that aren't checked (Tock, OpenTable, SevenRooms). A restaurant whose Reads failed or didn't run for more than 60 minutes gets a silent Baseline on its next good Read; 60 minutes or less is compared normally.

## Acceptance criteria

- [ ] After 50 min of failures, the next good Read compares normally and a new slot alerts (#25 test 23)
- [ ] After 61 min of failures, the next good Read is a silent Baseline (#25 test 24)
- [ ] If the checker didn't run for more than 1 h, the next Read is a silent Baseline (#25 test 25)
- [ ] 2 failed Checks show no banner, the 3rd shows the banner, and one success clears it (#25 test 39)
- [ ] The status line shows when Resy was last checked successfully and lists the unchecked platforms (#25 test 40)

