"""The shipped restaurant list matches the MICHELIN Guide New York 2026 (#36).

Pins what the owner recorded on #36 when they wrote the list, so a later edit
that drops a restaurant, gets a star count wrong or loses a venue id fails here.
"""

from collections import Counter
from pathlib import Path

import pytest

from nyc_michelin.restaurants import load_restaurants

SHIPPED_LIST = Path(__file__).resolve().parent.parent / "restaurants.yaml"


@pytest.fixture(scope="module")
def restaurants():
    return load_restaurants(SHIPPED_LIST)


def test_the_list_holds_the_71_restaurants_of_the_2026_edition(restaurants):
    assert len(restaurants) == 71
    assert Counter(r.stars for r in restaurants) == {3: 5, 2: 15, 1: 51}


def test_the_2026_additions_are_on_the_list_with_one_star(restaurants):
    stars = {r.short_name: r.stars for r in restaurants}

    for short_name in ("cynthia", "manhatta", "oresh", "yugin", "arthur", "i-cavallini"):
        assert stars.get(short_name) == 1, short_name


def test_frevo_is_promoted_to_two_stars(restaurants):
    assert {r.short_name: r.stars for r in restaurants}["frevo"] == 2


def test_the_2026_removals_are_off_the_list(restaurants):
    names = {r.name for r in restaurants}

    assert not names & {"Icca", "Le Coucou", "Shmoné", "Tuome"}


def test_36_restaurants_are_checked_on_resy_each_with_its_own_venue_id(restaurants):
    venue_ids = [r.resy_venue_id for r in restaurants if r.is_checked]

    assert len(venue_ids) == 36
    assert all(isinstance(venue_id, int) for venue_id in venue_ids)
    assert len(set(venue_ids)) == len(venue_ids)


def test_every_offline_restaurant_says_how_to_book_it(restaurants):
    offline = [r for r in restaurants if not r.is_checked]

    assert len(offline) == 35
    assert all(r.booking_url or r.phone for r in offline)
