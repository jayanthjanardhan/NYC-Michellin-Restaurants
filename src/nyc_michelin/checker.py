"""Checker core: runs one Check.

`run_check(db, restaurants, reader, now)` reads every checked Tracked
Restaurant through the Resy reader, records each Read, and opens or extends
Appearances. It owns the rules of SPEC §7.2 and §7.9.

Implemented so far (#26): a restaurant's first successful Read is a silent
Baseline. Later tickets add New Slots and Alerts (#28), the alert rules (#29),
closing slots and failed-Read handling (#30), outage re-baseline (#31), the
read schedule (#34) and retention / removed restaurants (#35).
"""

from __future__ import annotations

import sqlite3
from datetime import date, datetime, time

from .resy import ReadFailed, ResyReader
from .restaurants import Restaurant
from .store import to_db
from .windows import PARTY_SIZES, tracking_window

Slot = tuple[date, time, int]  # date, seating time, party size


def run_check(
    db: sqlite3.Connection,
    restaurants: list[Restaurant],
    reader: ResyReader,
    now: datetime,
) -> None:
    for restaurant in restaurants:
        if restaurant.is_checked:
            _check_restaurant(db, restaurant, reader, now)


def _check_restaurant(
    db: sqlite3.Connection, restaurant: Restaurant, reader: ResyReader, now: datetime
) -> None:
    is_baseline = not _has_successful_read(db, restaurant.short_name)
    first, last = tracking_window(now)
    seen: set[Slot] = set()

    for party_size in PARTY_SIZES:
        try:
            available = reader.read_calendar(restaurant.resy_venue_id, party_size, first, last)
        except ReadFailed as error:
            _log_read(db, restaurant, now, "calendar", party_size, None, error)
            continue
        _log_read(db, restaurant, now, "calendar", party_size, None, None)

        for day in sorted(available):
            try:
                times = reader.read_times(restaurant.resy_venue_id, day, party_size)
            except ReadFailed as error:
                _log_read(db, restaurant, now, "times", party_size, day, error)
                continue
            _log_read(db, restaurant, now, "times", party_size, day, None)
            seen.update((day, t, party_size) for t in times)

    for slot in sorted(seen):
        _record_seen(db, restaurant.short_name, slot, now, is_baseline)


def _record_seen(
    db: sqlite3.Connection, short_name: str, slot: Slot, now: datetime, is_baseline: bool
) -> None:
    day, seating_time, party_size = slot
    key = (short_name, day.isoformat(), seating_time.strftime("%H:%M"), party_size)
    updated = db.execute(
        """UPDATE appearances SET last_seen = ?
           WHERE restaurant = ? AND date = ? AND seating_time = ? AND party_size = ?
             AND gone_at IS NULL""",
        (to_db(now), *key),
    )
    if updated.rowcount:
        return
    # A new Appearance. Its alert decision is made once, here (SPEC §7.2 rule 12).
    alerted, reason = (0, "baseline") if is_baseline else (None, None)
    db.execute(
        """INSERT INTO appearances
           (restaurant, date, seating_time, party_size, first_seen, last_seen, alerted, reason)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
        (*key, to_db(now), to_db(now), alerted, reason),
    )


def _has_successful_read(db: sqlite3.Connection, short_name: str) -> bool:
    row = db.execute(
        "SELECT 1 FROM reads WHERE restaurant = ? AND ok = 1 LIMIT 1", (short_name,)
    ).fetchone()
    return row is not None


def _log_read(
    db: sqlite3.Connection,
    restaurant: Restaurant,
    now: datetime,
    kind: str,
    party_size: int,
    day: date | None,
    error: Exception | None,
) -> None:
    db.execute(
        "INSERT INTO reads (restaurant, at, kind, party_size, date, ok, error) VALUES (?, ?, ?, ?, ?, ?, ?)",
        (
            restaurant.short_name,
            to_db(now),
            kind,
            party_size,
            day.isoformat() if day else None,
            0 if error else 1,
            str(error) if error else None,
        ),
    )
