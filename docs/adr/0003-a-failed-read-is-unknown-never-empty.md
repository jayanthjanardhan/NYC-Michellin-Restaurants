# A failed Read is unknown, never empty; a long gap ends in a silent Baseline

A Read that fails tells us nothing. It never overwrites the last good state, and it never counts as a slot being gone. If we treated a failure as "no slots", every Open Slot would end, and when the restaurant was read again they would all come back as New Slots and set off a burst of false Alerts. In the other direction, if a restaurant has gone more than 1 hour without a successful Read (failures, a Check that did not run, a MacBook that was asleep), its next good Read is a silent Baseline instead of being compared. We would rather lose openings that appeared during the gap than alert on stale differences we can't date. Decided in [#16](https://github.com/jayanthjanardhan/NYC-Michellin-Restaurants/issues/16) (SPEC.md §7.2 rules 3 and 4).

## Consequences

- During an outage the Board keeps showing the last known slots as open, and they may already be gone. The red banner and the status line are how the owner learns the data is stale.
- Do not "fix" a failure so that it clears a restaurant's slots.
