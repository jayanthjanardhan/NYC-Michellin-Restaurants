# Refactor: name a restaurant's calendar Read, and stop returning a success flag

## What's wrong

Review of #43 found two smells in `checker.py`:

- A party size's calendar Read is kept as an `(available, times_read)` tuple and read back positionally, as `calendars[party_size][1]` and by tuple unpacking.
- `_read_times` returns a bool saying whether the Read succeeded, which only one caller checks, to mark later dates as still due. That goes against codingstandards.md: "Fail by raising, not by returning an error value".

The least-recently-read sort also uses `or 0` as its "never read" time.

## What should happen

- A `_Calendar` dataclass with `available` and `times_read` (empty by default) replaces the tuple.
- `_read_times` returns `None` and records what it needs itself, including marking later dates still due.
- The sort uses an explicit "never read" time.
- Behaviour is unchanged: the whole suite passes as it is.
