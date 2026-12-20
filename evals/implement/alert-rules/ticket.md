# Ticket #29: Alert rules: Alert Window, Preferred Seating, too soon, decided once, midnight rollover, release drops

## Parent

#25

## What to build

The SPEC §7.2 rules that keep Alerts to slots worth acting on. A New Slot alerts only if it is inside the Alert Window (today plus 13 days, New York time), during Preferred Seating (5–8 pm daily, 12–3 pm Saturday and Sunday, both ends included, Friday a weekday) and starts at least 60 minutes after the Check. The decision is made once, when the Appearance starts, and stored with its reason. Slots already seen before their date rolls into the Alert Window at midnight are not New Slots; release drops inside the Alert Window do alert. Every suppressed slot still shows on the Board.

## Acceptance criteria

- [ ] Today (more than 1 h ahead) and today + 13 alert; today + 14 doesn't alert but is on the Board (#25 test 9)
- [ ] A Check at 11:30 pm New York time (already the next day in UTC) uses the New York date (#25 test 10)
- [ ] On a weekday, 5:00 pm and 8:00 pm alert; 4:45 pm and 8:15 pm don't (#25 test 11)
- [ ] On Saturday and Sunday, 12:00 and 3:00 pm alert; 11:45 am and 3:15 pm don't (#25 test 12)
- [ ] Friday at 1 pm doesn't alert (#25 test 13)
- [ ] Every suppressed slot from the above still shows on the Board (#25 test 14)
- [ ] A slot 59 min away doesn't alert; one exactly 60 min away does (#25 test 15)
- [ ] A slot already past doesn't alert and still shows on the Board (#25 test 16)
- [ ] A slot suppressed as too soon never alerts on later Checks (#25 test 17)
- [ ] At midnight, the date that rolls into the Alert Window doesn't alert for its existing slots (#25 test 18)
- [ ] A slot that first appears on that date after midnight does alert (#25 test 19)
- [ ] A release drop inside the Alert Window alerts for its Preferred Seating slots (#25 test 20)
- [ ] Each suppressed Appearance stores its reason: outside Alert Window, outside Preferred Seating, or starts within 1 hour

