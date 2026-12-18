# NYC Michelin Availability

A personal tool that watches reservation availability at New York City's Michelin-starred restaurants and shows its one user, on a web page, when a slot worth acting on opens up.

## Language

### Restaurants

**Tracked Restaurant**:
A New York City restaurant that holds one, two or three Michelin stars in the current Michelin Guide, taken from a hand-maintained list.
_Avoid_: Top 100, venue, listing

**Offline Restaurant**:
A **Tracked Restaurant** whose availability can't be read online, such as one that books only by phone; it is shown with how to book it, but has no **Open Slots**.
_Avoid_: Untracked restaurant, phone-only

### Checking

**Check**:
One scheduled pass, every 5 minutes, over as many **Tracked Restaurants** (not **Offline Restaurants**) as its budget of Resy requests allows, least recently read first; it produces at most one **Alert**.
_Avoid_: Run, poll, sweep, scan

**Read**:
One attempt, within a **Check**, to fetch one **Tracked Restaurant**'s availability (its calendar, or one date's seating times); it succeeds or fails on its own.
_Avoid_: Request, fetch, call

### Availability

**Open Slot**:
One bookable reservation at a **Tracked Restaurant**: a specific date, seating time and party size of 2 or 3.
_Avoid_: Availability, opening, table

**Appearance**:
One unbroken stretch during which an **Open Slot** is open, from the first successful **Read** that shows it to the first successful **Read** that no longer does; a slot that closes and reopens has a new Appearance.
_Avoid_: Sighting, occurrence, instance

**Tracking Window**:
The rolling 90 days ahead of today, inside which **Open Slots** are watched.
_Avoid_: Horizon, range

**New Slot**:
An **Open Slot** that exists now but did not at the previous successful **Read** of it, whether from a cancellation or newly added seatings. A slot whose new **Appearance** starts less than an hour after its last one ended, or one recorded in a **Baseline**, is not a New Slot.
_Avoid_: Drop, reopening, new availability

**Baseline**:
A **Tracked Restaurant**'s first successful **Read**, or its first successful **Read** after more than an hour of failed **Reads** or of the tracker not running (waiting for a **Check**'s request budget doesn't count); it is recorded without comparison, so it produces no **New Slots**.
_Avoid_: Initial sync, reset

### Alerts

**Alert Window**:
Today and the next 13 days, in New York time: the only dates for which a **New Slot** triggers an **Alert**.
_Avoid_: Lookback, notice period

**Preferred Seating**:
The seating times that matter for **Alerts**: 5 pm to 8 pm every day, plus 12 noon to 3 pm on Saturdays and Sundays, both ends included.
_Avoid_: Time filter, dinner window

**Alert**:
One entry in the web page's Alert list, grouping every **New Slot** a check found inside the **Alert Window** and **Preferred Seating**, starting at least an hour after the check. Shown on the page only; nothing is sent.
_Avoid_: Notification, ping, email
