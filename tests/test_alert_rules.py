"""Alert rules: Alert Window, Preferred Seating, too soon, decided once (#25 tests 9-20).

Monday 2026-12-14 is "today" unless a test says otherwise. Fri 12-18, Sat 12-19, Sun 12-20.
"""

from datetime import date, time

import pytest
from seam1 import counts, ny, restaurant, slots

from nyc_michelin.checker import AlertDecision, decide_alert


def test_today_and_today_plus_13_alert_but_today_plus_14_does_not_and_is_still_tracked(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 10, 0))
    t.check()  # Baseline: nothing open

    t.advance(minutes=5)
    t.resy.open("le-bernardin", date(2026, 12, 14), "19:00")
    t.resy.open("le-bernardin", date(2026, 12, 27), "19:00")
    t.resy.open("le-bernardin", date(2026, 12, 28), "19:00")
    t.check()

    [card] = t.page().alert_cards
    assert slots(card) == [
        ("le-bernardin", date(2026, 12, 14), "19:00", 2),
        ("le-bernardin", date(2026, 12, 27), "19:00", 2),
    ]

    # Next day, today + 14 has rolled onto the Board's first page: it is shown, still not alerted.
    t.advance(days=1)
    t.check()
    page = t.page()
    assert page.days[-1] == date(2026, 12, 28)
    assert counts(page, "le-bernardin")[-1] == 1
    assert len(page.alert_cards) == 1


def test_a_check_at_11_30_pm_new_york_time_uses_the_new_york_date(tracker):
    # 11:30 pm Mon 12-14 in New York is already Tue 12-15 in UTC.
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 23, 0))
    t.check()

    t.advance(minutes=30)
    t.resy.open("le-bernardin", date(2026, 12, 27), "19:00")  # NY today + 13: alerts
    t.resy.open("le-bernardin", date(2026, 12, 28), "19:00")  # NY today + 14 (UTC today + 13): doesn't
    t.check()
    page = t.page()

    assert page.days[0] == date(2026, 12, 14)
    [card] = page.alert_cards
    assert slots(card) == [("le-bernardin", date(2026, 12, 27), "19:00", 2)]


def test_on_a_weekday_5_pm_and_8_pm_alert_but_4_45_pm_and_8_15_pm_do_not(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 10, 0))
    t.check()

    t.advance(minutes=5)
    for at in ("16:45", "17:00", "20:00", "20:15"):
        t.resy.open("le-bernardin", date(2026, 12, 16), at)  # Wednesday
    t.check()

    [card] = t.page().alert_cards
    assert slots(card) == [
        ("le-bernardin", date(2026, 12, 16), "17:00", 2),
        ("le-bernardin", date(2026, 12, 16), "20:00", 2),
    ]


def test_on_saturday_and_sunday_12_00_and_3_00_pm_alert_but_11_45_am_and_3_15_pm_do_not(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 10, 0))
    t.check()

    t.advance(minutes=5)
    for day in (date(2026, 12, 19), date(2026, 12, 20)):  # Saturday, Sunday
        for at in ("11:45", "12:00", "15:00", "15:15"):
            t.resy.open("le-bernardin", day, at)
    t.check()

    [card] = t.page().alert_cards
    assert slots(card) == [
        ("le-bernardin", date(2026, 12, 19), "12:00", 2),
        ("le-bernardin", date(2026, 12, 19), "15:00", 2),
        ("le-bernardin", date(2026, 12, 20), "12:00", 2),
        ("le-bernardin", date(2026, 12, 20), "15:00", 2),
    ]


def test_friday_at_1_pm_does_not_alert(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 10, 0))
    t.check()

    t.advance(minutes=5)
    t.resy.open("le-bernardin", date(2026, 12, 18), "13:00")  # Friday
    t.check()

    assert t.page().alert_cards == []


def test_every_suppressed_slot_still_shows_on_the_board(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 10, 0))
    t.check()

    t.advance(minutes=5)
    for at in ("16:45", "20:15"):
        t.resy.open("le-bernardin", date(2026, 12, 16), at)  # Wednesday, outside dinner
    for at in ("11:45", "15:15"):
        t.resy.open("le-bernardin", date(2026, 12, 19), at)  # Saturday, outside lunch and dinner
    t.resy.open("le-bernardin", date(2026, 12, 18), "13:00")  # Friday lunch
    t.resy.open("le-bernardin", date(2026, 12, 28), "19:00")  # today + 14
    t.check()
    page = t.page()

    assert page.alert_cards == []
    assert counts(page, "le-bernardin")[2] == 2
    assert counts(page, "le-bernardin")[4] == 1
    assert counts(page, "le-bernardin")[5] == 2


def test_a_slot_59_minutes_away_does_not_alert_but_one_exactly_60_minutes_away_does(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 18, 1))
    t.check()

    t.advance(minutes=1)  # 6:02 pm
    t.resy.open("le-bernardin", date(2026, 12, 14), "19:01")  # 59 min away
    t.resy.open("le-bernardin", date(2026, 12, 14), "19:02")  # exactly 60 min away
    t.check()
    page = t.page()

    [card] = page.alert_cards
    assert slots(card) == [("le-bernardin", date(2026, 12, 14), "19:02", 2)]
    assert counts(page, "le-bernardin")[0] == 2


def test_a_slot_already_past_does_not_alert_and_still_shows_on_the_board(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 19, 0))
    t.check()

    t.advance(minutes=30)
    t.resy.open("le-bernardin", date(2026, 12, 14), "19:00")  # started 30 min ago
    t.check()
    page = t.page()

    assert page.alert_cards == []
    assert counts(page, "le-bernardin")[0] == 1


def test_too_soon_and_the_alert_time_use_when_the_slot_was_read_not_when_the_check_started(tracker):
    t = tracker([restaurant("slow", stars=1), restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 16, 0))
    for days in range(15):  # 15 dates x 2 party sizes the slow restaurant's Reads go through first
        for party_size in (2, 3):
            t.resy.open("slow", date(2026, 12, 14 + days), "21:30", party_size=party_size)
    t.each_request_takes(minutes=1)
    t.check()  # Baseline, 16:00 to 16:34
    last_visit = t.now

    t.now = ny(2026, 12, 14, 16, 40)
    t.resy.open("le-bernardin", date(2026, 12, 14), "18:00")  # 80 min after the Check starts
    t.resy.open("le-bernardin", date(2026, 12, 18), "19:00")
    # slow: 2 calendars + 30 times, 16:40 to 17:12; then le-bernardin's calendar (17:13),
    # today's times (17:14: 18:00 is 46 min away) and 12-18's times (17:15).
    t.check()

    [card] = t.page(last_visit=last_visit).alert_cards
    assert slots(card) == [("le-bernardin", date(2026, 12, 18), "19:00", 2)]
    assert card.created_at == ny(2026, 12, 14, 17, 15)
    assert t.reason("le-bernardin", date(2026, 12, 14), "18:00") == "starts-within-1-hour"


def test_a_slot_suppressed_as_too_soon_never_alerts_on_later_checks(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 18, 30))
    t.check()

    t.advance(minutes=5)
    t.resy.open("le-bernardin", date(2026, 12, 14), "19:00")  # 25 min away
    t.check()
    t.advance(minutes=5)
    t.check()
    t.advance(minutes=5)
    t.check()

    assert t.page().alert_cards == []


def test_at_midnight_the_date_that_rolls_into_the_alert_window_does_not_alert_for_its_existing_slots(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 23, 50))
    t.check()

    t.advance(minutes=5)
    t.resy.open("le-bernardin", date(2026, 12, 28), "19:00")  # today + 14: a New Slot, suppressed
    t.check()

    t.advance(minutes=10)  # 12:05 am Tue 12-15: 12-28 is now today + 13
    t.check()
    page = t.page()

    assert page.alert_cards == []
    assert counts(page, "le-bernardin")[13] == 1


def test_a_slot_that_first_appears_on_that_date_after_midnight_does_alert(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 23, 50))
    t.resy.open("le-bernardin", date(2026, 12, 28), "19:00")
    t.check()

    t.advance(minutes=15)  # 12:05 am Tue 12-15
    t.check()
    t.advance(minutes=5)
    t.resy.open("le-bernardin", date(2026, 12, 28), "18:00")
    t.check()

    [card] = t.page().alert_cards
    assert slots(card) == [("le-bernardin", date(2026, 12, 28), "18:00", 2)]


def test_a_release_drop_inside_the_alert_window_alerts_for_its_preferred_seating_slots(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 10, 0))
    t.check()

    t.advance(minutes=5)
    for at in ("12:00", "13:00", "17:30", "19:00", "20:30"):
        for party_size in (2, 3):
            t.resy.open("le-bernardin", date(2026, 12, 26), at, party_size=party_size)  # Saturday
    t.resy.open("le-bernardin", date(2026, 12, 28), "19:00")  # beyond the Alert Window
    t.check()
    page = t.page()

    [card] = page.alert_cards
    assert slots(card) == [
        ("le-bernardin", date(2026, 12, 26), at, party_size)
        for at in ("12:00", "13:00", "17:30", "19:00")
        for party_size in (2, 3)
    ]
    assert counts(page, "le-bernardin")[12] == 10


# The reason is stored on the Appearance but not shown on the page, so it is
# checked at the alert decision itself.
@pytest.mark.parametrize(
    ("day", "at", "reason"),
    [
        (date(2026, 12, 16), "19:00", "alerted"),
        (date(2026, 12, 28), "19:00", "outside-alert-window"),
        (date(2026, 12, 16), "13:00", "outside-preferred-seating"),
        (date(2026, 12, 14), "17:30", "starts-within-1-hour"),
    ],
)
def test_each_alert_decision_carries_its_reason(day, at, reason):
    now = ny(2026, 12, 14, 17, 0)
    decision = decide_alert((day, time.fromisoformat(at), 2), now, is_baseline=False)
    assert decision.reason == reason
    assert decision.alerted == (reason == "alerted")


def test_a_baseline_slot_is_not_alerted_with_reason_baseline():
    decision = decide_alert((date(2026, 12, 16), time(19, 0), 2), ny(2026, 12, 14, 10, 0), is_baseline=True)
    assert decision == AlertDecision(False, "baseline")
