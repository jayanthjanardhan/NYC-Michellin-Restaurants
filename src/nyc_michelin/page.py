"""Page view: everything the page displays, built from the database.

`build_page(db, restaurants, now, last_visit=None)` returns a `PageView`.
The web app renders it as HTML; Seam 1 tests assert on it directly.
"""

from __future__ import annotations

import sqlite3
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta

from .restaurants import Restaurant
from .store import from_db, to_db
from .windows import ALERT_WINDOW_DAYS, ny_today

# The Alert list: Alerts from the last 15 days (SPEC §2).
ALERT_LIST_DAYS = 15


@dataclass(frozen=True)
class Cell:
    day: date
    count: int  # Open Slots that day, both party sizes combined
    has_unseen_alert: bool  # holds an Open Slot from an unseen Alert: blue outline


@dataclass(frozen=True)
class BoardRow:
    short_name: str
    name: str
    stars: int
    cells: list[Cell]


@dataclass(frozen=True)
class AlertSlot:
    """One New Slot in an Alert card."""

    short_name: str
    name: str
    day: date
    seating_time: time  # New York wall-clock
    party_size: int
    is_open: bool  # False once the slot has closed: shown as "gone" (#32)
    book_url: str | None  # None if the restaurant is no longer on the list


@dataclass(frozen=True)
class AlertCard:
    created_at: datetime
    slots: list[AlertSlot]  # by date, time, restaurant, party size
    is_unseen: bool  # created after the browser's last visit


# Booking platforms the tracker doesn't read (SPEC §7.4); named on the status line.
UNCHECKED_PLATFORMS = ["Tock", "OpenTable", "SevenRooms"]


@dataclass(frozen=True)
class StatusLine:
    resy_checked_at: datetime | None  # last successful Resy Read; None if never
    unchecked_platforms: list[str]
    text: str  # e.g. "Resy checked 2 min ago · Tock, OpenTable, SevenRooms not checked"


@dataclass(frozen=True)
class PageView:
    days: list[date]  # the Board's columns
    rows: list[BoardRow]  # one per checked Tracked Restaurant
    alert_cards: list[AlertCard]  # "Since your last visit": the unseen Alerts, newest first
    unseen_alert_count: int
    alert_list: list[AlertCard]  # "Show all Alerts, 15 days": every Alert in the Alert list, newest first
    # What "Mark all seen" stores as the browser's last visit: the moment this page was built,
    # so an Alert written after the page was shown stays unseen.
    mark_seen_at: datetime
    resy_failing: bool  # the red banner: Resy failed for the last 3 Checks
    status: StatusLine  # the header's status line


def build_page(
    db: sqlite3.Connection,
    restaurants: list[Restaurant],
    now: datetime,
    last_visit: datetime | None = None,
) -> PageView:
    today = ny_today(now)
    days = [today + timedelta(days=i) for i in range(ALERT_WINDOW_DAYS)]
    counts = _open_slot_counts(db, days[0], days[-1])
    alert_list = _alert_list(db, restaurants, now, last_visit)
    unseen = [card for card in alert_list if card.is_unseen]
    marked = {(slot.short_name, slot.day) for card in unseen for slot in card.slots if slot.is_open}
    checked = sorted((r for r in restaurants if r.is_checked), key=lambda r: -r.stars)
    rows = [
        BoardRow(
            short_name=r.short_name,
            name=r.name,
            stars=r.stars,
            cells=[
                Cell(day, counts.get((r.short_name, day), 0), (r.short_name, day) in marked) for day in days
            ],
        )
        for r in checked
    ]
    return PageView(
        days=days,
        rows=rows,
        alert_cards=unseen,
        unseen_alert_count=len(unseen),
        alert_list=alert_list,
        mark_seen_at=now,
        resy_failing=_resy_failing(db),
        status=_status_line(db, now),
    )


def _status_line(db: sqlite3.Connection, now: datetime) -> StatusLine:
    found = db.execute("SELECT MAX(at) FROM reads WHERE ok = 1").fetchone()[0]
    checked_at = from_db(found) if found else None
    resy = f"Resy checked {_ago(now - checked_at)}" if checked_at else "Resy not checked yet"
    others = f"{', '.join(UNCHECKED_PLATFORMS)} not checked"
    return StatusLine(checked_at, list(UNCHECKED_PLATFORMS), f"{resy} · {others}")


def _ago(elapsed: timedelta) -> str:
    minutes = int(elapsed.total_seconds() // 60)
    if minutes < 1:
        return "just now"
    hours, minutes = divmod(minutes, 60)
    if not hours:
        return f"{minutes} min ago"
    return f"{hours} h {minutes} min ago" if minutes else f"{hours} h ago"


# Resy failing this many Checks in a row shows the red banner (SPEC §7.6).
FAILED_CHECKS_FOR_BANNER = 3


def _resy_failing(db: sqlite3.Connection) -> bool:
    """Whether each of the last 3 Checks that read Resy had no successful Read.

    A Check is told apart in the Read log by its time (every Read of one Check
    is logged at the Check's time). One Check with any good Read clears it.
    """
    recent = db.execute(
        """SELECT MAX(ok) AS any_ok FROM reads
           GROUP BY at ORDER BY at DESC LIMIT ?""",
        (FAILED_CHECKS_FOR_BANNER,),
    ).fetchall()
    return len(recent) == FAILED_CHECKS_FOR_BANNER and not any(row["any_ok"] for row in recent)


def _open_slot_counts(db: sqlite3.Connection, first: date, last: date) -> dict[tuple[str, date], int]:
    result = db.execute(
        """SELECT restaurant, date, COUNT(*) AS n FROM appearances
           WHERE gone_at IS NULL AND date BETWEEN ? AND ?
           GROUP BY restaurant, date""",
        (first.isoformat(), last.isoformat()),
    )
    return {(row["restaurant"], date.fromisoformat(row["date"])): row["n"] for row in result}


def _alert_list(
    db: sqlite3.Connection, restaurants: list[Restaurant], now: datetime, last_visit: datetime | None
) -> list[AlertCard]:
    """Every Alert of the last 15 days, newest first; unseen = created after `last_visit` (all if None)."""
    by_name = {r.short_name: r for r in restaurants}
    alerts = db.execute(
        "SELECT id, created_at FROM alerts WHERE created_at >= ? ORDER BY created_at DESC",
        (to_db(now - timedelta(days=ALERT_LIST_DAYS)),),
    ).fetchall()
    cards = []
    for alert in alerts:
        created_at = from_db(alert["created_at"])
        cards.append(
            AlertCard(
                created_at=created_at,
                slots=_alert_slots(db, alert["id"], by_name),
                is_unseen=last_visit is None or created_at > last_visit,
            )
        )
    return cards


def _alert_slots(
    db: sqlite3.Connection, alert_id: int, by_name: dict[str, Restaurant]
) -> list[AlertSlot]:
    result = db.execute(
        """SELECT a.restaurant, a.date, a.seating_time, a.party_size, a.gone_at
           FROM alert_appearances aa JOIN appearances a ON a.id = aa.appearance_id
           WHERE aa.alert_id = ?
           ORDER BY a.date, a.seating_time, a.restaurant, a.party_size""",
        (alert_id,),
    )
    slots = []
    for row in result:
        restaurant = by_name.get(row["restaurant"])
        day = date.fromisoformat(row["date"])
        slots.append(
            AlertSlot(
                short_name=row["restaurant"],
                name=restaurant.name if restaurant else row["restaurant"],
                day=day,
                seating_time=time.fromisoformat(row["seating_time"]),
                party_size=row["party_size"],
                is_open=row["gone_at"] is None,
                book_url=_book_url(restaurant, day, row["party_size"]) if restaurant else None,
            )
        )
    return slots


def _book_url(restaurant: Restaurant, day: date, party_size: int) -> str:
    """Resy booking link for the date and party size; the user taps the time (SPEC §6).

    Stand-in until #27's Resy reader owns the booking link builder.
    """
    return (
        f"https://resy.com/link?venue_id={restaurant.resy_venue_id}"
        f"&date={day.isoformat()}&seats={party_size}"
    )
