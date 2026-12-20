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

    # The next Checks within the hour read the calendars and Alert Window times only.
    for minutes in range(5, 60, 5):
        t.advance(minutes=5)
        later = _requests_of_one_check(t)
        assert sum(1 for r in later if r[0] == "calendar") == 2, minutes
        assert _times_dates(later) == {(INSIDE, 2), (INSIDE, 3)}, minutes

    # An hour after the last full read, the later dates' times are read again.
    t.advance(minutes=5)
    assert _times_dates(_requests_of_one_check(t)) == {(INSIDE, 2), (INSIDE, 3), (BEYOND, 2)}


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

    # Two hours of normal Checks: later times are read only at 11:00 and 12:00.
    for _ in range(23):
        t.advance(minutes=5)
        t.check()
    t.resy.open("le-bernardin", INSIDE, "19:00")
    t.resy.open("le-bernardin", BEYOND, "20:00")
    t.advance(minutes=5)  # 12:00: a Check that reads later times too
    t.check()

    [card] = t.page().alert_cards
    assert slots(card) == [("le-bernardin", INSIDE, "19:00", 2)]
    assert t.reason("le-bernardin", BEYOND, "20:00") == "outside-alert-window"
