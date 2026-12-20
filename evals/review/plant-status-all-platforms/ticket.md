# The status line names platforms that aren't on the list, and misses ones that are

## What's wrong

The header's status line lists the booking platforms that aren't checked (#31), but the list is fixed: it always says Tock, OpenTable and SevenRooms.

The restaurant list decides which platforms matter. With only Resy restaurants on it, the line still names three platforms that nothing on the list uses; and it can't name a platform the list does use if that one isn't among the three.

## What should happen

- The status line names each booking platform used by an Offline Restaurant on the list, once each, by its display name.
- It names no platform that no restaurant on the list uses. With only Resy restaurants, it names none.
- Platform display names are defined in one place.
