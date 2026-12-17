"""The scheduler: runs a Check every 5 minutes inside the app process (SPEC §7.3).

Thin wiring around the Checker core:

- `SpacedReader` wraps a Resy reader so requests go out 1-2 s apart.
- `run_checks` runs Checks one after another, starting one every 5 minutes;
  a Check that overruns delays the next, so two Checks never overlap.
- `start_scheduler` runs that loop on a daemon thread next to the web server.

Clocks and waits are injectable so tests never really sleep.
"""

from __future__ import annotations

import logging
import random
import threading
import time
from collections.abc import Callable
from datetime import date, datetime
from pathlib import Path

from . import store
from .checker import run_check
from .restaurants import Restaurant
from .resy import ResyReader

CHECK_EVERY = 5 * 60.0  # seconds between Check starts
MIN_GAP, MAX_GAP = 1.0, 2.0  # seconds between Resy requests

log = logging.getLogger(__name__)


class SpacedReader:
    """A Resy reader that spaces its requests `gap()` seconds apart (1-2 s by default).

    Time already passed since the previous request counts toward the gap.
    """

    def __init__(
        self,
        reader: ResyReader,
        *,
        clock: Callable[[], float] = time.monotonic,
        sleep: Callable[[float], None] = time.sleep,
        gap: Callable[[], float] = lambda: random.uniform(MIN_GAP, MAX_GAP),
    ):
        self._reader = reader
        self._clock = clock
        self._sleep = sleep
        self._gap = gap
        self._last: float | None = None

    def _space(self) -> None:
        if self._last is not None:
            remaining = self._last + self._gap() - self._clock()
            if remaining > 0:
                self._sleep(remaining)
        self._last = self._clock()

    def read_calendar(self, venue_id: int, party_size: int, start: date, end: date) -> set[date]:
        self._space()
        return self._reader.read_calendar(venue_id, party_size, start, end)

    def read_times(self, venue_id: int, day: date, party_size: int):
        self._space()
        return self._reader.read_times(venue_id, day, party_size)


def run_checks(
    check: Callable[[], None],
    *,
    every: float = CHECK_EVERY,
    clock: Callable[[], float] = time.monotonic,
    wait: Callable[[float], None] = time.sleep,
    keep_going: Callable[[], bool] = lambda: True,
) -> None:
    """Run `check` now and then every `every` seconds, one at a time.

    A Check that raises is logged and the schedule goes on. A Check is one
    database transaction, so a Check that raises records nothing, not even its
    Reads; the page's status line shows the staleness.
    """
    while keep_going():
        started = clock()
        try:
            check()
        except Exception:
            log.exception("Check failed")
        if not keep_going():
            return
        remaining = started + every - clock()
        if remaining > 0:
            wait(remaining)


def start_scheduler(
    db_path: str | Path,
    restaurants: list[Restaurant],
    reader: ResyReader,
    clock: Callable[[], datetime],
    stop: threading.Event | None = None,
) -> threading.Thread:
    """Start the 5-minute Check loop on a daemon thread; set `stop` to end it.

    `reader` is used as given: wrap a real reader in `SpacedReader`.
    """
    stop = stop or threading.Event()

    def check() -> None:
        now = clock()
        log.info("Check started at %s", now.isoformat(timespec="seconds"))
        with store.connect(db_path) as db:
            run_check(db, restaurants, reader, clock)
        log.info("Check finished in %.0f s", (clock() - now).total_seconds())

    thread = threading.Thread(
        target=run_checks,
        kwargs={"check": check, "wait": stop.wait, "keep_going": lambda: not stop.is_set()},
        name="checker",
        daemon=True,
    )
    thread.start()
    return thread
