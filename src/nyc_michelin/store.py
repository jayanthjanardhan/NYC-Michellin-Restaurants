"""SQLite storage (SPEC §7.9). Shared by the Checker core (writes) and the Page view (reads).

Moments are stored as UTC ISO-8601 text, so they sort and compare as text.
Dates are 'YYYY-MM-DD'; seating times are New York wall-clock 'HH:MM'.
Restaurants are referred to by their stable short name.
"""

from __future__ import annotations

import sqlite3
from contextlib import contextmanager
from datetime import UTC, datetime
from pathlib import Path
from typing import Iterator

SCHEMA = """
CREATE TABLE IF NOT EXISTS appearances (
    id            INTEGER PRIMARY KEY,
    restaurant    TEXT    NOT NULL,
    date          TEXT    NOT NULL,
    seating_time  TEXT    NOT NULL,
    party_size    INTEGER NOT NULL,
    first_seen    TEXT    NOT NULL,
    last_seen     TEXT    NOT NULL,
    gone_at       TEXT,
    alerted       INTEGER,          -- 1 alerted, 0 not alerted; NULL undecided
    reason        TEXT              -- why: alerted, baseline, outside-alert-window, ...
);
CREATE INDEX IF NOT EXISTS appearances_open
    ON appearances (restaurant, date, seating_time, party_size) WHERE gone_at IS NULL;

CREATE TABLE IF NOT EXISTS alerts (
    id          INTEGER PRIMARY KEY,
    created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS alert_appearances (
    alert_id       INTEGER NOT NULL REFERENCES alerts (id),
    appearance_id  INTEGER NOT NULL REFERENCES appearances (id),
    PRIMARY KEY (alert_id, appearance_id)
);

CREATE TABLE IF NOT EXISTS reads (
    id          INTEGER PRIMARY KEY,
    restaurant  TEXT    NOT NULL,
    at          TEXT    NOT NULL,
    kind        TEXT    NOT NULL,   -- 'calendar' or 'times'
    party_size  INTEGER NOT NULL,
    date        TEXT,               -- the date read, for 'times'
    ok          INTEGER NOT NULL,
    error       TEXT
);
CREATE INDEX IF NOT EXISTS reads_by_restaurant ON reads (restaurant, at);

-- When each restaurant's times beyond the Alert Window were last read (hourly, SPEC §7.3).
CREATE TABLE IF NOT EXISTS later_times_reads (
    restaurant  TEXT PRIMARY KEY,
    at          TEXT NOT NULL
);
"""


@contextmanager
def connect(path: str | Path) -> Iterator[sqlite3.Connection]:
    """Open the database, creating the schema if needed; commit on success."""
    db = sqlite3.connect(path)
    db.row_factory = sqlite3.Row
    try:
        db.executescript(SCHEMA)
        yield db
        db.commit()
    finally:
        db.close()


def to_db(moment: datetime) -> str:
    return moment.astimezone(UTC).isoformat(timespec="seconds")


def from_db(text: str) -> datetime:
    return datetime.fromisoformat(text)
