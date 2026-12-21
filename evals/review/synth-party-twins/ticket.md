# Don't list the same table twice in an Alert

## What I want

When a table opens, Resy usually shows it for a party of 2 and a party of 3 at the same time, so the Alert lists it twice. A table for 3 seats 2; I only need it once.

## What should happen

- At one restaurant, when a New Slot alerts for party 2 and its twin for party 3 (same restaurant, date and time) is new in the same Check, the Alert lists it once, as party of 2.
- The party-of-3 slot doesn't alert. Like every slot that doesn't alert, its Appearance records that and why (SPEC §7.9 rule 2), with the reason "same as party of 2". It is still an Open Slot on the Board.
- A party-of-3 slot alerts as before when its party-of-2 twin doesn't alert in the same Check (not open, already open, or suppressed).
- **Only twins at the same restaurant.** Two restaurants both opening 7 pm on the same night are two Alerts' worth of news.
- SPEC §7.2 gets the rule.
