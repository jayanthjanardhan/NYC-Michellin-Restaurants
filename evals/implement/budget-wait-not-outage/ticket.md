# Restaurants waiting their turn for the request budget lose their Alerts

## What's wrong

With the 100-request budget per Check (#40), a Check reads only as many whole restaurants as fit, least recently read first. When most near dates are open, only a few restaurants fit in each Check, and a full rotation through the list takes more than an hour.

SPEC §7.2 rule 4 then treats each restaurant as having had an outage, since it went unread for over an hour, and gives it a silent Baseline on every Read. In a review run, 13 of 37 Alerts were silently lost this way.

## What should happen (the owner's decision on #40)

- Waiting for the budget is not an outage. A restaurant that waited its turn compares normally, so at worst its Alert is about an hour late, never lost.
- The silent re-baseline applies only when:
  - the tracker wasn't running for more than an hour (from one Check's last Read to the next Check's start); or
  - the restaurant's own calendar Reads kept failing for more than an hour.
- This holds at the worst case: with 36 or 37 fully booked restaurants, New Slots still alert.
- SPEC, GLOSSARY and ADR 0007 state the worst-case latency (about an hour).
