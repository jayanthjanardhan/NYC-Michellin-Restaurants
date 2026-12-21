# Ticket #34: Live checking schedule

## Parent

#25

## What to build

The tracker checks Resy for real, on its own. A scheduler inside the app process runs a Check every 5 minutes using the real Resy reader. Each Check reads the 90-day calendar for both party sizes plus times for every available date inside the Alert Window; times for available dates beyond it are read every 60 minutes. Requests are spaced 1–2 seconds apart (roughly 60–100 per Check). Hourly beyond-window time reads never cause a Baseline by themselves: an outage is measured against each Read's normal schedule.

## Acceptance criteria

- [ ] One Check reads the calendar for both party sizes plus times for every available date in the Alert Window; times for later dates are read only hourly, asserted on the fake Resy's request log (#25 test 41)
- [ ] Hourly beyond-window time reads never cause a Baseline by themselves (#25 test 26)
- [ ] Requests to Resy are spaced 1–2 seconds apart
- [ ] Running the app locally starts the 5-minute scheduler with the real Resy reader and the page shows live data

