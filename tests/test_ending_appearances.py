"""Closing slots, failed Reads and reappearing slots (#25 tests 21, 22, 27, 28, 37)."""

from datetime import date

from seam1 import counts, ny, restaurant, slots


def test_a_slot_that_closes_disappears_from_the_board(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 10, 0))
    t.resy.open("le-bernardin", date(2026, 12, 18), "19:00", party_size=2)
    t.resy.open("le-bernardin", date(2026, 12, 18), "20:00", party_size=2)
    t.resy.open("le-bernardin", date(2026, 12, 20), "19:00", party_size=3)
    t.check()
    assert counts(t.page(), "le-bernardin")[4] == 2
    assert counts(t.page(), "le-bernardin")[6] == 1

    t.advance(minutes=5)
    t.resy.close("le-bernardin", date(2026, 12, 18), "19:00", party_size=2)  # date still available
    t.resy.close("le-bernardin", date(2026, 12, 20), "19:00", party_size=3)  # whole date gone
    t.check()

    assert counts(t.page(), "le-bernardin")[4] == 1
    assert counts(t.page(), "le-bernardin")[6] == 0


def test_when_a_whole_restaurant_fails_its_slots_stay_open_and_nothing_alerts(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 10, 0))
    t.resy.open("le-bernardin", date(2026, 12, 18), "19:00", party_size=2)
    t.resy.open("le-bernardin", date(2026, 12, 20), "19:00", party_size=3)
    t.check()  # Baseline

    t.advance(minutes=5)
    t.resy.fail("le-bernardin")
    t.check()
    page = t.page()
    assert counts(page, "le-bernardin")[4] == 1
    assert counts(page, "le-bernardin")[6] == 1

    t.advance(minutes=5)
    t.resy.recover("le-bernardin")
    t.check()  # the same slots again: not new
    page = t.page()
    assert counts(page, "le-bernardin")[4] == 1
    assert counts(page, "le-bernardin")[6] == 1
    assert page.unseen_alert_count == 0


def test_when_one_dates_times_fail_only_that_date_is_unchanged(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 10, 0))
    t.resy.open("le-bernardin", date(2026, 12, 18), "19:00", party_size=2)
    t.resy.open("le-bernardin", date(2026, 12, 18), "20:00", party_size=2)
    t.resy.open("le-bernardin", date(2026, 12, 20), "19:00", party_size=2)
    t.resy.open("le-bernardin", date(2026, 12, 20), "20:00", party_size=2)
    t.check()  # Baseline

    t.advance(minutes=5)
    t.resy.fail_times("le-bernardin", date(2026, 12, 18))
    for day in (date(2026, 12, 18), date(2026, 12, 20)):
        t.resy.close("le-bernardin", day, "19:00", party_size=2)
    t.check()
    page = t.page()
    assert counts(page, "le-bernardin")[4] == 2  # times failed: unchanged
    assert counts(page, "le-bernardin")[6] == 1  # read fine: the closed slot is gone

    t.advance(minutes=5)
    t.resy.recover("le-bernardin")
    t.resy.open("le-bernardin", date(2026, 12, 18), "19:00", party_size=2)  # still the same Appearance
    t.check()
    page = t.page()
    assert counts(page, "le-bernardin")[4] == 2
    assert page.unseen_alert_count == 0


def _close_then_reopen_after(t, minutes_gone: int) -> None:
    """A Preferred Seating slot in the Alert Window: seen, gone, then back `minutes_gone` later."""
    t.check()  # Baseline: nothing open
    t.advance(minutes=5)
    t.resy.open("le-bernardin", date(2026, 12, 18), "19:00", party_size=2)
    t.check()  # alerts
    t.advance(minutes=5)
    t.resy.close("le-bernardin", date(2026, 12, 18), "19:00", party_size=2)
    t.check()  # gone at this time
    for _ in range((minutes_gone - 1) // 5):  # the checker keeps running while it's gone
        t.advance(minutes=5)
        t.check()
    t.advance(minutes=minutes_gone - 5 * ((minutes_gone - 1) // 5))
    t.resy.open("le-bernardin", date(2026, 12, 18), "19:00", party_size=2)
    t.check()


def test_a_slot_gone_40_min_and_back_does_not_alert_and_its_reason_is_back_within_1_hour(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 10, 0))
    _close_then_reopen_after(t, minutes_gone=40)

    page = t.page(last_visit=ny(2026, 12, 14, 10, 6))  # after the first Alert
    assert page.unseen_alert_count == 0
    assert counts(page, "le-bernardin")[4] == 1  # still on the Board
    assert t.reason("le-bernardin", date(2026, 12, 18), "19:00") == "back-within-1-hour"


def test_a_slot_gone_exactly_60_min_and_back_alerts(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 10, 0))
    _close_then_reopen_after(t, minutes_gone=60)

    page = t.page(last_visit=ny(2026, 12, 14, 10, 6))
    assert page.unseen_alert_count == 1
    [card] = page.alert_cards
    assert card.created_at == ny(2026, 12, 14, 11, 10)
    assert t.reason("le-bernardin", date(2026, 12, 18), "19:00") == "alerted"


def test_a_slot_gone_longer_than_60_min_and_back_alerts(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 10, 0))
    _close_then_reopen_after(t, minutes_gone=180)

    page = t.page(last_visit=ny(2026, 12, 14, 10, 6))
    assert page.unseen_alert_count == 1


def _alert_for_tonight_at_7(t):
    """An Alert at 10:05 for today's 19:00 slot."""
    t.check()  # Baseline: nothing open
    t.advance(minutes=5)
    t.resy.open("le-bernardin", date(2026, 12, 14), "19:00")
    t.check()
    [card] = t.page().alert_cards
    assert slots(card) == [("le-bernardin", date(2026, 12, 14), "19:00", 2)]
    assert card.slots[0].is_open


def test_a_slot_whose_date_has_passed_is_gone_on_its_alert_card_after_the_next_check(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 10, 0))
    _alert_for_tonight_at_7(t)

    t.now = ny(2026, 12, 15, 10, 0)  # the date has left the Tracking Window: never read again
    t.check()
    [card] = t.page().alert_cards
    assert not card.slots[0].is_open


def test_a_slot_whose_time_has_passed_is_gone_after_the_next_check_even_if_its_read_failed(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 10, 0))
    _alert_for_tonight_at_7(t)

    t.now = ny(2026, 12, 14, 19, 5)
    t.resy.fail_times("le-bernardin", date(2026, 12, 14))
    t.check()
    page = t.page()
    assert not page.alert_cards[0].slots[0].is_open
    assert counts(page, "le-bernardin")[0] == 0
