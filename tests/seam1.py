"""Seam 1 test harness (#25): run Checks, then read the Page view.

Only Resy and the clock are faked. The SQLite database is real (a throwaway
file per test). Tests assert on the Page view only, never on tables.

    def test_something(tracker):
        t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 10))
        t.resy.open("le-bernardin", date(2026, 12, 20), "19:00", party_size=2)
        t.check()
        page = t.page()
        assert counts(page, "le-bernardin")[6] == 1
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

from nyc_michelin import store
from nyc_michelin.checker import run_check
from nyc_michelin.page import PageView, build_page
from nyc_michelin.restaurants import Restaurant
from nyc_michelin.resy import ReadFailed
from nyc_michelin.resy_access import ResyAccess

NY = ZoneInfo("America/New_York")


def ny(year: int, month: int, day: int, hour: int = 0, minute: int = 0) -> datetime:
    """A New York wall-clock moment."""
    return datetime(year, month, day, hour, minute, tzinfo=NY)


_next_venue_id = iter(range(1000, 10**6))


def restaurant(
    short_name: str,
    stars: int = 1,
    platform: str = "resy",
    name: str | None = None,
    address: str = "1 Test St., New York, NY 10001",
    cuisine: str = "Contemporary",
    booking_url: str | None = None,
    phone: str | None = None,
) -> Restaurant:
    """A Tracked Restaurant for a test; Resy ones get a unique venue id."""
    return Restaurant(
        short_name=short_name,
        name=name or short_name.replace("-", " ").title(),
        address=address,
        cuisine=cuisine,
        stars=stars,
        platform=platform,
        resy_venue_id=next(_next_venue_id) if platform == "resy" else None,
        booking_url=booking_url,
        phone=phone,
    )


@dataclass
class FakeResy:
    """A Resy reader whose availability the test controls.

    Implements the `nyc_michelin.resy.ResyReader` interface. Slots are set by
    restaurant short name; `requests` logs every call (for schedule tests only).
    """

    restaurants: list[Restaurant]
    slots: set[tuple[int, date, time, int]] = field(default_factory=set)
    failing: set[int] = field(default_factory=set)
    failing_times: set[tuple[int, date]] = field(default_factory=set)
    failing_all_times: bool = False
    failing_once: set[tuple[int, int]] = field(default_factory=set)  # (venue, party size): next calendar Read
    requests: list[tuple] = field(default_factory=list)
    on_request: Callable[[], None] = lambda: None  # called after each request: lets it take time


    def _venue(self, short_name: str) -> int:
        for r in self.restaurants:
            if r.short_name == short_name:
                return r.resy_venue_id
        raise KeyError(short_name)

    def open(self, short_name: str, day: date, at: str, party_size: int = 2) -> None:
        self.slots.add((self._venue(short_name), day, time.fromisoformat(at), party_size))

    def close(self, short_name: str, day: date, at: str, party_size: int = 2) -> None:
        self.slots.discard((self._venue(short_name), day, time.fromisoformat(at), party_size))

    def fail(self, short_name: str) -> None:
        self.failing.add(self._venue(short_name))

    def recover(self, short_name: str) -> None:
        self.failing.discard(self._venue(short_name))
        self.failing_times = {(v, d) for (v, d) in self.failing_times if v != self._venue(short_name)}

    def fail_times(self, short_name: str, day: date) -> None:
        """Make only that date's times Reads fail (both party sizes); the calendar still works."""
        self.failing_times.add((self._venue(short_name), day))

    def block_times(self) -> None:
        """Refuse every times Read, at every restaurant, while calendars still work."""
        self.failing_all_times = True

    def unblock_times(self) -> None:
        self.failing_all_times = False

    def fail_calendar_once(self, short_name: str, party_size: int = 2) -> None:
        """Make only the next calendar Read for that party size fail, like a single timeout."""
        self.failing_once.add((self._venue(short_name), party_size))

    # --- ResyReader interface ---

    def read_calendar(self, venue_id: int, party_size: int, start: date, end: date) -> set[date]:
        self.requests.append(("calendar", venue_id, party_size, start, end))
        self.on_request()
        if venue_id in self.failing:
            raise ReadFailed("fake Resy: restaurant failing")
        if (venue_id, party_size) in self.failing_once:
            self.failing_once.discard((venue_id, party_size))
            raise ReadFailed("fake Resy: one failed request")
        return {
            d for (v, d, _, p) in self.slots if v == venue_id and p == party_size and start <= d <= end
        }

    def read_times(self, venue_id: int, day: date, party_size: int) -> list[time]:
        self.requests.append(("times", venue_id, day, party_size))
        self.on_request()
        if self.failing_all_times or venue_id in self.failing or (venue_id, day) in self.failing_times:
            raise ReadFailed("fake Resy: restaurant failing")
        return sorted(t for (v, d, t, p) in self.slots if v == venue_id and d == day and p == party_size)


class Tracker:
    """The whole tracker under test: restaurant list, fake Resy, fake clock, real SQLite.

    The clock stands still unless the test moves it (`advance`), or makes each
    Resy request take time (`each_request_takes`), so a Check can run long.
    """

    def __init__(self, db_path: Path, restaurants: list[Restaurant], now: datetime):
        self.db_path = db_path
        self.restaurants = list(restaurants)
        self.now = now
        self.request_takes = timedelta(0)
        self.resy = FakeResy(self.restaurants, on_request=self._request_took)
        # Resy access as in production (budget, block guard, spacing), but the spacing never really waits.
        self.access = ResyAccess(self.resy, sleep=lambda _: None)

    def _request_took(self) -> None:
        self.now += self.request_takes

    def each_request_takes(self, minutes: float = 0, seconds: float = 0) -> None:
        """From now on, every Resy request moves the clock on by this much."""
        self.request_takes = timedelta(minutes=minutes, seconds=seconds)

    def check(self) -> None:
        """Run one Check on the fake clock (it moves only if requests take time)."""
        with store.connect(self.db_path) as db:
            run_check(db, self.restaurants, self.access, lambda: self.now)

    def remove(self, short_name: str) -> None:
        """Take a restaurant off the list, as an edit of restaurants.yaml plus a restart would."""
        self.restaurants = [r for r in self.restaurants if r.short_name != short_name]

    def advance(self, minutes: int = 0, hours: int = 0, days: int = 0) -> None:
        self.now += timedelta(minutes=minutes, hours=hours, days=days)

    def page(self, **options) -> PageView:
        """The Page view as the browser would get it now."""
        with store.connect(self.db_path) as db:
            return build_page(db, self.restaurants, self.now, **options)

    def reason(self, short_name: str, day: date, at: str, party_size: int = 2) -> str:
        """The stored alert decision reason of the slot's latest Appearance.

        The reason is a storage fact the page doesn't show (SPEC §7.9 rule 2),
        so this is the one allowed look at storage, like the request log.
        """
        with store.connect(self.db_path) as db:
            found = db.execute(
                """SELECT reason FROM appearances
                   WHERE restaurant = ? AND date = ? AND seating_time = ? AND party_size = ?
                   ORDER BY id DESC LIMIT 1""",
                (short_name, day.isoformat(), at, party_size),
            ).fetchone()
        assert found is not None, f"no Appearance of {short_name} {day} {at} for {party_size}"
        return found["reason"]

    def oldest(self, kind: str) -> datetime | None:
        """The oldest stored moment of 'appearance' (last seen), 'read' (time) or 'alert'
        (created), None if none are kept.

        Retention is a storage fact the page doesn't show (SPEC §7.9 rule 6; the
        page lists only 15 days of Alerts), so, like `reason`, this is a
        deliberate, documented look at storage.
        """
        column = {
            "appearance": "MIN(last_seen) FROM appearances",
            "read": "MIN(at) FROM reads",
            "alert": "MIN(created_at) FROM alerts",
        }[kind]
        with store.connect(self.db_path) as db:
            found = db.execute(f"SELECT {column}").fetchone()[0]
        return store.from_db(found).astimezone(NY) if found else None


def counts(page: PageView, short_name: str) -> list[int]:
    """The Board row's per-day Open Slot counts, in column order."""
    return [cell.count for cell in row(page, short_name).cells]


def row(page: PageView, short_name: str):
    for board_row in page.rows:
        if board_row.short_name == short_name:
            return board_row
    raise AssertionError(f"{short_name} has no Board row; rows: {[r.short_name for r in page.rows]}")


def slots(card) -> list[tuple[str, date, str, int]]:
    """An Alert card's New Slots as (short name, date, 'HH:MM', party size)."""
    return [(s.short_name, s.day, s.seating_time.strftime("%H:%M"), s.party_size) for s in card.slots]
