"""Checker core: runs one Check.

`run_check(db, restaurants, reader, now)` reads every checked Tracked
Restaurant through the Resy reader, records each Read, and opens, extends or
ends Appearances. It owns the rules of SPEC §7.2 and §7.9.

Implemented so far: a restaurant's first successful Read is a silent Baseline
(#26); every other new Appearance gets its alert decision from
`decide_alert`, and the alerted ones of one Check are grouped into one Alert
(#28). `decide_alert` suppresses slots outside the Alert Window or Preferred
Seating, or starting within 1 hour (#29). An Appearance ends at the first
successful Read that no longer shows it, failed Reads change nothing, and a
slot back within 1 hour doesn't alert (#30). A restaurant whose Reads kept failing
for more than an hour, or after the tracker stopped for more than an hour, is
re-baselined (#31, #40). Restaurants off the
list have their open Appearances ended, and history past its retention is
deleted at the end of every Check (#35). Each Check reads the calendars and
the Alert Window's times; times beyond the Alert Window are read hourly (#34). A Check sends at most a set number of
requests: it reads whole restaurants, least recently read first, while the
worst case for one fits in what is left, then spends the rest on later dates
(#40, ADR 0007).
"""

from __future__ import annotations

import logging
import sqlite3
import zlib
from collections.abc import Callable, Collection
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, time, timedelta

from .restaurants import Restaurant
from .resy import ReadFailed
from .resy_access import CheckSession, ResyAccess
from .store import from_db, to_db
from .windows import ALERT_WINDOW_DAYS, NEW_YORK, PARTY_SIZES, in_alert_window, is_preferred_seating, tracking_window

Slot = tuple[date, time, int]  # date, seating time, party size

# Alert decision reasons (stored on the Appearance).
ALERTED = "alerted"
BASELINE = "baseline"
BACK_WITHIN_1_HOUR = "back-within-1-hour"
OUTSIDE_ALERT_WINDOW = "outside-alert-window"
OUTSIDE_PREFERRED_SEATING = "outside-preferred-seating"
STARTS_WITHIN_1_HOUR = "starts-within-1-hour"

# A slot back after being gone less than this doesn't alert (SPEC §7.2);
# gone exactly this long, it alerts again.
REAPPEAR_QUIET = timedelta(minutes=60)

# A New Slot alerts only if it starts at least this long after the Check.
MIN_LEAD_TIME = timedelta(hours=1)

# A restaurant whose own Reads kept failing, or the tracker stopped, for more
# than this gets a silent Baseline on its next good Read; exactly this long
# compares normally, and so does any wait for the request budget (SPEC §7.2 rule 4).
OUTAGE_REBASELINE = timedelta(minutes=60)

# Times for available dates beyond the Alert Window are read this often
# (SPEC §7.3), at a moment in the hour that differs by restaurant; every Check
# reads the calendars and the Alert Window's times.
LATER_TIMES_EVERY = timedelta(minutes=60)
# Every Check also reads the times of the date that rolls into the Alert Window
# at the next midnight, so its slots are already seen when it does (SPEC §7.2
# rule 7) instead of being read for the first time after midnight and alerting.
TIMES_EVERY_CHECK_DAYS = ALERT_WINDOW_DAYS + 1
# The most requests reading one restaurant's near dates can take: both
# calendars, then the times of every date read every Check, for both party
# sizes. A Check starts a restaurant only while this much budget is left, so a
# restaurant is never part-read: a Baseline cut short would let the dates it
# missed alert on the next Check (SPEC §7.2 rule 7).
WHOLE_RESTAURANT_REQUESTS = len(PARTY_SIZES) * (1 + TIMES_EVERY_CHECK_DAYS)

log = logging.getLogger(__name__)

# Retention (SPEC §7.9 rule 6): history for a year, the Read log for 15 days.
HISTORY_KEPT = timedelta(days=365)
READ_LOG_KEPT = timedelta(days=15)


@dataclass(frozen=True)
class AlertDecision:
    alerted: bool
    reason: str


def decide_alert(
    slot: Slot, now: datetime, *, is_baseline: bool, last_gone_at: datetime | None = None
) -> AlertDecision:
    """Whether a new Appearance alerts, and why. Made once, when it starts (SPEC §7.2 rule 12).

    The single place for the alert rules.
    `last_gone_at` is when the slot's previous Appearance ended, if it had one.
    """
    if is_baseline:
        return AlertDecision(False, BASELINE)
    if last_gone_at is not None and now - last_gone_at < REAPPEAR_QUIET:
        return AlertDecision(False, BACK_WITHIN_1_HOUR)
    day, seating_time, _ = slot
    if not in_alert_window(day, now):
        return AlertDecision(False, OUTSIDE_ALERT_WINDOW)
    if not is_preferred_seating(day, seating_time):
        return AlertDecision(False, OUTSIDE_PREFERRED_SEATING)
    if datetime.combine(day, seating_time, NEW_YORK) - now < MIN_LEAD_TIME:
        return AlertDecision(False, STARTS_WITHIN_1_HOUR)
    return AlertDecision(True, ALERTED)


def run_check(
    db: sqlite3.Connection,
    restaurants: list[Restaurant],
    resy: ResyAccess,
    clock: Callable[[], datetime],
) -> None:
    """Run one Check. `clock` gives the time as the Check goes: a Check can run
    long, so each Read is logged, and each slot judged, at the time it happened.

    The Check reads in two passes within its request budget. First whole
    restaurants (calendars and the near dates' times), least recently read
    first, while the worst case for one still fits. Then, with what is left,
    the later dates of the restaurants it read whose hourly read is due. A
    restaurant not read waits for the next Check; nothing about it changes.
    """
    check_at = clock()  # tells this Check's Reads apart in the Read log
    session = resy.start_check()
    checked = [r for r in restaurants if r.is_checked]
    read: list[_RestaurantRead] = []
    for restaurant in _least_recently_read_first(db, checked):
        if session.blocked or session.remaining < WHOLE_RESTAURANT_REQUESTS:
            break  # a restaurant not reached waits, as for the budget; it isn't logged as failing
        read.append(_read_near_dates(db, restaurant, session, clock, check_at))
    for reading in read:
        if reading.later_due:
            _read_later_dates(db, reading, session, clock, check_at)

    alerted: list[tuple[int, datetime]] = []  # new Appearances that alert in this Check, and when seen
    for reading in read:
        alerted += _record(db, reading, clock)
    now = clock()
    names_read = {reading.restaurant.short_name for reading in read}
    for restaurant in checked:
        if restaurant.short_name not in names_read:
            _end_past(db, restaurant.short_name, (), now)
    if alerted:
        # The Alert is as of its last New Slot's Read.
        _write_alert(db, max(seen_at for _, seen_at in alerted), [id for id, _ in alerted])
    _end_removed(db, restaurants, now)
    apply_retention(db, now)
    log.info(
        "Check read %d of %d restaurants with %d Resy requests", len(read), len(checked), session.sent
    )


def _least_recently_read_first(db: sqlite3.Connection, restaurants: list[Restaurant]) -> list[Restaurant]:
    """Never-read restaurants first, then by their last calendar Read, failed or not, oldest first.

    So a restaurant the budget (or a block) left out of one Check is first in the
    next, and a broken one goes to the back after each try instead of staying in
    front and stopping every Check (ADR 0006).
    """
    never = datetime.min.replace(tzinfo=UTC)  # sorts before any real Read
    last_read = {r.short_name: _last_calendar_read(db, r.short_name) or never for r in restaurants}
    return sorted(restaurants, key=lambda r: last_read[r.short_name])


def apply_retention(db: sqlite3.Connection, now: datetime) -> None:
    """Delete history older than it is kept (SPEC §7.9 rule 6). Runs at the end of every Check.

    An Alert's age is its creation time. An Appearance's age is its `last_seen`
    (the last Read that showed it open), so one still being seen is never
    deleted, and one on a past date (ended by `_end_past`) goes a year after it
    was last seen. An Appearance in a kept Alert is kept with it (an Alert is
    timed by its last New Slot's Read, so it can be a little newer than another
    slot's last seen), so a kept Alert keeps all its slots.
    """
    history_cutoff = to_db(now - HISTORY_KEPT)
    db.execute(
        "DELETE FROM alert_appearances WHERE alert_id IN (SELECT id FROM alerts WHERE created_at < ?)",
        (history_cutoff,),
    )
    db.execute("DELETE FROM alerts WHERE created_at < ?", (history_cutoff,))
    db.execute(
        """DELETE FROM appearances
           WHERE last_seen < ? AND id NOT IN (SELECT appearance_id FROM alert_appearances)""",
        (history_cutoff,),
    )
    _apply_read_log_retention(db, now)


def _apply_read_log_retention(db: sqlite3.Connection, now: datetime) -> None:
    db.execute("DELETE FROM reads WHERE at < ?", (to_db(now - READ_LOG_KEPT),))


def _end_removed(db: sqlite3.Connection, restaurants: list[Restaurant], now: datetime) -> None:
    """End the open Appearances of restaurants no longer checked (SPEC §7.9 rule 7).

    A restaurant removed from the list (or no longer on Resy) keeps its history;
    only its open Appearances end, so its Alerts show those slots as gone.
    """
    checked = [r.short_name for r in restaurants if r.is_checked]
    db.execute(
        f"""UPDATE appearances SET gone_at = ?
            WHERE gone_at IS NULL AND restaurant NOT IN ({",".join("?" * len(checked))})""",
        (to_db(now), *checked),
    )


def _write_alert(db: sqlite3.Connection, now: datetime, appearance_ids: list[int]) -> None:
    """One Alert per Check, grouping every New Slot that alerted (SPEC §7.2 rule 3)."""
    alert_id = db.execute("INSERT INTO alerts (created_at) VALUES (?)", (to_db(now),)).lastrowid
    db.executemany(
        "INSERT INTO alert_appearances (alert_id, appearance_id) VALUES (?, ?)",
        [(alert_id, appearance_id) for appearance_id in appearance_ids],
    )


@dataclass
class _Calendar:
    """One party size's successful calendar Read, and which of its dates' times were read."""

    available: set[date]
    times_read: set[date] = field(default_factory=set)


@dataclass
class _RestaurantRead:
    """What one Check's Reads of one restaurant showed, gathered over both passes."""

    restaurant: Restaurant
    started: datetime  # when its Reads started
    is_baseline: bool
    later_due: bool  # whether this Check reads its times beyond the near dates
    first: date
    last: date
    calendars: dict[int, _Calendar] = field(default_factory=dict)  # per party size, successful Reads only
    seen: dict[Slot, datetime] = field(default_factory=dict)  # slots the Reads show, and when each was read
    later_reads_ok: bool = False  # every later-dates Read this Check succeeded

    def is_later(self, day: date) -> bool:
        return day >= self.first + timedelta(days=TIMES_EVERY_CHECK_DAYS)

    def read_shows(self, day: date, party_size: int) -> bool:
        """Whether this Check's successful Reads show the slots of that date and party size."""
        if party_size not in self.calendars or not self.first <= day <= self.last:
            return False
        calendar = self.calendars[party_size]
        return day not in calendar.available or day in calendar.times_read


def _read_near_dates(
    db: sqlite3.Connection,
    restaurant: Restaurant,
    resy: CheckSession,
    clock: Callable[[], datetime],
    check_at: datetime,
) -> _RestaurantRead:
    """Read one restaurant's calendars and the times of its near dates (read every Check)."""
    now = clock()
    first, last = tracking_window(now)
    reading = _RestaurantRead(
        restaurant=restaurant,
        started=now,
        is_baseline=_needs_baseline(db, restaurant.short_name, now, check_at),
        later_due=_later_times_due(db, restaurant.short_name, now),
        first=first,
        last=last,
    )
    reading.later_reads_ok = reading.later_due
    for party_size in PARTY_SIZES:
        try:
            available = resy.read_calendar(restaurant.resy_venue_id, party_size, first, last)
        except ReadFailed as error:
            _log_read(db, restaurant, clock(), check_at, "calendar", party_size, None, error)
            reading.later_reads_ok = False
            continue
        _log_read(db, restaurant, clock(), check_at, "calendar", party_size, None, None)
        reading.calendars[party_size] = _Calendar(available)
        for day in sorted(available):
            if not reading.is_later(day):
                _read_times(db, reading, resy, clock, check_at, day, party_size)
    return reading


def _read_later_dates(
    db: sqlite3.Connection,
    reading: _RestaurantRead,
    resy: CheckSession,
    clock: Callable[[], datetime],
    check_at: datetime,
) -> None:
    """Read the times of the restaurant's later dates, as far as the budget goes.

    A later date left unread keeps its slots as last read, and the restaurant's
    later dates stay due, so the next Check reads them again.
    """
    for party_size, calendar in sorted(reading.calendars.items()):
        for day in sorted(calendar.available):
            if not reading.is_later(day):
                continue
            if resy.blocked or resy.remaining <= 0:
                reading.later_reads_ok = False
                return
            _read_times(db, reading, resy, clock, check_at, day, party_size)


def _read_times(
    db: sqlite3.Connection,
    reading: _RestaurantRead,
    resy: CheckSession,
    clock: Callable[[], datetime],
    check_at: datetime,
    day: date,
    party_size: int,
) -> None:
    """Read one date's times into `reading`. A failed Read is logged and changes
    nothing, except that a failed later date keeps the later dates due."""
    restaurant = reading.restaurant
    try:
        times = resy.read_times(restaurant.resy_venue_id, day, party_size)
    except ReadFailed as error:
        _log_read(db, restaurant, clock(), check_at, "times", party_size, day, error)
        if reading.is_later(day):
            reading.later_reads_ok = False
        return
    read_at = clock()
    _log_read(db, restaurant, read_at, check_at, "times", party_size, day, None)
    reading.calendars[party_size].times_read.add(day)
    reading.seen.update({(day, t, party_size): read_at for t in times})


def _record(db: sqlite3.Connection, reading: _RestaurantRead, clock: Callable[[], datetime]) -> list[tuple[int, datetime]]:
    """Store what a restaurant's Reads showed; return its new Appearances that alert: (id, when seen)."""
    short_name = reading.restaurant.short_name
    ended_at = clock()
    _end_closed(db, short_name, reading.seen.keys(), reading.read_shows, ended_at)
    _end_past(db, short_name, reading.seen.keys(), ended_at)
    if reading.later_reads_ok:  # a failed or unread later date is read again on the next Check
        db.execute(
            "INSERT OR REPLACE INTO later_times_reads (restaurant, at) VALUES (?, ?)",
            (short_name, to_db(reading.started)),
        )
    alerted = []
    for slot, seen_at in sorted(reading.seen.items()):
        new_id = _record_seen(db, short_name, slot, seen_at, reading.is_baseline)
        if new_id is not None:
            alerted.append((new_id, seen_at))
    return alerted


def _end_closed(
    db: sqlite3.Connection,
    short_name: str,
    seen: Collection[Slot],
    read_shows: Callable[[date, int], bool],
    now: datetime,
) -> None:
    """End each open Appearance that a successful Read no longer shows (SPEC §7.9 rule 3).

    A slot whose date and party size had no successful Read this Check stays
    open: failed Reads change nothing.
    """
    open_appearances = db.execute(
        "SELECT id, date, seating_time, party_size FROM appearances WHERE restaurant = ? AND gone_at IS NULL",
        (short_name,),
    ).fetchall()
    for row in open_appearances:
        day = date.fromisoformat(row["date"])
        slot = (day, time.fromisoformat(row["seating_time"]), row["party_size"])
        if slot not in seen and read_shows(day, row["party_size"]):
            db.execute("UPDATE appearances SET gone_at = ? WHERE id = ?", (to_db(now), row["id"]))


def _end_past(db: sqlite3.Connection, short_name: str, seen: Collection[Slot], now: datetime) -> None:
    """End each open Appearance whose start time has passed, unless this Check's Read still showed it.

    Past dates leave the Tracking Window and are never read again, and a failed
    Read changes nothing, so without this such a slot would stay open forever.
    """
    now_text = now.astimezone(NEW_YORK).strftime("%Y-%m-%d %H:%M")
    past = db.execute(
        """SELECT id, date, seating_time, party_size FROM appearances
           WHERE restaurant = ? AND gone_at IS NULL AND date || ' ' || seating_time < ?""",
        (short_name, now_text),
    ).fetchall()
    for row in past:
        slot = (date.fromisoformat(row["date"]), time.fromisoformat(row["seating_time"]), row["party_size"])
        if slot not in seen:
            db.execute("UPDATE appearances SET gone_at = ? WHERE id = ?", (to_db(now), row["id"]))


def _record_seen(
    db: sqlite3.Connection, short_name: str, slot: Slot, seen_at: datetime, is_baseline: bool
) -> int | None:
    """Extend the slot's open Appearance, or start one, as of `seen_at`, when a Read showed it.

    Returns the new Appearance's id if it alerts.
    """
    day, seating_time, party_size = slot
    key = (short_name, day.isoformat(), seating_time.strftime("%H:%M"), party_size)
    updated = db.execute(
        """UPDATE appearances SET last_seen = ?
           WHERE restaurant = ? AND date = ? AND seating_time = ? AND party_size = ?
             AND gone_at IS NULL""",
        (to_db(seen_at), *key),
    )
    if updated.rowcount:
        return None
    last_gone = db.execute(
        """SELECT MAX(gone_at) FROM appearances
           WHERE restaurant = ? AND date = ? AND seating_time = ? AND party_size = ?""",
        key,
    ).fetchone()[0]
    decision = decide_alert(
        slot, seen_at, is_baseline=is_baseline, last_gone_at=from_db(last_gone) if last_gone else None
    )
    inserted = db.execute(
        """INSERT INTO appearances
           (restaurant, date, seating_time, party_size, first_seen, last_seen, alerted, reason)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
        (*key, to_db(seen_at), to_db(seen_at), int(decision.alerted), decision.reason),
    )
    return inserted.lastrowid if decision.alerted else None


def _needs_baseline(db: sqlite3.Connection, short_name: str, now: datetime, check_at: datetime) -> bool:
    """A silent Baseline: the restaurant's first good Read, or its first after an outage (SPEC §7.2 rule 4).

    An outage is more than an hour in which this restaurant could have been read
    and wasn't, measured from its last successful calendar Read:

    - the tracker wasn't running (the Mac asleep, the app stopped): more than an
      hour between one Check's last Read and the next Check's start; or
    - its own Reads kept failing: a failed calendar Read since the last good one,
      and that good one more than an hour before `now`, when its Reads start.

    Waiting for the request budget is not an outage (ADR 0007): a restaurant the
    last few Checks left out compares normally, however long it waited. So does
    one whose later dates are read on a slower schedule (#34).
    """
    last_good = db.execute(
        """SELECT at, check_at FROM reads WHERE restaurant = ? AND kind = 'calendar' AND ok = 1
           ORDER BY at DESC LIMIT 1""",
        (short_name,),
    ).fetchone()
    if last_good is None:
        return True
    last_good_at = from_db(last_good["at"])
    failed_since = db.execute(
        "SELECT 1 FROM reads WHERE restaurant = ? AND kind = 'calendar' AND ok = 0 AND at > ? LIMIT 1",
        (short_name, last_good["at"]),
    ).fetchone()
    if failed_since and now - last_good_at > OUTAGE_REBASELINE:
        return True
    return _tracker_stopped_since(db, last_good["check_at"], check_at)


def _tracker_stopped_since(db: sqlite3.Connection, since_check_at: str, check_at: datetime) -> bool:
    """Whether, from the Check at `since_check_at` to this one, the tracker stopped for more
    than an hour: from one Check's last Read to the next Check's start."""
    checks = db.execute(
        """SELECT check_at, MAX(at) AS ended FROM reads WHERE check_at >= ? AND check_at < ?
           GROUP BY check_at ORDER BY check_at""",
        (since_check_at, to_db(check_at)),
    ).fetchall()
    starts = [from_db(row["check_at"]) for row in checks[1:]] + [check_at]
    return any(start - from_db(row["ended"]) > OUTAGE_REBASELINE for row, start in zip(checks, starts))


def _later_times_due(db: sqlite3.Connection, short_name: str, now: datetime) -> bool:
    """Whether this Check reads the restaurant's times beyond the Alert Window.

    Each restaurant has its own moment in the hour (`_later_times_offset`); its
    later dates are due once that moment has passed since they were last read.
    So each is read about once an hour, and restaurants fall due in different
    Checks instead of all in one.
    """
    found = db.execute("SELECT at FROM later_times_reads WHERE restaurant = ?", (short_name,)).fetchone()
    if found is None:
        return True
    hour_start = now.replace(minute=0, second=0, microsecond=0)
    latest_moment = hour_start + _later_times_offset(short_name)
    if latest_moment > now:
        latest_moment -= LATER_TIMES_EVERY
    return from_db(found["at"]) < latest_moment


def _later_times_offset(short_name: str) -> timedelta:
    """A stable moment within the hour for this restaurant, spread by its short name."""
    return timedelta(seconds=zlib.crc32(short_name.encode()) % int(LATER_TIMES_EVERY.total_seconds()))


def _last_calendar_read(db: sqlite3.Connection, short_name: str) -> datetime | None:
    found = db.execute(
        "SELECT MAX(at) FROM reads WHERE restaurant = ? AND kind = 'calendar'",
        (short_name,),
    ).fetchone()[0]
    return from_db(found) if found else None


def _log_read(
    db: sqlite3.Connection,
    restaurant: Restaurant,
    at: datetime,
    check_at: datetime,
    kind: str,
    party_size: int,
    day: date | None,
    error: Exception | None,
) -> None:
    db.execute(
        """INSERT INTO reads (restaurant, at, check_at, kind, party_size, date, ok, error)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
        (
            restaurant.short_name,
            to_db(at),
            to_db(check_at),
            kind,
            party_size,
            day.isoformat() if day else None,
            0 if error else 1,
            str(error) if error else None,
        ),
    )
