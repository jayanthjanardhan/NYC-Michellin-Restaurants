"""Board (#25 tests 32-34, the parts the walking skeleton covers)."""

from datetime import date, timedelta

from seam1 import counts, ny, restaurant


def test_rows_are_sorted_three_stars_then_two_then_one(tracker):
    t = tracker(
        [
            restaurant("one-a", stars=1),
            restaurant("three-a", stars=3),
            restaurant("two-a", stars=2),
            restaurant("one-b", stars=1),
            restaurant("three-b", stars=3),
        ],
        now=ny(2026, 12, 14, 10, 0),
    )

    t.check()
    page = t.page()

    assert [(r.short_name, r.stars) for r in page.rows] == [
        ("three-a", 3),
        ("three-b", 3),
        ("two-a", 2),
        ("one-a", 1),
        ("one-b", 1),
    ]


def test_board_shows_today_plus_13_days_by_default(tracker):
    t = tracker([restaurant("daniel", stars=2)], now=ny(2026, 12, 14, 10, 0))
    t.resy.open("daniel", date(2026, 12, 27), "19:00")
    t.resy.open("daniel", date(2026, 12, 28), "19:00")

    t.check()
    page = t.page()

    assert page.days[0] == date(2026, 12, 14)
    assert page.days[-1] == date(2026, 12, 27)
    assert len(page.days) == 14
    assert counts(page, "daniel") == [0] * 13 + [1]


def test_late_evening_in_new_york_is_still_today_on_the_board(tracker):
    # 11:30 pm on 14 Dec in New York is already 15 Dec in UTC.
    t = tracker([restaurant("daniel", stars=2)], now=ny(2026, 12, 14, 23, 30))

    t.check()

    assert t.page().days[0] == date(2026, 12, 14)


def test_cell_counts_combine_both_party_sizes(tracker):
    t = tracker([restaurant("saga", stars=2)], now=ny(2026, 12, 14, 10, 0))
    day = date(2026, 12, 18)
    t.resy.open("saga", day, "17:00", party_size=2)
    t.resy.open("saga", day, "19:00", party_size=2)
    t.resy.open("saga", day, "19:00", party_size=3)
    t.resy.open("saga", day + timedelta(days=1), "20:30", party_size=3)

    t.check()

    assert counts(t.page(), "saga")[4:6] == [3, 1]


def test_offline_restaurants_have_no_board_row(tracker):
    t = tracker(
        [
            restaurant("le-bernardin", stars=3),
            restaurant("per-se", stars=3, platform="tock", booking_url="https://www.exploretock.com/perse"),
        ],
        now=ny(2026, 12, 14, 10, 0),
    )

    t.check()

    assert [r.short_name for r in t.page().rows] == ["le-bernardin"]
