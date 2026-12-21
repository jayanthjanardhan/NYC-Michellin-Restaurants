# Ticket #30: Closing slots, failed Reads and reappearing slots

## Parent

#25

## What to build

Appearances end, and failures never look like closures. "Last seen" advances on each successful Read that still shows a slot; "gone at" is set by the first successful Read that no longer does, and the slot leaves the Board. A failed Read, of a whole restaurant or of one date's times, changes nothing: the slots stay open and nothing alerts. A slot that comes back after being gone less than 60 minutes starts a new Appearance that doesn't alert (reason "back within 1 hour"); gone 60 minutes or more, it alerts again.

## Acceptance criteria

- [ ] A slot that closes disappears from the Board (#25 test 37)
- [ ] When a whole restaurant fails, its slots stay open on the Board and nothing alerts (#25 test 21)
- [ ] When one date's times fail, only that date is unchanged (#25 test 22)
- [ ] A slot gone 40 min and back doesn't alert, and its reason is "back within 1 hour" (#25 test 27)
- [ ] A slot gone exactly 60 min, or longer, and back alerts (#25 test 28)

