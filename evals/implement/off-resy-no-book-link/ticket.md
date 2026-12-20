# An old Alert links to Resy for a restaurant that's no longer on Resy

## What's wrong

When a restaurant on the list moves off Resy (it becomes an Offline Restaurant), its old Alerts still show a **Book** link built from its old Resy venue. The link opens a Resy page that can't book it.

## What should happen

- An Alert slot shows a Book link only if its restaurant is still on the list and still checked on Resy.
- Otherwise it shows the slot without a Book link, as it already does for a restaurant removed from the list.
