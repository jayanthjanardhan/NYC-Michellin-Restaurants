"""Resy access: the only way the Checker reaches Resy (#40, ADR 0007).

Every rule about how the tracker talks to Resy lives here, behind one object,
so no caller has to put them together by hand:

- requests go out 1-2 s apart (`MIN_GAP`, `MAX_GAP`);
- a Check sends at most `REQUESTS_PER_CHECK` requests;
- a Check stops calling Resy once Resy keeps refusing (the block guard, ADR 0006).

Only the reader underneath is swappable: production passes `HttpResyReader`,
tests pass a fake. Build one `ResyAccess` at start-up and hand it to the
scheduler; each Check calls `start_check()` for a fresh `CheckSession`.
"""

from __future__ import annotations

import logging
import random
import time
from collections.abc import Callable
from datetime import date
from datetime import time as clock_time
from typing import Literal, Protocol, TypeVar

from .resy import ReadFailed, ResyReader

# The most requests one Check sends to Resy, failed ones included (#40). A
# Check that reads every restaurant used to send 300-350, and a Baseline of
# all of them about 1,300: enough for Resy's bot protection to block the home IP.
REQUESTS_PER_CHECK = 100

MIN_GAP, MAX_GAP = 1.0, 2.0  # seconds between Resy requests

# After this many failed Reads in a row at one restaurant, the rest of that
# restaurant's Reads this Check are skipped: it is broken or Resy is blocking,
# and either way more requests to it won't help. So one restaurant gives at most
# this many failures in a row, and a block that starts partway through one
# can't send it all its remaining dates' requests.
SKIP_RESTAURANT_AFTER_FAILED_READS = 3
# After this many failed Reads in a row, a Check makes no more requests: Resy
# is refusing (blocked), and more requests dig the block deeper. Being more than
# SKIP_RESTAURANT_AFTER_FAILED_READS, the run always spans 2+ restaurants, so
# one broken restaurant (plus a stray failure) never stops the restaurants after it.
BLOCK_AFTER_FAILED_READS = 6

log = logging.getLogger(__name__)

T = TypeVar("T")

ReadKind = Literal["calendar", "times"]


class ResyAccess:
    """The tracker's one connection to Resy. Spacing carries over from one Check to the next."""

    def __init__(
        self,
        reader: ResyReader,
        *,
        budget: int = REQUESTS_PER_CHECK,
        clock: Callable[[], float] = time.monotonic,
        sleep: Callable[[float], None] = time.sleep,
    ):
        """`budget` can be lowered (for tests) but never raised above `REQUESTS_PER_CHECK`.
        `clock` and `sleep` are for tests, so the spacing doesn't really wait."""
        if not 0 < budget <= REQUESTS_PER_CHECK:
            raise ValueError(f"budget must be 1-{REQUESTS_PER_CHECK} requests per Check, not {budget}")
        self._reader = reader
        self._budget = budget
        self._clock = clock
        self._sleep = sleep
        self._last: float | None = None  # when the previous request went out

    def start_check(self) -> CheckSession:
        """A fresh request budget and block guard for one Check."""
        return CheckSession(self._reader, self._spaced, self._budget)

    def _spaced(self, read: Callable[[], T]) -> T:
        """Send one request, at least a gap after the previous one.

        Time already passed since the previous request counts toward the gap.
        """
        if self._last is not None:
            remaining = self._last + random.uniform(MIN_GAP, MAX_GAP) - self._clock()
            if remaining > 0:
                self._sleep(remaining)
        self._last = self._clock()
        return read()


class _Spacer(Protocol):
    def __call__(self, read: Callable[[], T]) -> T: ...


class _FailedRun:
    """Failed Reads in a row, where a working calendar doesn't hide refused times.

    Resy can refuse every times request and still answer calendars (seen live on
    2026-12-28). So a good times Read ends the run, but a good calendar Read
    only takes back the failed calendar Reads.
    """

    def __init__(self) -> None:
        self._calendar = 0
        self._times = 0

    @property
    def length(self) -> int:
        return self._calendar + self._times

    def failed(self, kind: ReadKind) -> None:
        if kind == "calendar":
            self._calendar += 1
        else:
            self._times += 1

    def succeeded(self, kind: ReadKind) -> None:
        self._calendar = 0
        if kind == "times":
            self._times = 0


class CheckSession:
    """One Check's reads from Resy. Same methods as `ResyReader`, plus what is left to spend.

    Each method returns what Resy says or raises `ReadFailed`. It also raises
    `ReadFailed`, without sending a request, once the budget is spent or Resy
    keeps refusing; failed Reads change nothing (SPEC §7.2 rule 3), and the
    next Check tries again.
    """

    def __init__(self, reader: ResyReader, spaced: _Spacer, budget: int):
        self._reader = reader
        self._spaced = spaced
        self._budget = budget
        self._sent = 0
        self._failed = _FailedRun()
        self._venue: int | None = None  # the restaurant being read
        self._venue_failed = _FailedRun()

    @property
    def sent(self) -> int:
        """Requests this Check has sent, failed ones included."""
        return self._sent

    @property
    def remaining(self) -> int:
        """Requests this Check may still send."""
        return self._budget - self._sent

    @property
    def blocked(self) -> bool:
        """Whether this Check has stopped calling Resy because Resy keeps refusing."""
        return self._failed.length >= BLOCK_AFTER_FAILED_READS

    def read_calendar(self, venue_id: int, party_size: int, start: date, end: date) -> set[date]:
        return self._read("calendar", venue_id, lambda: self._reader.read_calendar(venue_id, party_size, start, end))

    def read_times(self, venue_id: int, day: date, party_size: int) -> list[clock_time]:
        return self._read("times", venue_id, lambda: self._reader.read_times(venue_id, day, party_size))

    def _read(self, kind: ReadKind, venue_id: int, read: Callable[[], T]) -> T:
        if self.blocked:
            raise ReadFailed(f"not read: Resy refused {BLOCK_AFTER_FAILED_READS} requests in a row")
        if venue_id != self._venue:
            self._venue, self._venue_failed = venue_id, _FailedRun()
        if self._venue_failed.length >= SKIP_RESTAURANT_AFTER_FAILED_READS:
            raise ReadFailed(f"not read: this restaurant's last {SKIP_RESTAURANT_AFTER_FAILED_READS} Reads failed")
        if self.remaining <= 0:
            raise ReadFailed("not read: this Check's request budget is spent")
        self._sent += 1
        try:
            result = self._spaced(read)
        except ReadFailed:
            self._failed.failed(kind)
            self._venue_failed.failed(kind)
            if self.blocked:
                log.warning("Resy refused %d requests in a row: no more requests this Check", BLOCK_AFTER_FAILED_READS)
            raise
        self._failed.succeeded(kind)
        self._venue_failed.succeeded(kind)
        return result
