# Mark all seen can hide an Alert the owner never saw

## What's wrong

"Mark all seen" stores a last-visit time, and only Alerts after it show as cards (#32).

A Check commits its Alert at its end, but the Alert's time is when its New Slot was read, which can be minutes earlier. If the page is built while that Check is still running, the Alert isn't on the page yet. The owner clicks Mark all seen, the Alert lands with a time before the stored last visit, and it never appears as unseen.

## What should happen

- Mark all seen marks as seen exactly the Alerts the page showed, and nothing newer.
- An Alert committed after the page was built still shows as unseen on the next visit, whatever its time.
- When the page shows no Alerts, Mark all seen behaves as before.

# An old Alert links to Resy for a restaurant that's no longer on Resy

## What's wrong

When a restaurant on the list moves off Resy (it becomes an Offline Restaurant), its old Alerts still show a **Book** link built from its old Resy venue. The link opens a Resy page that can't book it.

## What should happen

- An Alert slot shows a Book link only if its restaurant is still on the list and still checked on Resy.
- Otherwise it shows the slot without a Book link, as it already does for a restaurant removed from the list.
