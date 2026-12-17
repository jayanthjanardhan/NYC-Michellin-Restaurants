"""The Resy reader seam.

The Checker core talks to Resy only through `ResyReader`. Tests pass a fake
(tests/seam1.py `FakeResy`); production passes `HttpResyReader`.

Contract: a method either returns what Resy says or raises `ReadFailed`.
Errors, HTTP 403/429, timeouts and unexpected shapes are `ReadFailed`,
never an empty answer. An empty answer means Resy really shows nothing.
"""

from __future__ import annotations

from datetime import date, datetime, time
from typing import Protocol

import requests


class ReadFailed(Exception):
    """One Read failed; its message is the error text for the Read log."""


class ResyReader(Protocol):
    def read_calendar(self, venue_id: int, party_size: int, start: date, end: date) -> set[date]:
        """Dates from `start` to `end` (inclusive) that Resy marks available for this party size."""
        ...

    def read_times(self, venue_id: int, day: date, party_size: int) -> list[time]:
        """Seating times open on `day` for this party size, as New York wall-clock times."""
        ...


API_BASE = "https://api.resy.com/"
# The public key resy.com's own JavaScript sends for every anonymous visitor.
# Resy can rotate it: re-read it from the resy.com bundle (search `apiKey:"`).
API_KEY = "VbWk7s3L4KiK5fzlO7JD3Q5EYolJI7n5"
# Header order matters: Resy has answered 500 when Accept precedes Authorization.
HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/131.0 Safari/537.36"
    ),
    "Authorization": f'ResyAPI api_key="{API_KEY}"',
    "X-Origin": "https://resy.com",
    "Origin": "https://resy.com",
    "Referer": "https://resy.com/",
    "Accept": "application/json, text/plain, */*",
    "Cache-Control": "no-cache",
}


def booking_link(venue_id: int, day: date, party_size: int) -> str:
    """Resy's id-only redirect to the venue page on that date and party size.

    No Resy URL pre-selects a time: the user taps it on the page.
    """
    return f"https://resy.com/link?venue_id={venue_id}&date={day.isoformat()}&seats={party_size}"


SHAPE_ERRORS =(KeyError, IndexError, TypeError, ValueError, AttributeError)


class HttpResyReader:
    """The real Resy reader: Resy's private web API, public client key, no login.

    It makes exactly one HTTP request per call; spacing requests 1-2 s apart
    is the caller's job. Responses are parsed and dropped, never stored.
    """

    def __init__(self, session: requests.Session | None = None, timeout: float = 15.0):
        self._session = session or requests.Session()
        self._timeout = timeout

    def read_calendar(self, venue_id: int, party_size: int, start: date, end: date) -> set[date]:
        body = self._get(
            "4/venue/calendar",
            venue_id=venue_id,
            num_seats=party_size,
            start_date=start.isoformat(),
            end_date=end.isoformat(),
        )
        try:
            # Dates past the venue's release horizon (`last_calendar_day`) are
            # simply absent from `scheduled`: not available.
            return {
                date.fromisoformat(day["date"])
                for day in body["scheduled"]
                if day["inventory"]["reservation"] == "available"
            }
        except SHAPE_ERRORS as error:
            raise ReadFailed(f"unexpected calendar response shape: {error!r}") from error

    def read_times(self, venue_id: int, day: date, party_size: int) -> list[time]:
        body = self._get(
            "4/find",
            lat=0,
            long=0,
            day=day.isoformat(),
            party_size=party_size,
            venue_id=venue_id,
        )
        try:
            # A sold-out day is our venue with an empty `slots` list; no entry
            # for our venue at all is not a known shape.
            (slots,) = [v["slots"] for v in body["results"]["venues"] if v["venue"]["id"]["resy"] == venue_id]
            # `date.start` is the venue's wall-clock time ("YYYY-MM-DD HH:MM:SS");
            # every tracked venue is in New York.
            starts = [datetime.strptime(slot["date"]["start"], "%Y-%m-%d %H:%M:%S") for slot in slots]
        except SHAPE_ERRORS as error:
            raise ReadFailed(f"unexpected times response shape: {error!r}") from error
        if any(start.date() != day for start in starts):
            raise ReadFailed(f"times response has slots on a day other than {day.isoformat()}")
        # Two seating types (Dining Room, Bar) at the same time are one Open Slot.
        return sorted({start.time() for start in starts})

    def _get(self, path: str, **params) -> object:
        """GET one API path; any transport, HTTP or JSON problem is `ReadFailed`."""
        try:
            response = self._session.get(API_BASE + path, params=params, headers=HEADERS, timeout=self._timeout)
        except requests.Timeout as error:
            raise ReadFailed(f"timeout after {self._timeout:g}s: {error!r}") from error
        except requests.RequestException as error:
            raise ReadFailed(f"request error: {error!r}") from error
        if response.status_code != 200:
            raise ReadFailed(f"HTTP {response.status_code}: {response.text[:200]}")
        try:
            return response.json()
        except ValueError as error:
            raise ReadFailed(f"response is not JSON: {response.text[:200]!r}") from error
