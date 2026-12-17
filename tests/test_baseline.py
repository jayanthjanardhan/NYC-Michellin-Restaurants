"""Baseline (#25 tests 1-2)."""

from datetime import date

from seam1 import counts, ny, restaurant


def test_first_check_ever_puts_every_slot_on_the_board_with_no_alert(tracker):
    t = tracker(
        [restaurant("le-bernardin", stars=3), restaurant("crown-shy", stars=1)],
        now=ny(2026, 12, 14, 10, 0),
    )
    t.resy.open("le-bernardin", date(2026, 12, 14), "19:00", party_size=2)
    t.resy.open("le-bernardin", date(2026, 12, 16), "17:30", party_size=2)
    t.resy.open("le-bernardin", date(2026, 12, 16), "21:00", party_size=3)
    t.resy.open("crown-shy", date(2026, 12, 27), "18:00", party_size=3)

    t.check()
    page = t.page()

    assert counts(page, "le-bernardin") == [1, 0, 2] + [0] * 11
    assert counts(page, "crown-shy") == [0] * 13 + [1]
    assert page.alert_cards == []
    assert page.unseen_alert_count == 0
