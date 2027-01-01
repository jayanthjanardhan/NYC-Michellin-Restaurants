"""Read log: re-baseline after an outage, failure banner, status line (#25 tests 23-25, 39, 40)."""

from datetime import date, timedelta

from seam1 import counts, ny, restaurant, slots

NEW_SLOT_DAY = date(2026, 12, 18)  # in the Alert Window
DINNER = "19:00"  # Preferred Seating


def _fail_for(t, short_name, minutes):
    """Failing Checks every 5 minutes; then the next good Read comes `minutes` after the last good one."""
    good_read_due = t.now + timedelta(minutes=minutes)
    t.resy.fail(short_name)
    while t.now + timedelta(minutes=5) < good_read_due:
        t.advance(minutes=5)
        t.check()
    t.now = good_read_due
    t.resy.recover(short_name)


def test_after_50_minutes_of_failures_the_next_good_read_compares_normally_and_alerts(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 10, 0))
    t.check()  # Baseline: nothing open
    last_visit = t.now

    _fail_for(t, "le-bernardin", 50)  # last good Read 10:00, next good Read 10:50
    t.resy.open("le-bernardin", NEW_SLOT_DAY, DINNER)
    t.check()

    page = t.page(last_visit=last_visit)
    assert [slots(card) for card in page.alert_cards] == [
        [("le-bernardin", NEW_SLOT_DAY, DINNER, 2)]
    ]


def test_exactly_60_minutes_since_the_last_good_read_compares_normally(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 10, 0))
    t.check()
    last_visit = t.now

    _fail_for(t, "le-bernardin", 60)  # next good Read at 11:00
    t.resy.open("le-bernardin", NEW_SLOT_DAY, DINNER)
    t.check()

    assert len(t.page(last_visit=last_visit).alert_cards) == 1


def test_after_61_minutes_of_failures_the_next_good_read_is_a_silent_baseline(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 10, 0))
    t.check()
    last_visit = t.now

    _fail_for(t, "le-bernardin", 61)  # next good Read at 11:01
    t.resy.open("le-bernardin", NEW_SLOT_DAY, DINNER)
    t.check()

    page = t.page(last_visit=last_visit)
    assert page.alert_cards == []
    assert counts(page, "le-bernardin")[4] == 1  # on the Board, just not alerted

    # After the Baseline, comparing is normal again.
    t.advance(minutes=5)
    t.resy.open("le-bernardin", NEW_SLOT_DAY, "20:00")
    t.check()
    assert [slots(card) for card in t.page(last_visit=last_visit).alert_cards] == [
        [("le-bernardin", NEW_SLOT_DAY, "20:00", 2)]
    ]


def test_an_outage_of_one_restaurant_doesnt_silence_another(tracker):
    t = tracker(
        [restaurant("le-bernardin", stars=3), restaurant("atomix", stars=2)],
        now=ny(2026, 12, 14, 10, 0),
    )
    t.check()
    last_visit = t.now

    t.resy.fail("le-bernardin")
    for _ in range(13):  # 10:05 .. 11:05, atomix fine throughout
        t.advance(minutes=5)
        t.check()
    t.advance(minutes=5)
    t.resy.recover("le-bernardin")
    t.resy.open("le-bernardin", NEW_SLOT_DAY, DINNER)
    t.resy.open("atomix", NEW_SLOT_DAY, DINNER)
    t.check()

    assert [slots(card) for card in t.page(last_visit=last_visit).alert_cards] == [
        [("atomix", NEW_SLOT_DAY, DINNER, 2)]
    ]


def test_if_the_checker_didnt_run_for_more_than_an_hour_the_next_read_is_a_silent_baseline(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 10, 0))
    t.check()
    last_visit = t.now

    t.advance(minutes=61)  # no Checks at all: the checker was down
    t.resy.open("le-bernardin", NEW_SLOT_DAY, DINNER)
    t.check()

    page = t.page(last_visit=last_visit)
    assert page.alert_cards == []
    assert counts(page, "le-bernardin")[4] == 1


def test_two_failed_checks_show_no_banner_the_third_does_and_one_success_clears_it(tracker):
    t = tracker(
        [restaurant("le-bernardin", stars=3), restaurant("atomix", stars=2)],
        now=ny(2026, 12, 14, 10, 0),
    )
    t.check()
    assert not t.page().resy_failing

    t.resy.fail("le-bernardin")
    t.resy.fail("atomix")
    for _ in range(2):
        t.advance(minutes=5)
        t.check()
        assert not t.page().resy_failing

    t.advance(minutes=5)
    t.check()
    assert t.page().resy_failing

    t.advance(minutes=5)
    t.resy.recover("le-bernardin")
    t.resy.recover("atomix")
    t.check()
    assert not t.page().resy_failing


def test_a_success_between_failed_checks_restarts_the_count(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 10, 0))
    for failing in (True, True, False, True, True):
        t.advance(minutes=5)
        (t.resy.fail if failing else t.resy.recover)("le-bernardin")
        t.check()
    assert not t.page().resy_failing


def test_the_status_line_shows_when_resy_was_last_checked_and_the_platforms_of_offline_restaurants(tracker):
    t = tracker(
        [restaurant("le-bernardin", stars=3), restaurant("per-se", stars=3, platform="tock",
                                                         booking_url="https://www.exploretock.com/perse")],
        now=ny(2026, 12, 14, 10, 0),
    )
    assert t.page().status.resy_checked_at is None
    assert t.page().status.text == "Resy not checked yet · Tock not checked"

    t.check()
    t.advance(minutes=5)
    t.resy.fail("le-bernardin")
    t.check()  # a failed Check doesn't count as checked
    t.advance(minutes=2)

    status = t.page().status
    assert status.resy_checked_at == ny(2026, 12, 14, 10, 0)
    assert status.unchecked_platforms == ["Tock"]
    assert status.text == "Resy checked 7 min ago · Tock not checked"


def test_the_status_line_names_each_unchecked_platform_on_the_list_once_and_no_others(tracker):
    t = tracker(
        [
            restaurant("le-bernardin", stars=3),
            restaurant("sushi-noz", stars=2, platform="sevenrooms", booking_url="https://www.sevenrooms.com/noz"),
            restaurant("per-se", stars=3, platform="tock", booking_url="https://www.exploretock.com/perse"),
            restaurant("atera", stars=2, platform="tock", booking_url="https://www.exploretock.com/atera"),
            restaurant("chef-s-table", stars=2, platform="phone", phone="+1 718 555 0100"),
        ],
        now=ny(2026, 12, 14, 10, 0),
    )
    assert t.page().status.unchecked_platforms == ["Tock", "SevenRooms"]
    assert t.page().status.text == "Resy not checked yet · Tock, SevenRooms not checked"


def test_with_only_resy_restaurants_the_status_line_names_no_unchecked_platform(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 10, 0))
    t.check()
    assert t.page().status.unchecked_platforms == []
    assert t.page().status.text == "Resy checked just now"


def test_the_status_line_says_just_now_and_hours_ago(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 10, 0))
    t.check()
    assert t.page().status.text.startswith("Resy checked just now")
    t.advance(hours=2, minutes=10)
    assert t.page().status.text.startswith("Resy checked 2 h 10 min ago")


def test_a_check_longer_than_an_hour_is_not_an_outage(tracker):
    names = ["restaurant-0", "restaurant-1", "restaurant-2"]
    t = tracker([restaurant(name, stars=2) for name in names], now=ny(2026, 12, 14, 10, 0))
    for name in names:
        for days in range(10):  # 10 available near dates each, all read every Check
            t.resy.open(name, date(2026, 12, 19) + timedelta(days=days), DINNER)
    t.each_request_takes(minutes=3)  # Resy is very slow
    t.check()  # Baseline: 3 x (2 calendars + 10 times) x 3 min = 108 min, so 10:00 to 11:48
    assert t.now == ny(2026, 12, 14, 11, 48)
    last_visit = ny(2026, 12, 14, 11, 30)

    t.each_request_takes(seconds=0)
    for name in names:
        t.resy.open(name, NEW_SLOT_DAY, DINNER)
    # At once. Restaurant 0's last calendar Read was at 10:36, 72 minutes ago, but
    # the tracker ran the whole time and its Reads didn't fail, so it compares
    # normally (ADR 0007): every restaurant alerts.
    t.check()

    [card] = t.page(last_visit=last_visit).alert_cards
    assert {short_name for short_name, *_ in slots(card)} == set(names)

    # The Check after compares every restaurant normally.
    t.advance(minutes=5)
    for name in names:
        t.resy.open(name, NEW_SLOT_DAY, "20:00")
    t.check()
    [card, _] = t.page(last_visit=last_visit).alert_cards
    assert {short_name for short_name, *_ in slots(card)} == set(names)


def test_a_block_on_times_alone_shows_the_banner_and_keeps_the_last_good_check_time(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 10, 0))
    t.resy.open("le-bernardin", NEW_SLOT_DAY, DINNER)
    t.check()
    last_good = t.now

    t.resy.block_times()  # calendars still work
    for _ in range(2):
        t.advance(minutes=5)
        t.check()
    assert not t.page().resy_failing

    t.advance(minutes=5)
    t.check()
    assert t.page().resy_failing
    assert t.page().status.resy_checked_at == last_good

    t.resy.unblock_times()
    t.advance(minutes=5)
    t.check()
    assert not t.page().resy_failing
    assert t.page().status.resy_checked_at == t.now


def test_fully_booked_restaurants_are_not_a_failure(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 10, 0))
    for _ in range(3):  # calendars work and show no date, so there are no times to read
        t.advance(minutes=5)
        t.check()
    assert not t.page().resy_failing
    assert t.page().status.resy_checked_at == t.now
