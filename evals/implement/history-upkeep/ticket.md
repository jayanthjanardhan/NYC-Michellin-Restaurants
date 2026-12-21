# Ticket #35: History upkeep: retention, removed restaurants, restart

## Parent

#25

## What to build

Keeping history tidy and the restaurant list in step. Appearances and Alerts older than 1 year, and Read log entries older than 15 days, are deleted. A restaurant removed from the list leaves the Board at once, its open Appearances are ended, and its history is kept. A restart within the hour carries on from the existing database, with no duplicate Alerts.

## Acceptance criteria

- [ ] Appearances and Alerts older than 1 year, and Read log entries older than 15 days, are deleted (#25 test 42)
- [ ] A removed restaurant leaves the Board at once, its open slots are ended, and its history is kept (#25 test 43)
- [ ] A restart within the hour carries on from the existing database, with no duplicate Alerts (#25 test 44)

