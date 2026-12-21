# Check more often when tables are released at 9 am

## What I want

Many of the restaurants release their tables at 9:00 am, and the best slots go within minutes. A Check every 5 minutes is too slow then: I want one every minute from 9:00 to 9:15 New York time.

## What should happen

- **Release burst:** from 9:00 up to (not including) 9:15 New York time, a Check starts every minute. Outside it, every 5 minutes as now.
- The first burst Check starts at 9:00 itself, not at the next 5-minute tick after it.
- **Resy must not see more requests than now** (#40, ADR 0007). The burst replaces 3 normal Checks (9:00, 9:05, 9:10), so its 15 Checks together send no more than those 3 would: 300 requests.
- A burst Check reads like any other Check: whole restaurants, least recently read first, and its Alerts follow the same rules.
- SPEC §7.3 describes the burst.
