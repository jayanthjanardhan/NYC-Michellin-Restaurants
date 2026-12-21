# Rename a restaurant without losing its history

## What I want

Restaurants change names, and two short names on the list have typos. Today a new `short_name` is a new restaurant: its history is cut off, and the old name's open slots are ended. I want to rename one and keep everything.

## What should happen

- A restaurant can list the short names it had before, under `formerly` in `restaurants.yaml`.
- At start-up, before the first Check, everything stored under a former short name moves to the new one: its Reads, its open and past slots (Appearances), its Alerts' slots and its later-dates schedule. After that, it is the same restaurant: **its open slots stay open and don't alert again, and it gets no Baseline.** A New Slot that opens later alerts as usual.
- Running the rename again (every start-up) changes nothing.
- The list is checked when it loads: `formerly` is a list of valid short names; a former name can't be in two lists, can't be the restaurant's own short name, and **can't be the short name of another restaurant on the list** (that would merge two restaurants' histories).
- The list's field notes and SPEC §7.9 rule 7 describe it.
