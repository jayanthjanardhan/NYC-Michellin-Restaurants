"""Checking schedule (#34): what each Check reads, and how often (SPEC §7.3).

The schedule is asserted on the fake Resy's request log, the one allowed look
at an outside boundary (#25 test 41).
"""

from datetime import date

from seam1 import counts, ny, restaurant, slots

INSIDE = date(2026, 12, 20)  # inside the Alert Window (today 2026-12-14 .. 2026-12-27)
BEYOND = date(2027, 1, 20)  # beyond it, inside the Tracking Window


def _requests_of_one_check(t):
    t.resy.requests.clear()
    t.check()
    return t.resy.requests


def _times_dates(requests):
    return {(day, party_size) for kind, _, day, party_size in (r for r in requests if r[0] == "times")}


def test_a_check_reads_both_calendars_and_alert_window_times_and_later_times_only_hourly(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 10, 0))
    venue = t.restaurants[0].resy_venue_id
    t.resy.open("le-bernardin", INSIDE, "19:00", party_size=2)
    t.resy.open("le-bernardin", INSIDE, "19:00", party_size=3)
    t.resy.open("le-bernardin", BEYOND, "19:00", party_size=2)

    first = _requests_of_one_check(t)
    calendars = [(r[2], r[3], r[4]) for r in first if r[0] == "calendar"]
    assert sorted(calendars) == [(2, date(2026, 12, 14), date(2027, 3, 13)), (3, date(2026, 12, 14), date(2027, 3, 13))]
    assert _times_dates(first) == {(INSIDE, 2), (INSIDE, 3), (BEYOND, 2)}
    assert all(r[1] == venue for r in first)

    # Every later Check reads the calendars and the Alert Window's times; the
    # later date's times are read once in each hour of Checks.
    for hour in range(2):
        later_reads = 0
        for _ in range(12):
            t.advance(minutes=5)
            later = _requests_of_one_check(t)
            assert sum(1 for r in later if r[0] == "calendar") == 2, t.now
            assert {(INSIDE, 2), (INSIDE, 3)} <= _times_dates(later), t.now
            later_reads += (BEYOND, 2) in _times_dates(later)
        assert later_reads == 1, hour


def _board_count_two_days_on(t, short_name):
    """Day 16's Open Slot count: look at the Board from two days later (no Check), then come back."""
    t.advance(days=2)
    count = counts(t.page(), short_name)[13]
    t.advance(days=-2)
    return count


def test_a_later_slot_stays_open_between_hourly_reads_and_is_noticed_gone_within_the_hour(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 10, 0))
    day = date(2026, 12, 29)  # beyond the Alert Window
    t.resy.open("le-bernardin", day, "19:00")
    t.resy.open("le-bernardin", day, "20:00")
    t.check()

    t.advance(minutes=5)
    t.resy.close("le-bernardin", day, "19:00")  # the date stays available
    t.check()
    assert _board_count_two_days_on(t, "le-bernardin") == 2

    for _ in range(11):
        t.advance(minutes=5)
        t.check()
    assert _board_count_two_days_on(t, "le-bernardin") == 1


def test_the_date_that_rolls_into_the_alert_window_at_midnight_is_read_every_check(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 10, 0))
    rolls_in = date(2026, 12, 28)  # today + 14
    t.resy.open("le-bernardin", rolls_in, "19:00")
    t.resy.open("le-bernardin", BEYOND, "19:00")
    t.check()

    t.advance(minutes=5)
    assert _times_dates(_requests_of_one_check(t)) == {(rolls_in, 2)}


def test_hourly_reads_of_later_times_never_cause_a_baseline(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 10, 0))
    t.resy.open("le-bernardin", BEYOND, "19:00")
    t.check()  # Baseline

    # Two hours of normal Checks: later times are read about hourly.
    for _ in range(24):
        t.advance(minutes=5)
        t.check()
    t.resy.open("le-bernardin", INSIDE, "19:00")
    t.resy.open("le-bernardin", BEYOND, "20:00")
    for _ in range(12):  # an hour of Checks: one of them reads the later times
        t.advance(minutes=5)
        t.check()

    [card] = t.page().alert_cards
    assert slots(card) == [("le-bernardin", INSIDE, "19:00", 2)]
    assert t.reason("le-bernardin", BEYOND, "20:00") == "outside-alert-window"


def test_each_restaurants_later_times_are_read_once_an_hour_staggered_across_the_hour(tracker):
    names = ["le-bernardin", "atomix", "crown-shy", "jungsik"]
    t = tracker([restaurant(name, stars=2) for name in names], now=ny(2026, 12, 14, 10, 0))
    venues = {r.resy_venue_id: r.short_name for r in t.restaurants}
    for name in names:
        t.resy.open(name, BEYOND, "19:00")
    t.check()

    later_reads_by_check = []  # per Check from 10:05 to 11:00: who had their later dates read
    for _ in range(12):
        t.advance(minutes=5)
        requests = _requests_of_one_check(t)
        later_reads_by_check.append(
            [venues[r[1]] for r in requests if r[0] == "times" and r[2] == BEYOND]
        )

    read = [name for check in later_reads_by_check for name in check]
    assert sorted(read) == sorted(names)  # each exactly once in the hour
    assert max(len(check) for check in later_reads_by_check) < len(names)  # not all in one Check


def test_later_times_whose_reads_failed_are_read_again_on_the_next_check(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 10, 0))
    t.resy.open("le-bernardin", BEYOND, "19:00")
    t.resy.fail_times("le-bernardin", BEYOND)
    t.check()

    t.advance(minutes=5)
    t.resy.recover("le-bernardin")
    assert (BEYOND, 2) in _times_dates(_requests_of_one_check(t))


def test_later_times_are_read_on_the_next_check_after_a_failed_calendar_read(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 10, 0))
    t.resy.open("le-bernardin", BEYOND, "19:00")
    t.resy.fail("le-bernardin")
    t.check()  # nothing read at all

    t.advance(minutes=5)
    t.resy.recover("le-bernardin")
    assert (BEYOND, 2) in _times_dates(_requests_of_one_check(t))
