# Ticket #27: Resy reader against saved real Resy responses

## Parent

#25

## What to build

The real Resy reader, behind the seam the walking skeleton defined. It turns Resy's private web API responses (public client key, no login) into Open Slots for party sizes 2 and 3, or into a failed Read. Tested against saved real Resy responses (#25 "Seam 2"), so a failure here means Resy changed, not the rules. It also builds the booking link for a restaurant, date and party size.

## Acceptance criteria

- [ ] A calendar response becomes the available dates per party size (#25 test 45)
- [ ] A times response becomes Open Slots with correct New York times (#25 test 46)
- [ ] A calendar with no availability is a successful Read with zero slots (#25 test 47)
- [ ] An error, a 403/429, a timeout or an unexpected shape is a failed Read, never empty availability (#25 test 48)
- [ ] The booking link is `resy.com/link?venue_id=…&date=…&seats=…` (#25 test 49)
- [ ] Saved real responses are checked in as test fixtures; no raw responses are stored at runtime


## Interface (added for the eval)

The tests use these names:

- `nyc_michelin.resy.HttpResyReader()`: the real reader, implementing the `ResyReader` seam (`read_calendar`, `read_times`). It makes its HTTP requests with `requests`; the tests intercept them with the `responses` library. Add both as dependencies (`responses` for tests only).
- `nyc_michelin.resy.booking_link(venue_id, day, party_size) -> str`.
- Saved responses live in `tests/fixtures/resy/`.
