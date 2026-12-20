# The block guard reacts too late inside a restaurant, and too eagerly across two

## What's wrong

Two problems with how a Check stops when Resy keeps refusing (ADR 0006):

- If a block starts partway through a restaurant's Reads, the Check still sends a times request for each of that restaurant's remaining dates before the guard stops it. A block that starts inside a restaurant costs many more requests than one that starts between restaurants.
- One broken restaurant, plus a single failed request at the next restaurant, still stops the whole Check.

## What should happen

- A Check stops reading a restaurant once 3 of its Reads fail in a row, and moves on to the next.
- A Check still stops altogether after 6 failed Reads in a row across restaurants.
- A block that starts inside a restaurant stops after the same few requests as one that starts between restaurants.
- One broken restaurant plus one failed request elsewhere does not stop the Check.
- SPEC §5 and ADR 0006 describe the behaviour.
