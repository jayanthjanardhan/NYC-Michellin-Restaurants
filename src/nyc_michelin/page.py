"""Page view: everything the page displays, built from the database.

`build_page(db, restaurants, now, last_visit=None)` returns a `PageView`.
The web app renders it as HTML; Seam 1 tests assert on it directly.
"""

from __future__ import annotations

import sqlite3
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta

from .restaurants import Restaurant
from .resy import booking_link
from .store import from_db, to_db
from .windows import ALERT_WINDOW_DAYS, TRACKING_WINDOW_DAYS, is_preferred_seating, ny_today

# The Board shows 14 days per page (the Alert Window first) through the 90-day
# Tracking Window; the last page is short (days 84-89).
BOARD_PAGE_DAYS = ALERT_WINDOW_DAYS
LAST_PAGE = (TRACKING_WINDOW_DAYS - 1) // BOARD_PAGE_DAYS
MAX_SHADE = 3  # cells with this many Open Slots or more get the darkest shade


@dataclass(frozen=True)
class CellTime:
    """One Open Slot in a cell's detail: a booking-link chip."""

    seating_time: time  # New York wall-clock
    party_size: int
    book_url: str  # Resy on that restaurant, date and party size; the user taps the time
    is_preferred: bool  # Preferred Seating: highlighted


@dataclass(frozen=True)
class Cell:
    day: date
    times: list[CellTime]  # the cell's detail, by time then party size

    @property
    def count(self) -> int:
        """Open Slots that day for the party-size filter (both sizes combined by default)."""
        return len(self.times)

    @property
    def shade(self) -> int:
        """Shading level by count: 0 (empty), 1, 2, or 3 for three or more slots."""
        return min(self.count, MAX_SHADE)


@dataclass(frozen=True)
class BoardRow:
    short_name: str
    name: str
    stars: int
    cells: list[Cell]


@dataclass(frozen=True)
class OfflineRow:
    """An Offline Restaurant: a grey row at the bottom of the Board, no counts."""

    short_name: str
    name: str
    stars: int
    platform: str  # tock, opentable, sevenrooms, phone or unknown
    booking_url: str | None
    phone: str | None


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


# Booking platforms the tracker doesn't read (SPEC §7.4); named on the status line.
UNCHECKED_PLATFORMS = ["Tock", "OpenTable", "SevenRooms"]


@dataclass(frozen=True)
class StatusLine:
    resy_checked_at: datetime | None  # last successful Resy Read; None if never
    unchecked_platforms: list[str]
    text: str  # e.g. "Resy checked 2 min ago · Tock, OpenTable, SevenRooms not checked"


@dataclass(frozen=True)
class PageView:
    days: list[date]  # the Board's columns: this page's days
    page_offset: int  # 0 = today plus 13 days; each page is 14 days later
    has_previous_page: bool
    has_next_page: bool
    party_size: int | None  # the filter: 2, 3, or None for both
    rows: list[BoardRow]  # one per checked Tracked Restaurant
    offline_rows: list[OfflineRow]  # most stars first, below the checked rows
    alert_cards: list[AlertCard]  # "Since your last visit"
    unseen_alert_count: int
    resy_failing: bool  # the red banner: Resy failed for the last 3 Checks
    status: StatusLine  # the header's status line


def build_page(
    db: sqlite3.Connection,
    restaurants: list[Restaurant],
    now: datetime,
    last_visit: datetime | None = None,
    page_offset: int = 0,
    party_size: int | None = None,
) -> PageView:
    page_offset = min(max(page_offset, 0), LAST_PAGE)
    today = ny_today(now)
    first = page_offset * BOARD_PAGE_DAYS
    last = min(first + BOARD_PAGE_DAYS, TRACKING_WINDOW_DAYS)
    days = [today + timedelta(days=i) for i in range(first, last)]
    open_slots = _open_slots(db, days[0], days[-1], party_size)
    by_stars = sorted(restaurants, key=lambda r: -r.stars)
    checked = [r for r in by_stars if r.is_checked]
    offline_rows = [
        OfflineRow(r.short_name, r.name, r.stars, r.platform, r.booking_url, r.phone)
        for r in by_stars
        if not r.is_checked
    ]
    rows = [
        BoardRow(
            short_name=r.short_name,
            name=r.name,
            stars=r.stars,
            cells=[_cell(r, day, open_slots.get((r.short_name, day), [])) for day in days],
        )
        for r in checked
    ]
    cards = _alert_cards(db, restaurants, last_visit)
    return PageView(
        days=days,
        page_offset=page_offset,
        has_previous_page=page_offset > 0,
        has_next_page=page_offset < LAST_PAGE,
        party_size=party_size,
        rows=rows,
        offline_rows=offline_rows,
        alert_cards=cards,
        unseen_alert_count=len(cards),
        resy_failing=_resy_failing(db),
        status=_status_line(db, now),
    )


def _open_slots(
    db: sqlite3.Connection, first: date, last: date, party_size: int | None
) -> dict[tuple[str, date], list[tuple[time, int]]]:
    """Open Slots (seating time, party size) by restaurant and date, sorted."""
    result = db.execute(
        """SELECT restaurant, date, seating_time, party_size FROM appearances
           WHERE gone_at IS NULL AND date BETWEEN ? AND ? AND (? IS NULL OR party_size = ?)
           ORDER BY seating_time, party_size""",
        (first.isoformat(), last.isoformat(), party_size, party_size),
    )
    slots: dict[tuple[str, date], list[tuple[time, int]]] = {}
    for row in result:
        key = (row["restaurant"], date.fromisoformat(row["date"]))
        slots.setdefault(key, []).append((time.fromisoformat(row["seating_time"]), row["party_size"]))
    return slots


def _cell(restaurant: Restaurant, day: date, slots: list[tuple[time, int]]) -> Cell:
    return Cell(
        day=day,
        times=[
            CellTime(
                seating_time=at,
                party_size=size,
                book_url=booking_link(restaurant.resy_venue_id, day, size),
                is_preferred=is_preferred_seating(day, at),
            )
            for at, size in slots
        ],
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


def _alert_cards(
    db: sqlite3.Connection, restaurants: list[Restaurant], last_visit: datetime | None
) -> list[AlertCard]:
    since = to_db(last_visit) if last_visit else ""
    by_name = {r.short_name: r for r in restaurants}
    alerts = db.execute(
        "SELECT id, created_at FROM alerts WHERE created_at > ? ORDER BY created_at DESC", (since,)
    ).fetchall()
    return [
        AlertCard(created_at=from_db(alert["created_at"]), slots=_alert_slots(db, alert["id"], by_name))
        for alert in alerts
    ]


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
                book_url=booking_link(restaurant.resy_venue_id, day, row["party_size"]) if restaurant else None,
            )
        )
    return slots

