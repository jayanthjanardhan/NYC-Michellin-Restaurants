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
slot back within 1 hour doesn't alert (#30). A restaurant whose Reads failed
or didn't run for more than an hour is re-baselined (#31). Restaurants off the
list have their open Appearances ended, and history past its retention is
deleted at the end of every Check (#35). Each Check reads the calendars and
the Alert Window's times; times beyond the Alert Window are read hourly (#34).
"""

from __future__ import annotations

import logging
import sqlite3
import zlib
from collections.abc import Callable, Collection
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta

from .restaurants import Restaurant
from .resy import ReadFailed, ResyReader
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

# A restaurant whose Reads failed or didn't run for more than this gets a
# silent Baseline on its next good Read; exactly this long compares normally
# (SPEC §7.2 rule 4).
OUTAGE_REBASELINE = timedelta(minutes=60)

# Times for available dates beyond the Alert Window are read this often
# (SPEC §7.3), at a moment in the hour that differs by restaurant; every Check
# reads the calendars and the Alert Window's times.
LATER_TIMES_EVERY = timedelta(minutes=60)
# Every Check also reads the times of the date that rolls into the Alert Window
# at the next midnight, so its slots are already seen when it does (SPEC §7.2
# rule 7) instead of being read for the first time after midnight and alerting.
TIMES_EVERY_CHECK_DAYS = ALERT_WINDOW_DAYS + 1
# After this many failed Reads in a row at one restaurant, the rest of that
# restaurant's Reads this Check are skipped: it is broken or Resy is blocking,
# and either way more requests to it won't help. So one restaurant gives at most
# this many failures in a row, and a block that starts partway through one
# can't send it all its remaining dates' requests.
SKIP_RESTAURANT_AFTER_FAILED_READS = 3
# After this many failed Reads in a row, a Check makes no more requests: Resy
# is refusing (blocked), and more requests dig the block deeper. Being more than
# SKIP_RESTAURANT_AFTER_FAILED_READS, the run always spans 2+ restaurants, so
# one broken restaurant (plus a stray failure) never stops the restaurants after it.
BLOCK_AFTER_FAILED_READS = 6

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
    reader: ResyReader,
    clock: Callable[[], datetime],
) -> None:
    """Run one Check. `clock` gives the time as the Check goes: a Check can run
    long, so each Read is logged, and each slot judged, at the time it happened.
    """
    check_at = clock()  # tells this Check's Reads apart in the Read log
    reader = _BlockGuard(reader)
    alerted: list[tuple[int, datetime]] = []  # new Appearances that alert in this Check, and when seen
    for restaurant in restaurants:
        if restaurant.is_checked:
            alerted += _check_restaurant(db, restaurant, reader, clock, check_at)
    now = clock()
    if alerted:
        # The Alert is as of its last New Slot's Read.
        _write_alert(db, max(seen_at for _, seen_at in alerted), [id for id, _ in alerted])
    _end_removed(db, restaurants, now)
    apply_retention(db, now)


class _BlockGuard:
    """One Check's Resy reader, which stops calling Resy once Resy keeps refusing.

    Resy's bot protection answers every request with an error once it blocks an
    address (seen live on 2026-12-15: empty HTTP 500s), and more requests only
    dig the block deeper. After SKIP_RESTAURANT_AFTER_FAILED_READS failed Reads
    in a row at one restaurant, its other Reads fail at once without a request;
    after BLOCK_AFTER_FAILED_READS in a row, every further Read in this Check does. Failed
    Reads change nothing (SPEC §7.2 rule 3), and the next Check tries again.
    """

    def __init__(self, reader: ResyReader):
        self._reader = reader
        self._failed_in_a_row = 0
        self._venue: int | None = None  # the restaurant being read
        self._venue_failed_in_a_row = 0

    def read_calendar(self, venue_id: int, party_size: int, start: date, end: date) -> set[date]:
        return self._read(self._reader.read_calendar, venue_id, venue_id, party_size, start, end)

    def read_times(self, venue_id: int, day: date, party_size: int) -> list[time]:
        return self._read(self._reader.read_times, venue_id, venue_id, day, party_size)

    def _read(self, read, venue_id: int, *args):
        if self._failed_in_a_row >= BLOCK_AFTER_FAILED_READS:
            raise ReadFailed(f"not read: Resy refused {BLOCK_AFTER_FAILED_READS} requests in a row")
        if venue_id != self._venue:
            self._venue, self._venue_failed_in_a_row = venue_id, 0
        if self._venue_failed_in_a_row >= SKIP_RESTAURANT_AFTER_FAILED_READS:
            raise ReadFailed(
                f"not read: this restaurant's last {SKIP_RESTAURANT_AFTER_FAILED_READS} Reads failed"
            )
        try:
            result = read(*args)
        except ReadFailed:
            self._failed_in_a_row += 1
            self._venue_failed_in_a_row += 1
            if self._failed_in_a_row == BLOCK_AFTER_FAILED_READS:
                log.warning("Resy refused %d requests in a row: no more requests this Check",
                            BLOCK_AFTER_FAILED_READS)
            raise
        self._failed_in_a_row = 0
        self._venue_failed_in_a_row = 0
        return result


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


def _check_restaurant(
    db: sqlite3.Connection,
    restaurant: Restaurant,
    reader: ResyReader,
    clock: Callable[[], datetime],
    check_at: datetime,
) -> list[tuple[int, datetime]]:
    """Read one restaurant; return its new Appearances that alert: (id, when seen)."""
    now = clock()  # when this restaurant's Reads start

    def log_read(kind: str, party_size: int, day: date | None, error: Exception | None) -> datetime:
        """Log a Read that just finished; return when it did."""
        at = clock()
        _log_read(db, restaurant, at, check_at, kind, party_size, day, error)
        return at

    is_baseline = _needs_baseline(db, restaurant.short_name, now)
    reads_later_times = _later_times_due(db, restaurant.short_name, now)
    first, last = tracking_window(now)
    seen: dict[Slot, datetime] = {}  # slots this Check's Reads show, and when each was read
    # Per party size, what this Check's successful Reads show: dates the
    # calendar showed as available, and those of them whose times were read.
    calendars: dict[int, tuple[set[date], set[date]]] = {}

    later_reads_ok = reads_later_times  # every later-dates Read this Check succeeded
    for party_size in PARTY_SIZES:
        try:
            available = reader.read_calendar(restaurant.resy_venue_id, party_size, first, last)
        except ReadFailed as error:
            log_read("calendar", party_size, None, error)
            later_reads_ok = False
            continue
        log_read("calendar", party_size, None, None)
        times_read: set[date] = set()
        calendars[party_size] = (available, times_read)

        for day in sorted(available):
            is_later = day >= first + timedelta(days=TIMES_EVERY_CHECK_DAYS)
            if is_later and not reads_later_times:
                continue  # read hourly; its slots stay as last read
            try:
                times = reader.read_times(restaurant.resy_venue_id, day, party_size)
            except ReadFailed as error:
                log_read("times", party_size, day, error)
                later_reads_ok = later_reads_ok and not is_later
                continue
            read_at = log_read("times", party_size, day, None)
            times_read.add(day)
            seen.update({(day, t, party_size): read_at for t in times})

    def read_shows(day: date, party_size: int) -> bool:
        """Whether this Check's successful Reads show the slots of that date and party size."""
        if party_size not in calendars or not first <= day <= last:
            return False
        available, times_read = calendars[party_size]
        return day not in available or day in times_read

    ended_at = clock()
    _end_closed(db, restaurant.short_name, seen.keys(), read_shows, ended_at)
    _end_past(db, restaurant.short_name, seen.keys(), ended_at)
    if later_reads_ok:  # a failed later-dates Read is retried on the next Check
        db.execute(
            "INSERT OR REPLACE INTO later_times_reads (restaurant, at) VALUES (?, ?)",
            (restaurant.short_name, to_db(now)),
        )

    alerted = []
    for slot, seen_at in sorted(seen.items()):
        new_id = _record_seen(db, restaurant.short_name, slot, seen_at, is_baseline)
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


def _needs_baseline(db: sqlite3.Connection, short_name: str, now: datetime) -> bool:
    """A silent Baseline: the restaurant's first good Read, or its first after an outage.

    The outage is measured from the real time of the last successful calendar
    Read to `now`, when this restaurant's Reads start, so a long Check (other
    restaurants read in between) isn't an outage. Calendar Reads run on every
    Check, so a gap there means Reads failed or the checker didn't run; times
    Reads on a slower schedule (#34) never cause a Baseline.
    """
    last_good = _last_good_calendar_read(db, short_name)
    return last_good is None or now - last_good > OUTAGE_REBASELINE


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


def _last_good_calendar_read(db: sqlite3.Connection, short_name: str) -> datetime | None:
    found = db.execute(
        "SELECT MAX(at) FROM reads WHERE restaurant = ? AND kind = 'calendar' AND ok = 1",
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
