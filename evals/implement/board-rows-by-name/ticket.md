# Board rows within a star count are in no useful order

## What's wrong

The Board lists restaurants with the most stars first, but within each star count they appear in whatever order `restaurants.yaml` lists them. With 51 one-star restaurants, finding one means scanning the whole block. The grey Offline rows at the bottom have the same problem.

## What should happen

- Within each star count, rows are in alphabetical order by display name. Three stars still come first, then two, then one.
- The order ignores case and accents, as a reader would: "arthur" sorts with the A's, "bōm" with the B's, and "Jōji" just after "Jeju Noodle Bar".
- The Offline rows follow the same rule, still below the checked rows.
