# A few broken restaurants at the front of the list stop every Check

## What's wrong

A Check reads restaurants least recently read first, so a restaurant the request budget left out is first next time.

A restaurant that has never had a good Read sorts to the very front, every time. Three such broken restaurants together give 6 failed Reads in a row at the start of every Check, which trips the block guard. The Check stops before reaching anything else, and the rest of the list is never read again.

## What should happen

- However many restaurants are broken, they can't keep Checks from reaching the rest of the list: the restaurants that work are still read, by the next Check at the latest.
- A restaurant left out of a Check, by the budget or by a block, is still first in the next.
- ADR 0006 records the ordering.
