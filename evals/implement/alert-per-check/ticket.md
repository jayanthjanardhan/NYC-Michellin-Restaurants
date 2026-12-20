# Ticket #28: New Slots become one Alert per Check

## Parent

#25

## What to build

After the Baseline, a later Check that finds New Slots records one Alert grouping every New Slot it found, and the page shows it as an Alert card listing each slot with a Book link. Each new Appearance gets its alert decision once, when it starts (alerted, or not alerted with a reason). In this ticket every New Slot alerts; the suppression rules come in the next ticket.

## Acceptance criteria

- [ ] A restaurant added to the list later is a silent Baseline, while a New Slot elsewhere in the same Check still alerts (#25 test 2)
- [ ] A New Slot gives one Alert with a Book link (#25 test 3)
- [ ] 3 New Slots at 2 restaurants in one Check make one Alert holding all 3 (#25 test 4)
- [ ] A new party-of-3 slot at the same time as an existing party-of-2 slot alerts only for the party of 3 (#25 test 5)
- [ ] A Check with no New Slots creates no Alert (#25 test 6)
- [ ] A slot alerts on the first Check that sees it (#25 test 7)
- [ ] A New Slot found at 3 am still alerts (#25 test 8)
- [ ] The alert decision and its reason are stored on the Appearance

