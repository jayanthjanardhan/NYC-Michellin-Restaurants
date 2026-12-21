# Refactor: type Resy access reads properly

Review of #43 found that `resy_access.py` passes each read around as `Callable[..., T]` with `*args`, which switches the type checker off for every call. The venue id is even passed twice. `CheckSession` also reaches into `ResyAccess`'s private `_reader` and `_send`.

## What should happen

- Pass each read as a zero-argument callable, so every call to the reader is type-checked.
- `CheckSession` gets what it needs (the reader, and the spacing function) instead of reaching into `ResyAccess`'s privates.
- No behaviour changes: spacing, budget and block guard work as before.
