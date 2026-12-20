# Same-day Alerts come too late to act on

## What's wrong

A New Slot alerts if it starts at least 1 hour after it was read. For a table later today, that's not enough: by the time I see the Alert, get ready and cross town, a 7 pm table found at 5:40 pm is useless. These Alerts are noise.

## What should happen

- A New Slot on **today's date** (New York) alerts only if it starts at least **3 hours** after it was read. Exactly 3 hours alerts.
- Other days keep the 1-hour rule.
- The reasons stored on the decision:
  - under 1 hour, on any day: `starts-within-1-hour`, as now;
  - today, from 1 hour up to 3 hours: a new reason, `today-within-3-hours`.
- Suppressed slots still show on the Board, as with every other alert rule.
- SPEC rule 10, the reasons list and GLOSSARY ("Alert") describe the new rule.
