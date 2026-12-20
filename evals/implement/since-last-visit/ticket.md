# Ticket #32: Since your last visit: unseen Alert cards

## Parent

#25

## What to build

The "Since your last visit" section of the Board layout (SPEC §7.4). The browser remembers its last visit and passes it in; only Alerts after it appear as cards, side by side. Each slot in a card shows **Book** while still open and **gone** once it has closed. **Mark all seen** clears the cards; **Show all Alerts, 15 days** opens the same cards for every Alert in the last 15 days. The tab title shows the unseen count, e.g. "(3) NYC Michelin", and Board cells holding a slot from an unseen Alert get a blue outline.

## Acceptance criteria

- [ ] Given the last-visit time, only Alerts after it are cards, and the unseen count matches (#25 test 29)
- [ ] A card's slot shows Book while open and gone once it closes (#25 test 30)
- [ ] Show all Alerts lists the last 15 days; a 16-day-old Alert is excluded (#25 test 31)
- [ ] Cells with a slot from an unseen Alert are marked (#25 test 35)
- [ ] Mark all seen clears the cards and the tab-title count
- [ ] The tab title shows the unseen count

