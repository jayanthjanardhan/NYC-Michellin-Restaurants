"""The Resy reader seam.

The Checker core talks to Resy only through `ResyReader`. Tests pass a fake
(tests/seam1.py `FakeResy`); production passes the real HTTP reader (#27).

Contract: a method either returns what Resy says or raises `ReadFailed`.
Errors, HTTP 403/429, timeouts and unexpected shapes are `ReadFailed`,
never an empty answer. An empty answer means Resy really shows nothing.
"""

from __future__ import annotations

from datetime import date, time
from typing import Protocol


class ReadFailed(Exception):
    """One Read failed; its message is the error text for the Read log."""


class ResyReader(Protocol):
    def read_calendar(self, venue_id: int, party_size: int, start: date, end: date) -> set[date]:
        """Dates from `start` to `end` (inclusive) that Resy marks available for this party size."""
        ...

    def read_times(self, venue_id: int, day: date, party_size: int) -> list[time]:
        """Seating times open on `day` for this party size, as New York wall-clock times."""
        ...
