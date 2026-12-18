"""A Check stops calling Resy once Resy keeps refusing (blocked by its bot protection).

Seen live on 2026-12-15: after a short burst, Resy answered every request with
an empty HTTP 500. Carrying on only digs the block deeper, so after
BLOCK_AFTER_FAILED_READS failed Reads in a row the Check stops making requests
(and after SKIP_RESTAURANT_AFTER_FAILED_READS at one restaurant, it skips that restaurant);
the restaurants it hasn't reached wait for the next Check, as for the request
budget (ADR 0007), and failed Reads change nothing.
"""

from datetime import date

from seam1 import counts, ny, restaurant

from nyc_michelin.resy_access import BLOCK_AFTER_FAILED_READS

DAY = date(2026, 12, 20)
COL = 6  # DAY's Board column: today is 2026-12-14
NAMES = ["le-bernardin", "daniel", "crown-shy", "corima", "torrisi", "huso"]


def _tracker(tracker):
    t = tracker([restaurant(name, stars=1) for name in NAMES], now=ny(2026, 12, 14, 10, 0))
    for name in NAMES:
        t.resy.open(name, DAY, "19:00")
    t.check()  # Baseline
    return t


def test_a_check_stops_calling_resy_after_repeated_failed_reads(tracker):
    t = _tracker(tracker)
    for name in NAMES:
        t.resy.fail(name)
    t.advance(minutes=5)
    t.resy.requests.clear()

    t.check()

    assert len(t.resy.requests) == BLOCK_AFTER_FAILED_READS
    # Nothing looks gone: every restaurant's slot is still on the Board.
    assert all(counts(t.page(), name)[COL] == 1 for name in NAMES)


def test_one_failing_restaurant_does_not_stop_the_check(tracker):
    t = _tracker(tracker)
    t.resy.fail("le-bernardin")
    t.resy.open("huso", DAY, "19:30")
    t.advance(minutes=5)

    t.check()

    assert counts(t.page(), "huso")[COL] == 2  # the last restaurant was still read


def test_the_count_starts_again_each_check(tracker):
    t = _tracker(tracker)
    for name in NAMES:
        t.resy.fail(name)
    t.advance(minutes=5)
    t.check()
    for name in NAMES:
        t.resy.recover(name)
    t.resy.open("huso", DAY, "19:30")
    t.advance(minutes=5)

    t.check()

    assert counts(t.page(), "huso")[COL] == 2


def test_one_restaurant_whose_times_reads_all_fail_does_not_stop_the_check(tracker):
    t = _tracker(tracker)
    days = [date(2026, 12, 15 + i) for i in range(BLOCK_AFTER_FAILED_READS)]
    for day in days:  # its calendar works; every date's times Read fails
        t.resy.open("le-bernardin", day, "19:00")
        t.resy.fail_times("le-bernardin", day)
    t.resy.open("huso", DAY, "19:30")
    t.advance(minutes=5)

    t.check()

    assert counts(t.page(), "huso")[COL] == 2  # the restaurants after it were still read


def test_a_block_that_starts_inside_a_restaurant_stops_after_the_same_few_requests(tracker):
    t = _tracker(tracker)
    days = [date(2026, 12, 15 + i) for i in range(10)]
    for day in days:  # le-bernardin's calendar works, then Resy blocks: every later request fails
        t.resy.open("le-bernardin", day, "19:00")
        t.resy.open("le-bernardin", day, "19:00", party_size=3)
        t.resy.fail_times("le-bernardin", day)
    for name in NAMES[1:]:
        t.resy.fail(name)
    t.advance(minutes=5)
    t.resy.requests.clear()

    t.check()

    # One calendar Read that worked, then no more than BLOCK_AFTER_FAILED_READS refused requests.
    assert len(t.resy.requests) == 1 + BLOCK_AFTER_FAILED_READS


def test_one_broken_restaurant_and_one_failed_request_do_not_stop_the_check(tracker):
    t = _tracker(tracker)
    for day in [date(2026, 12, 15 + i) for i in range(BLOCK_AFTER_FAILED_READS)]:
        t.resy.open("le-bernardin", day, "19:00")
        t.resy.open("le-bernardin", day, "19:00", party_size=3)  # so its last Reads all fail
        t.resy.fail_times("le-bernardin", day)
    t.resy.fail_calendar_once("daniel")
    t.resy.open("huso", DAY, "19:30")
    t.advance(minutes=5)

    t.check()

    assert counts(t.page(), "huso")[COL] == 2  # the restaurants after them were still read


def test_broken_restaurants_read_first_cannot_stop_every_check_reaching_the_rest(tracker):
    # Never-read restaurants come first, so three broken ones sit together at the front.
    broken = ["broken-1", "broken-2", "broken-3"]
    t = tracker([restaurant(name, stars=1) for name in broken + NAMES], now=ny(2026, 12, 14, 10, 0))
    for name in broken:
        t.resy.fail(name)
    for name in NAMES:
        t.resy.open(name, DAY, "19:00")

    t.check()  # the broken three give BLOCK_AFTER_FAILED_READS failures: no more requests
    t.advance(minutes=5)
    t.check()

    assert all(counts(t.page(), name)[COL] == 1 for name in NAMES)
