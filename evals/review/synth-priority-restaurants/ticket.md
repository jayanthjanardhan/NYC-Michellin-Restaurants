# Read a few restaurants in every Check

## What I want

A few restaurants matter more to me than the rest (Atomix, Masa, Le Bernardin). With 36 restaurants in the rotation, a New Slot there can take 15 to 60 minutes to show up, and the good ones are gone by then. I want those few read in every Check.

## What should happen

- A restaurant marked `priority: true` in `restaurants.yaml` is read first in every Check, before the least recently read.
- **The rest of the list still gets read.** Together, priority restaurants use at most half of a Check's request budget (50 of 100 requests), counting each one's worst case, as the budget already does. A priority restaurant that doesn't fit in that half waits its turn like any other.
- **A failing priority restaurant doesn't hold the others up.** Today a restaurant whose Reads keep failing goes to the back of the line after each try, so it can't open every Check with failures (ADR 0006). That stays true for priority restaurants.
- Only a Resy restaurant can be a priority (the others aren't read); `priority` is a yes/no value, checked when the list loads, like every other field.
- SPEC §7.3 and the list's field notes describe it.
