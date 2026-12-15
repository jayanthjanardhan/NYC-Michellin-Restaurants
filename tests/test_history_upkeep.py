"""History upkeep: retention, removed restaurants, restart (#25 tests 42-44)."""

from datetime import date, timedelta

from seam1 import Tracker, counts, ny, restaurant, slots


def test_a_removed_restaurant_leaves_the_board_at_once_its_open_slots_end_and_its_history_is_kept(tracker):
    t = tracker([restaurant("le-bernardin", stars=3), restaurant("atomix", stars=2)], now=ny(2026, 12, 14, 10, 0))
    t.check()  # Baseline
    t.advance(minutes=5)
    t.resy.open("atomix", date(2026, 12, 18), "19:00", party_size=2)
    t.check()  # Alert for atomix

    t.advance(minutes=5)
    t.remove("atomix")
    page = t.page()
    assert [r.short_name for r in page.rows] == ["le-bernardin"]  # at once, before any Check

    t.check()
    page = t.page()
    [card] = page.alert_cards  # history kept
    assert slots(card) == [("atomix", date(2026, 12, 18), "19:00", 2)]
    [slot] = card.slots
    assert not slot.is_open  # its open slot was ended
    assert slot.book_url is None


def test_a_restart_within_the_hour_carries_on_from_the_existing_database_with_no_duplicate_alerts(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 10, 0))
    t.resy.open("le-bernardin", date(2026, 12, 16), "18:00", party_size=2)
    t.check()  # Baseline
    t.advance(minutes=5)
    t.resy.open("le-bernardin", date(2026, 12, 18), "19:00", party_size=2)
    t.check()  # one Alert

    # The process stops; 40 minutes later a new one starts on the same database.
    restarted = Tracker(t.db_path, t.restaurants, t.now + timedelta(minutes=40))
    restarted.resy.slots = set(t.resy.slots)
    restarted.resy.open("le-bernardin", date(2026, 12, 20), "19:30", party_size=3)
    restarted.check()
    page = restarted.page()

    assert counts(page, "le-bernardin")[2] == 1  # Baseline slot still open, not re-baselined away
    assert counts(page, "le-bernardin")[4] == 1
    assert counts(page, "le-bernardin")[6] == 1
    assert [slots(card) for card in page.alert_cards] == [
        [("le-bernardin", date(2026, 12, 20), "19:30", 3)],  # the restart compares normally
        [("le-bernardin", date(2026, 12, 18), "19:00", 2)],  # no duplicate of the earlier Alert
    ]


def test_alerts_older_than_one_year_are_deleted(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 10, 0))
    t.check()  # Baseline
    t.advance(minutes=5)
    t.resy.open("le-bernardin", date(2026, 12, 18), "19:00", party_size=2)
    t.check()  # Alert at 2026-12-14 10:05
    t.resy.close("le-bernardin", date(2026, 12, 18), "19:00", party_size=2)

    t.now = ny(2027, 6, 1, 9, 55)
    t.check()  # re-baseline after the gap (outage, SPEC §7.2 rule 4)
    t.advance(minutes=5)
    t.resy.open("le-bernardin", date(2027, 6, 5), "19:00", party_size=2)
    t.check()  # Alert at 2027-06-01 10:00

    t.now = ny(2027, 12, 14, 10, 5)  # exactly one year after the first Alert: kept
    t.check()
    assert t.oldest("alert") == ny(2026, 12, 14, 10, 5)

    t.advance(minutes=5)  # now older than one year
    t.check()
    assert t.oldest("alert") == ny(2027, 6, 1, 10, 0)


def test_appearances_last_seen_more_than_one_year_ago_are_deleted(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 10, 0))
    t.resy.open("le-bernardin", date(2026, 12, 18), "19:00", party_size=2)
    t.check()  # Appearance seen at 10:00
    t.advance(minutes=5)
    t.resy.close("le-bernardin", date(2026, 12, 18), "19:00", party_size=2)
    t.check()  # ended at 10:05; last seen 10:00

    t.now = ny(2027, 6, 1, 10, 0)
    t.resy.open("le-bernardin", date(2027, 6, 5), "19:00", party_size=2)
    t.check()

    t.now = ny(2027, 12, 14, 10, 0)  # exactly one year after it was last seen: kept
    t.check()
    assert t.oldest("appearance") == ny(2026, 12, 14, 10, 0)

    t.advance(minutes=1)
    t.check()
    assert t.oldest("appearance") == ny(2027, 6, 1, 10, 0)


def test_a_past_slot_is_ended_on_the_next_check_and_deleted_a_year_after_it_was_last_seen(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 10, 0))
    t.check()  # Baseline: nothing open
    t.advance(minutes=5)
    t.resy.open("le-bernardin", date(2026, 12, 14), "19:00", party_size=2)
    t.check()  # an Alert; last seen 10:05

    t.now = ny(2026, 12, 15, 10, 0)  # its date has passed
    t.check()
    [card] = t.page().alert_cards
    assert not card.slots[0].is_open

    t.now = ny(2027, 12, 14, 10, 6)  # a year and a minute after it was last seen
    t.check()
    assert t.oldest("appearance") is None


def test_read_log_entries_older_than_15_days_are_deleted(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 10, 0))
    t.check()
    t.advance(days=1)
    t.check()

    t.now = ny(2026, 12, 29, 10, 0)  # exactly 15 days after the first Check: kept
    t.check()
    assert t.oldest("read") == ny(2026, 12, 14, 10, 0)

    t.advance(minutes=1)
    t.check()
    assert t.oldest("read") == ny(2026, 12, 15, 10, 0)
