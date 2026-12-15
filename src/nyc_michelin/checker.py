"""Checker core: runs one Check.

`run_check(db, restaurants, reader, now)` reads every checked Tracked
Restaurant through the Resy reader, records each Read, and opens or extends
Appearances. It owns the rules of SPEC §7.2 and §7.9.

Implemented so far: a restaurant's first successful Read is a silent Baseline
(#26); every other new Appearance gets its alert decision from
`decide_alert`, and the alerted ones of one Check are grouped into one Alert
(#28). Later tickets add the suppression rules to `decide_alert` (#29),
closing slots and failed-Read handling (#30), outage re-baseline (#31), the
read schedule (#34) and retention / removed restaurants (#35).
"""

from __future__ import annotations

import sqlite3
from dataclasses import dataclass
from datetime import date, datetime, time

from .resy import ReadFailed, ResyReader
from .restaurants import Restaurant
from .store import to_db
from .windows import PARTY_SIZES, tracking_window

Slot = tuple[date, time, int]  # date, seating time, party size

# Alert decision reasons (stored on the Appearance). #29 adds the suppressions:
# outside-alert-window, outside-preferred-seating, starts-within-1-hour,
# back-within-1-hour.
ALERTED = "alerted"
BASELINE = "baseline"


@dataclass(frozen=True)
class AlertDecision:
    alerted: bool
    reason: str


def decide_alert(slot: Slot, now: datetime, *, is_baseline: bool) -> AlertDecision:
    """Whether a new Appearance alerts, and why. Made once, when it starts (SPEC §7.2 rule 12).

    The single place for the alert rules: #29 adds the suppression reasons here.
    """
    if is_baseline:
        return AlertDecision(False, BASELINE)
    return AlertDecision(True, ALERTED)


def run_check(
    db: sqlite3.Connection,
    restaurants: list[Restaurant],
    reader: ResyReader,
    now: datetime,
) -> None:
    alerted: list[int] = []  # ids of new Appearances that alert in this Check
    for restaurant in restaurants:
        if restaurant.is_checked:
            alerted += _check_restaurant(db, restaurant, reader, now)
    if alerted:
        _write_alert(db, now, alerted)


def _write_alert(db: sqlite3.Connection, now: datetime, appearance_ids: list[int]) -> None:
    """One Alert per Check, grouping every New Slot that alerted (SPEC §7.2 rule 3)."""
    alert_id = db.execute("INSERT INTO alerts (created_at) VALUES (?)", (to_db(now),)).lastrowid
    db.executemany(
        "INSERT INTO alert_appearances (alert_id, appearance_id) VALUES (?, ?)",
        [(alert_id, appearance_id) for appearance_id in appearance_ids],
    )


def _check_restaurant(
    db: sqlite3.Connection, restaurant: Restaurant, reader: ResyReader, now: datetime
) -> list[int]:
    """Read one restaurant; return the ids of its new Appearances that alert."""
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

    alerted = []
    for slot in sorted(seen):
        new_id = _record_seen(db, restaurant.short_name, slot, now, is_baseline)
        if new_id is not None:
            alerted.append(new_id)
    return alerted


def _record_seen(
    db: sqlite3.Connection, short_name: str, slot: Slot, now: datetime, is_baseline: bool
) -> int | None:
    """Extend the slot's open Appearance, or start one. Returns the new Appearance's id if it alerts."""
    day, seating_time, party_size = slot
    key = (short_name, day.isoformat(), seating_time.strftime("%H:%M"), party_size)
    updated = db.execute(
        """UPDATE appearances SET last_seen = ?
           WHERE restaurant = ? AND date = ? AND seating_time = ? AND party_size = ?
             AND gone_at IS NULL""",
        (to_db(now), *key),
    )
    if updated.rowcount:
        return None
    decision = decide_alert(slot, now, is_baseline=is_baseline)
    inserted = db.execute(
        """INSERT INTO appearances
           (restaurant, date, seating_time, party_size, first_seen, last_seen, alerted, reason)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
        (*key, to_db(now), to_db(now), int(decision.alerted), decision.reason),
    )
    return inserted.lastrowid if decision.alerted else None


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
