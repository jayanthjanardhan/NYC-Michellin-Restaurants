"""A Check's request budget (#40, ADR 0007).

The first real Check, a Baseline of 36 restaurants, sent 1,342 requests in 33
minutes and got the home IP blocked. Now no Check sends more than
REQUESTS_PER_CHECK: it reads whole restaurants, least recently read first,
while the worst case for one still fits, and spends what is left on later
dates. A Baseline is spread over several Checks and still alerts on nothing.

Asserted on the fake Resy's request log, the one allowed look at an outside
boundary (#25 test 41), and on the Page view.
"""

from datetime import date, timedelta

import pytest
from seam1 import FakeResy, ny, restaurant, slots

from nyc_michelin.checker import WHOLE_RESTAURANT_REQUESTS
from nyc_michelin.resy import ReadFailed
from nyc_michelin.resy_access import REQUESTS_PER_CHECK, ResyAccess

TODAY = date(2026, 12, 14)
NEAR = [TODAY + timedelta(days=d) for d in (1, 3, 5, 7, 9, 11)]  # read every Check
LATER = [TODAY + timedelta(days=d) for d in range(20, 80, 5)]  # read hourly, from what is left
NEW_SLOT_DAY = TODAY + timedelta(days=2)  # in the Alert Window, not one of NEAR
DINNER = "19:00"  # Preferred Seating
NAMES = [f"restaurant-{i:02}" for i in range(36)]  # as many as the live list
MOST_REQUESTS_PER_CHECK = 100  # decided on #40: near a normal Check's 60-100 (SPEC §7.3)


def _busy_tracker(tracker):
    """36 restaurants, each with 6 near and 12 later available dates for both party sizes:
    a full read of all of them is 36 x (2 + 2 x 18) = 1,368 requests, like the first live Check."""
    t = tracker([restaurant(name, stars=1) for name in NAMES], now=ny(2026, 12, 14, 10, 0))
    for name in NAMES:
        for day in NEAR + LATER:
            for party_size in (2, 3):
                t.resy.open(name, day, DINNER, party_size=party_size)
    return t


def _check(t):
    """Run one Check; return the requests it sent."""
    t.resy.requests.clear()
    t.check()
    return list(t.resy.requests)


def _venues_read(requests):
    return {r[1] for r in requests if r[0] == "calendar"}


def _check_until_all_read(t, limit=20):
    """Checks every 5 minutes until every restaurant has been read; return each Check's requests."""
    venues = {r.resy_venue_id for r in t.restaurants}
    checks, read = [], set()
    while read != venues:
        assert len(checks) < limit, f"{len(venues - read)} restaurants never read"
        if checks:
            t.advance(minutes=5)
        checks.append(_check(t))
        read |= _venues_read(checks[-1])
    return checks


def test_no_check_sends_more_than_the_budget_even_a_baseline_of_every_restaurant(tracker):
    t = _busy_tracker(tracker)
    checks = _check_until_all_read(t)
    for _ in range(24):  # and two hours of normal Checks after
        t.advance(minutes=5)
        checks.append(_check(t))

    assert max(len(requests) for requests in checks) <= MOST_REQUESTS_PER_CHECK
    # Every restaurant is still read well within the hour that would re-baseline it.
    assert len(checks[:-24]) <= 10


def test_a_baseline_spread_over_several_checks_alerts_on_nothing(tracker):
    t = _busy_tracker(tracker)
    last_visit = t.now
    checks = _check_until_all_read(t)
    assert len(checks) > 1  # spread out, not one burst

    page = t.page(last_visit=last_visit)
    assert page.alert_cards == []


def test_a_full_baseline_after_more_than_an_hour_asleep_alerts_on_nothing_then_alerts_normally(tracker):
    t = _busy_tracker(tracker)
    _check_until_all_read(t)

    t.advance(hours=8)  # the MacBook slept: every restaurant re-baselines
    last_visit = t.now
    for name in NAMES:
        t.resy.open(name, NEW_SLOT_DAY, DINNER)  # opened while asleep: not a New Slot
    checks = _check_until_all_read(t)

    assert max(len(requests) for requests in checks) <= MOST_REQUESTS_PER_CHECK
    assert t.page(last_visit=last_visit).alert_cards == []

    # Once every restaurant has its Baseline, a slot that opens alerts as usual.
    for _ in range(12):  # an hour of Checks: every restaurant read again, and its later dates too
        t.advance(minutes=5)
        t.check()
    last_visit = t.now
    t.advance(minutes=5)
    t.resy.open("restaurant-00", NEW_SLOT_DAY, "20:00")
    _check_until_all_read(t)
    [card] = t.page(last_visit=last_visit).alert_cards
    assert slots(card) == [("restaurant-00", NEW_SLOT_DAY, "20:00", 2)]


def test_restaurants_left_out_of_one_check_are_read_first_in_the_next(tracker):
    t = _busy_tracker(tracker)
    first = _venues_read(_check(t))
    t.advance(minutes=5)
    second = _venues_read(_check(t))

    assert first and second
    assert not first & second


def test_a_check_never_reads_part_of_a_restaurants_near_dates(tracker):
    t = _busy_tracker(tracker)
    for requests in _check_until_all_read(t):
        for venue in _venues_read(requests):
            near_reads = {(r[2], r[3]) for r in requests if r[0] == "times" and r[1] == venue and r[2] in NEAR}
            assert near_reads == {(day, party_size) for day in NEAR for party_size in (2, 3)}


def test_later_dates_are_read_only_with_what_is_left_after_the_near_dates(tracker):
    t = _busy_tracker(tracker)
    requests = _check(t)
    last_near = max(i for i, r in enumerate(requests) if r[0] == "calendar" or (r[0] == "times" and r[2] in NEAR))
    later = [i for i, r in enumerate(requests) if r[0] == "times" and r[2] in LATER]
    assert later, "the leftover budget went unused"
    assert min(later) > last_near


def test_the_budget_is_the_decided_one_and_leaves_room_for_one_whole_restaurant():
    assert WHOLE_RESTAURANT_REQUESTS <= REQUESTS_PER_CHECK <= MOST_REQUESTS_PER_CHECK


def test_resy_access_refuses_a_request_past_the_budget_without_sending_it():
    resy = FakeResy([])
    session = ResyAccess(resy, budget=2, sleep=lambda _: None).start_check()
    session.read_calendar(1, 2, TODAY, TODAY)
    session.read_times(1, TODAY, 2)
    with pytest.raises(ReadFailed, match="budget"):
        session.read_times(1, TODAY, 3)
    assert len(resy.requests) == 2


def _fully_booked_tracker(tracker, how_many):
    """Restaurants with every near date open for both party sizes: each costs the worst
    case (WHOLE_RESTAURANT_REQUESTS), so only 3 fit in a Check, and reading all of them
    takes more than an hour of Checks."""
    names = [f"restaurant-{i:02}" for i in range(how_many)]
    t = tracker([restaurant(name, stars=1) for name in names], now=ny(2026, 12, 14, 10, 0))
    for name in names:
        for days in range(15):
            for party_size in (2, 3):
                t.resy.open(name, TODAY + timedelta(days=days), "18:00", party_size=party_size)
    return t, names


@pytest.mark.parametrize("how_many", [36, 37])
def test_a_restaurant_that_waited_more_than_an_hour_for_the_budget_still_alerts(tracker, how_many):
    t, names = _fully_booked_tracker(tracker, how_many)
    _check_until_all_read(t)  # the Baseline
    _check_until_all_read(t)  # a full rotation after it
    rotation = _check_until_all_read(t)
    assert len(rotation) * 5 >= 60  # a restaurant waits an hour or more between Reads

    last_visit = t.now
    t.advance(minutes=5)
    for name in names:
        t.resy.open(name, NEW_SLOT_DAY, DINNER)
    _check_until_all_read(t)

    alerted = {s[0] for card in t.page(last_visit=last_visit).alert_cards for s in slots(card)}
    assert alerted == set(names)


def test_resy_access_refuses_a_budget_above_the_decided_one():
    with pytest.raises(ValueError):
        ResyAccess(FakeResy([]), budget=REQUESTS_PER_CHECK + 1)


def test_a_blocked_check_does_not_turn_the_wait_of_the_restaurants_it_never_reached_into_an_outage(tracker):
    # Each restaurant costs 3 requests; a budget of 38 starts 3 a Check (it starts one only while
    # WHOLE_RESTAURANT_REQUESTS is left), so a rotation of 39 takes 13 Checks: over an hour.
    names = [f"restaurant-{i:02}" for i in range(39)]
    t = tracker([restaurant(name, stars=1) for name in names], now=ny(2026, 12, 14, 10, 0))
    t.access = ResyAccess(t.resy, budget=WHOLE_RESTAURANT_REQUESTS + 6, sleep=lambda _: None)
    for name in names:
        t.resy.open(name, NEAR[0], "18:00")
    _check_until_all_read(t)  # the Baseline

    t.advance(minutes=5)
    for name in names:
        t.resy.fail(name)
    t.check()  # Resy blocks: the first 3 restaurants fail, the rest are not reached
    for name in names:
        t.resy.recover(name)
    last_visit = t.now
    t.advance(minutes=5)
    for name in names:
        t.resy.open(name, NEW_SLOT_DAY, DINNER)
    _check_until_all_read(t)

    alerted = {s[0] for card in t.page(last_visit=last_visit).alert_cards for s in slots(card)}
    assert set(names[3:]) <= alerted  # they only waited for the budget, as before the block
