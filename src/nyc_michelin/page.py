"""Page view: everything the page displays, built from the database.

`build_page(db, restaurants, now, last_visit=None)` returns a `PageView`.
The web app renders it as HTML; Seam 1 tests assert on it directly.
"""

from __future__ import annotations

import sqlite3
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from urllib.parse import quote

from .restaurants import PLATFORM_NAMES, UNCHECKED_BOOKING_PLATFORMS, Restaurant
from .resy import booking_link
from .store import from_db, to_db
from .windows import ALERT_WINDOW_DAYS, NEW_YORK, TRACKING_WINDOW_DAYS, is_preferred_seating, ny_today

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


# The Alert list: Alerts from the last 15 days (SPEC §2).
ALERT_LIST_DAYS = 15


@dataclass(frozen=True)
class Cell:
    day: date
    times: list[CellTime]  # the cell's detail, by time then party size
    has_unseen_alert: bool  # holds an Open Slot (for the filter) from an unseen Alert: blue outline

    @property
    def count(self) -> int:
        """Open Slots that day for the party-size filter (both sizes combined by default)."""
        return len(self.times)

    @property
    def shade(self) -> int:
        """Shading level by count: 0 (empty), 1, 2, or 3 for three or more slots."""
        return min(self.count, MAX_SHADE)


def maps_link(name: str, address: str) -> str:
    """Google Maps on a restaurant: its name with its address, so Maps lands on the
    restaurant, not just the building (some share one, e.g. Per Se and Masa)."""
    return "https://www.google.com/maps/search/?api=1&query=" + quote(f"{name}, {address}", safe="")


@dataclass(frozen=True)
class BoardRow:
    short_name: str
    name: str
    address: str
    cuisine: str
    stars: int
    cells: list[Cell]


@dataclass(frozen=True)
class OfflineRow:
    """An Offline Restaurant: a grey row at the bottom of the Board, no counts."""

    short_name: str
    name: str
    address: str
    cuisine: str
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
    book_url: str | None  # None if the restaurant is no longer on the list or no longer on Resy


@dataclass(frozen=True)
class AlertCard:
    created_at: datetime
    slots: list[AlertSlot]  # by date, time, restaurant, party size
    is_unseen: bool  # created after the browser's last visit


@dataclass(frozen=True)
class StatusLine:
    resy_checked_at: datetime | None  # last successful Resy Read of a good Check; None if never
    unchecked_platforms: list[str]  # booking sites of Offline Restaurants on the list, e.g. ["Tock"]
    text: str  # e.g. "Resy checked 2 min ago · Tock, SevenRooms not checked"


@dataclass(frozen=True)
class PageView:
    days: list[date]  # the Board's columns: this page's days
    page_offset: int  # 0 = today plus 13 days; each page is 14 days later
    has_previous_page: bool
    has_next_page: bool
    party_size: int | None  # the filter: 2, 3, or None for both
    rows: list[BoardRow]  # one per checked Tracked Restaurant
    offline_rows: list[OfflineRow]  # most stars first, below the checked rows
    alert_cards: list[AlertCard]  # "Since your last visit": the unseen Alerts, newest first
    unseen_alert_count: int
    alert_list: list[AlertCard]  # "Show all Alerts, 15 days": every Alert in the Alert list, newest first
    # What "Mark all seen" stores as the browser's last visit: the newest Alert this page shows
    # (or the moment it was built, if it shows none). Not the build time: a Check writes its
    # Alert as of a Read made before the Check commits, so an Alert committed after the page
    # was built can be older than the build time, and would be marked seen unshown.
    mark_seen_at: datetime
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
        OfflineRow(
            short_name=r.short_name,
            name=r.name,
            address=r.address,
            cuisine=r.cuisine,
            stars=r.stars,
            platform=r.platform,
            booking_url=r.booking_url,
            phone=r.phone,
        )
        for r in by_stars
        if not r.is_checked
    ]
    alert_list = _alert_list(db, restaurants, now, last_visit)
    unseen = [card for card in alert_list if card.is_unseen]
    unseen_slots = {  # still open: a slot that closed and came back is a later Appearance
        (slot.short_name, slot.day, slot.seating_time, slot.party_size)
        for card in unseen
        for slot in card.slots
        if slot.is_open
    }
    rows = [
        BoardRow(
            short_name=r.short_name,
            name=r.name,
            address=r.address,
            cuisine=r.cuisine,
            stars=r.stars,
            cells=[_cell(r, day, open_slots.get((r.short_name, day), []), unseen_slots) for day in days],
        )
        for r in checked
    ]
    return PageView(
        days=days,
        page_offset=page_offset,
        has_previous_page=page_offset > 0,
        has_next_page=page_offset < LAST_PAGE,
        party_size=party_size,
        rows=rows,
        offline_rows=offline_rows,
        alert_cards=unseen,
        unseen_alert_count=len(unseen),
        alert_list=alert_list,
        mark_seen_at=max((card.created_at for card in unseen), default=now).astimezone(NEW_YORK),
        resy_failing=_resy_failing(db),
        status=_status_line(db, restaurants, now),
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


def _cell(
    restaurant: Restaurant,
    day: date,
    slots: list[tuple[time, int]],
    unseen_slots: set[tuple[str, date, time, int]],
) -> Cell:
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
        has_unseen_alert=any((restaurant.short_name, day, at, size) in unseen_slots for at, size in slots),
    )


# Checks that asked for times and got none. Resy can refuse every times request and
# still answer calendars, and then the Open Slots on the page are not up to date.
CHECKS_REFUSED_TIMES = "SELECT check_at FROM reads WHERE kind = 'times' GROUP BY check_at HAVING MAX(ok) = 0"


def _status_line(db: sqlite3.Connection, restaurants: list[Restaurant], now: datetime) -> StatusLine:
    found = db.execute(
        f"SELECT MAX(at) FROM reads WHERE ok = 1 AND check_at NOT IN ({CHECKS_REFUSED_TIMES})"
    ).fetchone()[0]
    checked_at = from_db(found) if found else None
    text = f"Resy checked {_ago(now - checked_at)}" if checked_at else "Resy not checked yet"
    on_list = {r.platform for r in restaurants}
    unchecked = [PLATFORM_NAMES[p] for p in UNCHECKED_BOOKING_PLATFORMS if p in on_list]
    if unchecked:
        text += f" · {', '.join(unchecked)} not checked"
    return StatusLine(checked_at, unchecked, text)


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
    """Whether each of the last 3 Checks that read Resy failed: no successful
    Read, or none of the times it asked for.

    A Check is told apart in the Read log by its start time (`check_at`; each
    Read's own `at` is when it happened). One good Check clears it.
    """
    recent = db.execute(
        f"""SELECT MAX(ok) AND check_at NOT IN ({CHECKS_REFUSED_TIMES}) AS good FROM reads
           GROUP BY check_at ORDER BY check_at DESC LIMIT ?""",
        (FAILED_CHECKS_FOR_BANNER,),
    ).fetchall()
    return len(recent) == FAILED_CHECKS_FOR_BANNER and not any(row["good"] for row in recent)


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
                book_url=(
                    booking_link(restaurant.resy_venue_id, day, row["party_size"])
                    if restaurant and restaurant.is_checked
                    else None
                ),
            )
        )
    return slots

