"""Basic Alerts (#25 tests 2-8)."""

from datetime import date

from seam1 import counts, ny, restaurant, slots


def test_a_new_slot_gives_one_alert_with_a_book_link(tracker):
    le_bernardin = restaurant("le-bernardin", stars=3, name="Le Bernardin")
    t = tracker([le_bernardin], now=ny(2026, 12, 14, 10, 0))
    t.check()  # Baseline: nothing open

    t.advance(minutes=5)
    t.resy.open("le-bernardin", date(2026, 12, 18), "19:00", party_size=2)
    t.check()
    page = t.page()

    assert page.unseen_alert_count == 1
    [card] = page.alert_cards
    assert card.created_at == ny(2026, 12, 14, 10, 5)
    assert slots(card) == [("le-bernardin", date(2026, 12, 18), "19:00", 2)]
    [slot] = card.slots
    assert slot.name == "Le Bernardin"
    assert slot.is_open
    assert slot.book_url == (
        f"https://resy.com/link?venue_id={le_bernardin.resy_venue_id}&date=2026-12-18&seats=2"
    )


def test_three_new_slots_at_two_restaurants_in_one_check_make_one_alert_holding_all_three(tracker):
    t = tracker([restaurant("le-bernardin", stars=3), restaurant("crown-shy")], now=ny(2026, 12, 14, 10, 0))
    t.check()

    t.advance(minutes=5)
    t.resy.open("le-bernardin", date(2026, 12, 18), "19:00", party_size=2)
    t.resy.open("le-bernardin", date(2026, 12, 20), "17:30", party_size=3)
    t.resy.open("crown-shy", date(2026, 12, 18), "20:00", party_size=2)
    t.check()
    page = t.page()

    assert page.unseen_alert_count == 1
    [card] = page.alert_cards
    assert slots(card) == [
        ("le-bernardin", date(2026, 12, 18), "19:00", 2),
        ("crown-shy", date(2026, 12, 18), "20:00", 2),
        ("le-bernardin", date(2026, 12, 20), "17:30", 3),
    ]


def test_a_restaurant_added_later_is_a_silent_baseline_while_a_new_slot_elsewhere_still_alerts(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 10, 0))
    t.check()

    t.advance(minutes=5)
    added = restaurant("atomix", stars=2)
    t.restaurants.append(added)
    t.resy.restaurants.append(added)
    t.resy.open("atomix", date(2026, 12, 16), "19:00", party_size=2)
    t.resy.open("le-bernardin", date(2026, 12, 17), "18:00", party_size=2)
    t.check()
    page = t.page()

    assert counts(page, "atomix")[2] == 1
    [card] = page.alert_cards
    assert slots(card) == [("le-bernardin", date(2026, 12, 17), "18:00", 2)]

    t.advance(minutes=5)
    t.check()
    assert len(t.page().alert_cards) == 1


def test_a_new_party_of_3_slot_alongside_an_open_party_of_2_slot_alerts_only_for_the_party_of_3(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 10, 0))
    t.resy.open("le-bernardin", date(2026, 12, 18), "19:00", party_size=2)
    t.check()

    t.advance(minutes=5)
    t.resy.open("le-bernardin", date(2026, 12, 18), "19:00", party_size=3)
    t.check()
    page = t.page()

    [card] = page.alert_cards
    assert slots(card) == [("le-bernardin", date(2026, 12, 18), "19:00", 3)]


def test_a_check_with_no_new_slots_creates_no_alert(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 10, 0))
    t.resy.open("le-bernardin", date(2026, 12, 18), "19:00", party_size=2)
    t.check()

    t.advance(minutes=5)
    t.check()
    page = t.page()

    assert counts(page, "le-bernardin")[4] == 1
    assert page.alert_cards == []
    assert page.unseen_alert_count == 0


def test_a_slot_alerts_on_the_first_check_that_sees_it(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 10, 0))
    t.check()
    t.advance(minutes=5)
    t.check()

    t.advance(minutes=5)
    t.resy.open("le-bernardin", date(2026, 12, 18), "19:00", party_size=2)
    t.check()

    [card] = t.page().alert_cards
    assert card.created_at == ny(2026, 12, 14, 10, 10)
    assert slots(card) == [("le-bernardin", date(2026, 12, 18), "19:00", 2)]

    t.advance(minutes=5)
    t.check()
    assert len(t.page().alert_cards) == 1


def test_a_new_slot_found_at_3_am_still_alerts(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 15, 2, 55))
    t.check()

    t.advance(minutes=5)
    t.resy.open("le-bernardin", date(2026, 12, 18), "19:00", party_size=2)
    t.check()

    [card] = t.page().alert_cards
    assert card.created_at == ny(2026, 12, 15, 3, 0)
    assert slots(card) == [("le-bernardin", date(2026, 12, 18), "19:00", 2)]


def test_an_alert_slot_of_a_restaurant_no_longer_on_resy_has_no_book_link(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 10, 0))
    t.check()
    t.advance(minutes=5)
    t.resy.open("le-bernardin", date(2026, 12, 18), "19:00")
    t.check()
    t.restaurants = [restaurant("le-bernardin", stars=3, platform="tock", booking_url="https://exploretock.com/x")]

    (slot,) = t.page().alert_list[0].slots

    assert slot.book_url is None
