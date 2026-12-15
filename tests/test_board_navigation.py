"""Board navigation, cell times and Offline Restaurants (#33; #25 tests 33, 34, 36, 38)."""

from datetime import date, timedelta

from seam1 import counts, ny, restaurant, row


def test_paging_moves_14_days_at_a_time_and_stops_at_day_90(tracker):
    t = tracker([restaurant("daniel", stars=2)], now=ny(2026, 12, 14, 10, 0))
    t.resy.open("daniel", date(2026, 12, 28), "19:00")  # today + 14
    t.resy.open("daniel", date(2027, 3, 13), "19:00")  # today + 89, the last day of the Tracking Window
    t.check()

    second = t.page(page_offset=1)
    assert second.days[0] == date(2026, 12, 28)
    assert second.days[-1] == date(2027, 1, 10)
    assert counts(second, "daniel")[0] == 1
    assert second.has_previous_page and second.has_next_page

    last = t.page(page_offset=6)
    assert last.days[0] == date(2027, 3, 8)  # today + 84
    assert last.days[-1] == date(2027, 3, 13)  # today + 89: no column past day 90
    assert counts(last, "daniel") == [0] * 5 + [1]
    assert last.has_previous_page and not last.has_next_page

    first = t.page()
    assert first.page_offset == 0 and not first.has_previous_page and first.has_next_page


def test_paging_past_either_end_stays_on_the_first_or_last_page(tracker):
    t = tracker([restaurant("daniel", stars=2)], now=ny(2026, 12, 14, 10, 0))
    t.check()

    assert t.page(page_offset=-1).days[0] == date(2026, 12, 14)
    beyond = t.page(page_offset=7)
    assert beyond.page_offset == 6
    assert beyond.days[0] == date(2027, 3, 8)


def test_party_size_filter_changes_cell_counts(tracker):
    t = tracker([restaurant("saga", stars=2)], now=ny(2026, 12, 14, 10, 0))
    day = date(2026, 12, 18)
    t.resy.open("saga", day, "17:00", party_size=2)
    t.resy.open("saga", day, "19:00", party_size=2)
    t.resy.open("saga", day, "19:00", party_size=3)
    t.resy.open("saga", day + timedelta(days=1), "20:30", party_size=3)
    t.check()

    assert counts(t.page(), "saga")[4:6] == [3, 1]
    assert counts(t.page(party_size=None), "saga")[4:6] == [3, 1]
    assert counts(t.page(party_size=2), "saga")[4:6] == [2, 0]
    assert counts(t.page(party_size=3), "saga")[4:6] == [1, 1]
    assert t.page(party_size=3).party_size == 3


def times(page, short_name, day):
    """A cell's detail as ('HH:MM', party size, booking link, Preferred Seating?)."""
    (cell,) = [c for c in row(page, short_name).cells if c.day == day]
    return [(c.seating_time.strftime("%H:%M"), c.party_size, c.book_url, c.is_preferred) for c in cell.times]


def test_cell_detail_lists_times_with_resy_booking_links_and_preferred_seating_marked(tracker):
    t = tracker([restaurant("saga", stars=2)], now=ny(2026, 12, 14, 10, 0))
    venue = t.restaurants[0].resy_venue_id
    friday, saturday = date(2026, 12, 18), date(2026, 12, 19)
    t.resy.open("saga", friday, "21:30", party_size=2)
    t.resy.open("saga", friday, "12:30", party_size=2)  # weekday lunch: not Preferred Seating
    t.resy.open("saga", friday, "19:00", party_size=3)
    t.resy.open("saga", friday, "19:00", party_size=2)
    t.resy.open("saga", saturday, "12:30", party_size=2)  # weekend lunch: Preferred Seating
    t.check()

    def link(day, seats):
        return f"https://resy.com/link?venue_id={venue}&date={day.isoformat()}&seats={seats}"

    assert times(t.page(), "saga", friday) == [
        ("12:30", 2, link(friday, 2), False),
        ("19:00", 2, link(friday, 2), True),
        ("19:00", 3, link(friday, 3), True),
        ("21:30", 2, link(friday, 2), False),
    ]
    assert times(t.page(), "saga", saturday) == [("12:30", 2, link(saturday, 2), True)]
    assert times(t.page(party_size=3), "saga", friday) == [("19:00", 3, link(friday, 3), True)]
    assert times(t.page(), "saga", date(2026, 12, 20)) == []


def test_offline_restaurants_show_as_rows_with_a_link_or_phone_and_no_counts(tracker):
    t = tracker(
        [
            restaurant("le-bernardin", stars=3),
            restaurant("noz-17", stars=1, platform="sevenrooms", booking_url="https://www.sevenrooms.com/noz17"),
            restaurant("per-se", stars=3, platform="tock", booking_url="https://www.exploretock.com/perse"),
            restaurant("oxomoco", stars=1, platform="phone", phone="718-349-6500"),
        ],
        now=ny(2026, 12, 14, 10, 0),
    )
    t.check()
    page = t.page()

    assert [r.short_name for r in page.rows] == ["le-bernardin"]
    assert [
        (o.short_name, o.name, o.stars, o.platform, o.booking_url, o.phone) for o in page.offline_rows
    ] == [
        ("per-se", "Per Se", 3, "tock", "https://www.exploretock.com/perse", None),
        ("noz-17", "Noz 17", 1, "sevenrooms", "https://www.sevenrooms.com/noz17", None),
        ("oxomoco", "Oxomoco", 1, "phone", None, "718-349-6500"),
    ]
    assert not any(hasattr(o, "cells") or hasattr(o, "count") for o in page.offline_rows)


def test_cells_are_shaded_by_count_darkest_from_three_slots(tracker):
    t = tracker([restaurant("saga", stars=2)], now=ny(2026, 12, 14, 10, 0))
    for offset, n in [(1, 1), (2, 2), (3, 3), (4, 5)]:
        for i in range(n):
            t.resy.open("saga", date(2026, 12, 14) + timedelta(days=offset), f"{17 + i}:00")
    t.check()

    assert [c.shade for c in row(t.page(), "saga").cells[:6]] == [0, 1, 2, 3, 3, 0]
