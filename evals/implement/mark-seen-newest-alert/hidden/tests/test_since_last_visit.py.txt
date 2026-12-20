"""Since your last visit: unseen Alert cards (#25 tests 29-31, 35; #32)."""

from datetime import date

from seam1 import ny, restaurant, row, slots


def _alert_at(t, day, at, short_name="le-bernardin", party_size=2):
    """Open one slot, run a Check: one Alert at the current time."""
    t.resy.open(short_name, day, at, party_size=party_size)
    t.check()


def test_only_alerts_after_the_last_visit_are_cards_and_the_unseen_count_matches(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 10, 0))
    t.check()  # Baseline
    t.advance(minutes=5)
    _alert_at(t, date(2026, 12, 18), "19:00")  # 10:05
    t.advance(minutes=5)
    last_visit = t.now  # 10:10
    t.advance(minutes=5)
    _alert_at(t, date(2026, 12, 19), "19:00")  # 10:15
    t.advance(minutes=5)
    _alert_at(t, date(2026, 12, 20), "19:00")  # 10:20

    page = t.page(last_visit=last_visit)

    assert page.unseen_alert_count == 2
    assert [card.created_at for card in page.alert_cards] == [ny(2026, 12, 14, 10, 20), ny(2026, 12, 14, 10, 15)]
    assert slots(page.alert_cards[0]) == [("le-bernardin", date(2026, 12, 20), "19:00", 2)]


def test_an_alert_exactly_at_the_last_visit_counts_as_seen(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 10, 0))
    t.check()
    t.advance(minutes=5)
    _alert_at(t, date(2026, 12, 18), "19:00")

    page = t.page(last_visit=ny(2026, 12, 14, 10, 5))

    assert page.alert_cards == []
    assert page.unseen_alert_count == 0


def test_a_cards_slot_shows_book_while_open_and_gone_once_it_closes(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 10, 0))
    t.check()
    t.advance(minutes=5)
    t.resy.open("le-bernardin", date(2026, 12, 18), "19:00")
    t.resy.open("le-bernardin", date(2026, 12, 18), "19:30")
    t.check()

    [card] = t.page().alert_cards
    assert [slot.is_open for slot in card.slots] == [True, True]
    assert all(slot.book_url for slot in card.slots)

    t.advance(minutes=5)
    t.resy.close("le-bernardin", date(2026, 12, 18), "19:00")
    t.check()

    [card] = t.page().alert_cards
    assert [(slot.seating_time.strftime("%H:%M"), slot.is_open) for slot in card.slots] == [
        ("19:00", False),
        ("19:30", True),
    ]


def test_show_all_alerts_lists_the_last_15_days_and_excludes_a_16_day_old_alert(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 1, 10, 0))
    t.check()
    t.advance(minutes=5)
    _alert_at(t, date(2026, 12, 5), "19:00")  # Dec 1 10:05: 16 days 5 min old at the end
    t.advance(days=1)
    t.check()  # more than an hour without Reads: a silent Baseline first
    t.advance(minutes=5)
    _alert_at(t, date(2026, 12, 6), "19:00")  # Dec 2 10:10: exactly 15 days old at the end
    t.advance(days=10)
    t.check()
    t.advance(minutes=5)
    _alert_at(t, date(2026, 12, 16), "19:00")  # Dec 12 10:15

    t.advance(days=5, minutes=-5)  # Dec 17 10:10
    page = t.page(last_visit=ny(2026, 12, 12, 12, 0))

    assert [card.created_at for card in page.alert_list] == [
        ny(2026, 12, 12, 10, 15),
        ny(2026, 12, 2, 10, 10),
    ]
    assert page.alert_cards == []  # all seen, yet still in the 15-day list


def test_the_alert_list_marks_which_alerts_are_unseen(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 10, 0))
    t.check()
    t.advance(minutes=5)
    _alert_at(t, date(2026, 12, 18), "19:00")
    last_visit = t.now
    t.advance(minutes=5)
    _alert_at(t, date(2026, 12, 19), "19:00")

    page = t.page(last_visit=last_visit)

    assert [card.is_unseen for card in page.alert_list] == [True, False]
    assert [card.is_unseen for card in page.alert_cards] == [True]


def _marked_days(page, short_name):
    return [cell.day for cell in row(page, short_name).cells if cell.has_unseen_alert]


def test_cells_with_a_slot_from_an_unseen_alert_are_marked(tracker):
    t = tracker([restaurant("le-bernardin", stars=3), restaurant("crown-shy")], now=ny(2026, 12, 14, 10, 0))
    t.resy.open("crown-shy", date(2026, 12, 20), "19:00")  # Baseline slot: open, never alerted
    t.check()
    t.advance(minutes=5)
    _alert_at(t, date(2026, 12, 18), "19:00")  # seen Alert
    last_visit = t.now
    t.advance(minutes=5)
    t.resy.open("le-bernardin", date(2026, 12, 19), "18:00", party_size=3)
    t.resy.open("crown-shy", date(2026, 12, 20), "19:30")
    t.check()  # unseen Alert holding both

    page = t.page(last_visit=last_visit)

    assert _marked_days(page, "le-bernardin") == [date(2026, 12, 19)]
    assert _marked_days(page, "crown-shy") == [date(2026, 12, 20)]
    assert page.unseen_alert_count == 1


def test_a_cell_is_not_marked_once_its_unseen_slot_has_closed(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 10, 0))
    t.check()
    t.advance(minutes=5)
    _alert_at(t, date(2026, 12, 18), "19:00")
    t.advance(minutes=5)
    t.resy.close("le-bernardin", date(2026, 12, 18), "19:00")
    t.check()

    page = t.page()

    assert page.unseen_alert_count == 1
    assert _marked_days(page, "le-bernardin") == []


def test_mark_all_seen_clears_the_cards_and_the_count_until_the_next_alert(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 10, 0))
    t.check()
    t.advance(minutes=5)
    _alert_at(t, date(2026, 12, 18), "19:00")
    t.advance(minutes=2)
    shown = t.page()
    assert shown.unseen_alert_count == 1

    t.advance(minutes=1)  # the user clicks Mark all seen a minute later
    page = t.page(last_visit=shown.mark_seen_at)
    assert page.alert_cards == []
    assert page.unseen_alert_count == 0
    assert _marked_days(page, "le-bernardin") == []

    t.advance(minutes=2)
    _alert_at(t, date(2026, 12, 19), "19:00")
    page = t.page(last_visit=shown.mark_seen_at)
    assert page.unseen_alert_count == 1


def test_with_the_party_size_filter_only_cells_showing_the_unseen_slot_are_marked(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 10, 0))
    t.resy.open("le-bernardin", date(2026, 12, 18), "19:00", party_size=2)  # Baseline
    t.check()
    t.advance(minutes=5)
    _alert_at(t, date(2026, 12, 18), "19:00", party_size=3)

    assert _marked_days(t.page(party_size=3), "le-bernardin") == [date(2026, 12, 18)]
    assert _marked_days(t.page(party_size=2), "le-bernardin") == []


def test_an_alert_committed_after_the_page_was_built_stays_unseen_after_mark_all_seen(tracker):
    t = tracker([restaurant("le-bernardin", stars=3)], now=ny(2026, 12, 14, 10, 0))
    t.check()
    t.advance(minutes=5)
    _alert_at(t, date(2026, 12, 18), "19:00")  # 10:05
    t.now = ny(2026, 12, 14, 10, 12)
    shown = t.page()  # built while the next Check is still running

    # That Check's Alert is as of its Read at 10:11, before the page was built,
    # but it is committed only when the Check ends, after the page was shown.
    t.now = ny(2026, 12, 14, 10, 11)
    _alert_at(t, date(2026, 12, 19), "19:00")
    t.now = ny(2026, 12, 14, 10, 13)
    page = t.page(last_visit=shown.mark_seen_at)

    assert [slots(card) for card in page.alert_cards] == [[("le-bernardin", date(2026, 12, 19), "19:00", 2)]]
