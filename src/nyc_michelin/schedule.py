"""The scheduler: runs a Check every 5 minutes inside the app process (SPEC §7.3).

Thin wiring around the Checker core:

- `run_checks` runs Checks one after another, starting one every 5 minutes;
  a Check that overruns delays the next, so two Checks never overlap.
- `start_scheduler` runs that loop on a daemon thread next to the web server.

Clocks and waits are injectable so tests never really sleep. How requests to
Resy are spaced and limited is `resy_access.ResyAccess`'s job.
"""

from __future__ import annotations

import logging
import threading
import time
from collections.abc import Callable
from datetime import datetime
from pathlib import Path

from . import store
from .checker import run_check
from .restaurants import Restaurant
from .resy_access import ResyAccess

CHECK_EVERY = 5 * 60.0  # seconds between Check starts

log = logging.getLogger(__name__)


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
    resy: ResyAccess,
    clock: Callable[[], datetime],
    stop: threading.Event | None = None,
) -> threading.Thread:
    """Start the 5-minute Check loop on a daemon thread; set `stop` to end it."""
    stop = stop or threading.Event()

    def check() -> None:
        now = clock()
        log.info("Check started at %s", now.isoformat(timespec="seconds"))
        with store.connect(db_path) as db:
            run_check(db, restaurants, resy, clock)
        log.info("Check finished in %.0f s", (clock() - now).total_seconds())

    thread = threading.Thread(
        target=run_checks,
        kwargs={"check": check, "wait": stop.wait, "keep_going": lambda: not stop.is_set()},
        name="checker",
        daemon=True,
    )
    thread.start()
    return thread
