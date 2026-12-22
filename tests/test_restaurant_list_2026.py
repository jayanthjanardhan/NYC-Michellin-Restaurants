"""The shipped restaurant list matches the MICHELIN Guide New York 2026 (#36).

Pins what the owner recorded on #36 when they wrote the list, so a later edit
that drops a restaurant, gets a star count wrong or loses a venue id fails here.
`load_restaurants` already refuses a Resy row without an integer venue id and
an Offline Restaurant with no booking link or phone, so these tests pin only
what the loader cannot know: the edition's counts, names and stars.
"""

from collections import Counter

import pytest


@pytest.fixture
def stars_by_short_name(shipped_restaurants):
    return {r.short_name: r.stars for r in shipped_restaurants}


def test_the_list_holds_the_71_restaurants_of_the_2026_edition(shipped_restaurants):
    assert len(shipped_restaurants) == 71
    assert Counter(r.stars for r in shipped_restaurants) == {3: 5, 2: 15, 1: 51}


def test_the_2026_additions_are_on_the_list_with_one_star(stars_by_short_name):
    for short_name in ("cynthia", "manhatta", "oresh", "yugin", "arthur", "i-cavallini"):
        assert stars_by_short_name.get(short_name) == 1, short_name


def test_frevo_is_promoted_to_two_stars(stars_by_short_name):
    assert stars_by_short_name["frevo"] == 2


def test_the_2026_removals_are_off_the_list(shipped_restaurants):
    # By display name: the removed restaurants never had a short_name on this list.
    names = {r.name for r in shipped_restaurants}

    assert not names & {"Icca", "Le Coucou", "Shmoné", "Tuome"}


def test_36_restaurants_are_checked_on_resy_each_with_its_own_venue_id(shipped_restaurants):
    venue_ids = [r.resy_venue_id for r in shipped_restaurants if r.is_checked]

    assert len(venue_ids) == 36
    assert len(set(venue_ids)) == len(venue_ids)


def test_no_offline_restaurant_points_at_its_michelin_guide_page_as_how_to_book_it(shipped_restaurants):
    # The loader only checks that a booking link is there. A Michelin Guide page
    # passes that, but you can't book from it (review of #42).
    offline = [r for r in shipped_restaurants if not r.is_checked]

    assert [r.name for r in offline if "guide.michelin.com" in (r.booking_url or "")] == []


def test_every_restaurant_has_its_address(shipped_restaurants):
    addresses = {r.short_name: r.address for r in shipped_restaurants}

    assert all(addresses.values())
    assert addresses["jean-georges"] == "1 Central Park West, New York, NY 10023"
    assert addresses["restaurant-yuu"] == "55 Nassau Ave., #1A, Brooklyn, NY 11222"
    assert addresses["meju"] == "5-28 49th Ave., Queens, NY 11101"


def test_every_restaurant_has_its_michelin_cuisine(shipped_restaurants):
    # As the owner recorded them from the MICHELIN Guide on 22 Dec 2026 (#85).
    cuisines = {r.short_name: r.cuisine for r in shipped_restaurants}

    assert all(cuisines.values())
    assert cuisines["le-bernardin"] == "Seafood"
    assert cuisines["dirt-candy"] == "Vegetarian"
    assert cuisines["restaurant-yuu"] == "French Contemporary"
    assert cuisines["oresh"] == "Mediterranean"
    assert cuisines["family-meal-at-blue-hill"] == "American"
