# Two restaurants with the same Resy venue id load without complaint

## What's wrong

`restaurants.yaml` is edited by hand. When a venue id is copy-pasted onto a second Resy restaurant, the list loads without complaint. The tracker then reads the first restaurant's availability twice, under two names. The second restaurant's row on the Board shows someone else's tables, and its Book links go to the wrong place.

The loader already stops start-up with a clear message for a duplicate `short_name`. A duplicate venue id gets no such check.

## What should happen

- Start-up stops when two restaurants on the list have the same `resy_venue_id`. The message names the file, the later entry (as `restaurant #N (short_name)`), the venue id, and the earlier entry that already uses it.
- Restaurants with different venue ids, and Offline Restaurants (which have none), load as before.
