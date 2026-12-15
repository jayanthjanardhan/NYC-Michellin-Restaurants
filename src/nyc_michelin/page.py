"""Page view: everything the page displays, built from the database.

`build_page(db, restaurants, now, last_visit=None)` returns a `PageView`.
The web app renders it as HTML; Seam 1 tests assert on it directly.
"""

from __future__ import annotations

import sqlite3
from dataclasses import dataclass
from datetime import date, datetime, timedelta

from .restaurants import Restaurant
from .store import from_db, to_db
from .windows import ALERT_WINDOW_DAYS, ny_today


@dataclass(frozen=True)
class Cell:
    day: date
    count: int  # Open Slots that day, both party sizes combined


@dataclass(frozen=True)
class BoardRow:
    short_name: str
    name: str
    stars: int
    cells: list[Cell]


@dataclass(frozen=True)
class AlertCard:
    created_at: datetime


@dataclass(frozen=True)
class PageView:
    days: list[date]  # the Board's columns
    rows: list[BoardRow]  # one per checked Tracked Restaurant
    alert_cards: list[AlertCard]  # "Since your last visit"
    unseen_alert_count: int


def build_page(
    db: sqlite3.Connection,
    restaurants: list[Restaurant],
    now: datetime,
    last_visit: datetime | None = None,
) -> PageView:
    today = ny_today(now)
    days = [today + timedelta(days=i) for i in range(ALERT_WINDOW_DAYS)]
    counts = _open_slot_counts(db, days[0], days[-1])
    checked = sorted((r for r in restaurants if r.is_checked), key=lambda r: -r.stars)
    rows = [
        BoardRow(
            short_name=r.short_name,
            name=r.name,
            stars=r.stars,
            cells=[Cell(day, counts.get((r.short_name, day), 0)) for day in days],
        )
        for r in checked
    ]
    cards = _alert_cards(db, last_visit)
    return PageView(days=days, rows=rows, alert_cards=cards, unseen_alert_count=len(cards))


def _open_slot_counts(db: sqlite3.Connection, first: date, last: date) -> dict[tuple[str, date], int]:
    result = db.execute(
        """SELECT restaurant, date, COUNT(*) AS n FROM appearances
           WHERE gone_at IS NULL AND date BETWEEN ? AND ?
           GROUP BY restaurant, date""",
        (first.isoformat(), last.isoformat()),
    )
    return {(row["restaurant"], date.fromisoformat(row["date"])): row["n"] for row in result}


def _alert_cards(db: sqlite3.Connection, last_visit: datetime | None) -> list[AlertCard]:
    since = to_db(last_visit) if last_visit else ""
    result = db.execute(
        "SELECT created_at FROM alerts WHERE created_at > ? ORDER BY created_at DESC", (since,)
    )
    return [AlertCard(created_at=from_db(row["created_at"])) for row in result]
