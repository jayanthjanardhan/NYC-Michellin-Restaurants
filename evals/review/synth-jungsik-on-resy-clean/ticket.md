# Jungsik has moved from Tock to Resy

Jungsik (3 stars) stopped taking bookings on Tock this week. Its tables are now on Resy, at venue id **99417**; I checked it on the venue API.

## What should happen

- The tracker checks Jungsik on Resy like the other Resy restaurants. It moves from the grey Offline rows to the Board, with counts and Book links.
- Its Tock link goes: Tock no longer takes its bookings. Keep its phone number.
- Nothing else about it changes. Its history stays with it: it's the same restaurant.
- The tests that pin the shipped list describe the new state: 37 restaurants checked on Resy.
