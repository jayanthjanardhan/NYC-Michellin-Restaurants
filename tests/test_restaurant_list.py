"""Start-up: the hand-maintained restaurant list (#25 test 50)."""

import pytest

from nyc_michelin.restaurants import RestaurantListError, load_restaurants


def write(tmp_path, text):
    path = tmp_path / "restaurants.yaml"
    path.write_text(text)
    return path


def test_restaurant_list_loads_every_field(tmp_path):
    path = write(
        tmp_path,
        """
restaurants:
  - short_name: le-bernardin
    name: Le Bernardin
    address: 1 Test St.
    cuisine: Seafood
    stars: 3
    platform: resy
    resy_venue_id: 1387
  - short_name: per-se
    name: Per Se
    address: 1 Test St.
    cuisine: Contemporary
    stars: 3
    platform: tock
    booking_url: https://www.exploretock.com/perse
  - short_name: casa-mono
    name: Casa Mono
    address: 1 Test St.
    cuisine: Spanish
    stars: 1
    platform: opentable
    phone: 212-253-2773
""",
    )

    restaurants = load_restaurants(path)

    assert [r.short_name for r in restaurants] == ["le-bernardin", "per-se", "casa-mono"]
    bernardin, per_se, casa_mono = restaurants
    assert bernardin.name == "Le Bernardin"
    assert bernardin.address == "1 Test St."
    assert bernardin.cuisine == "Seafood"
    assert bernardin.stars == 3
    assert bernardin.platform == "resy"
    assert bernardin.resy_venue_id == 1387
    assert bernardin.is_checked
    assert per_se.cuisine == "Contemporary"
    assert per_se.booking_url == "https://www.exploretock.com/perse"
    assert not per_se.is_checked
    assert casa_mono.phone == "212-253-2773"


def test_the_shipped_restaurant_list_loads(shipped_restaurants):
    assert any(r.is_checked for r in shipped_restaurants)


@pytest.mark.parametrize(
    "text, message",
    [
        ("restaurants: [", "not valid YAML"),
        ("{}", "top-level 'restaurants' list"),
        (
            "restaurants:\n  - name: Le Bernardin\n    address: x\n    cuisine: x\n    stars: 3\n    platform: resy\n    resy_venue_id: 1",
            "restaurant #1 (Le Bernardin): missing 'short_name'",
        ),
        (
            "restaurants:\n  - short_name: lb\n    name: Le Bernardin\n    stars: 3\n    platform: resy\n    resy_venue_id: 1",
            "restaurant #1 (lb): missing 'address'",
        ),
        (
            "restaurants:\n  - short_name: lb\n    name: Le Bernardin\n    address: x\n    stars: 3\n    platform: resy\n    resy_venue_id: 1",
            "restaurant #1 (lb): missing 'cuisine'",
        ),
        (
            "restaurants:\n  - short_name: lb\n    name: Le Bernardin\n    address: x\n    cuisine: x\n    stars: 4\n    platform: resy\n    resy_venue_id: 1",
            "restaurant #1 (lb): 'stars' must be 1, 2 or 3",
        ),
        (
            "restaurants:\n  - short_name: lb\n    name: Le Bernardin\n    address: x\n    cuisine: x\n    stars: 3\n    platform: resy",
            "restaurant #1 (lb): a resy restaurant needs an integer 'resy_venue_id'",
        ),
        (
            "restaurants:\n  - short_name: ps\n    name: Per Se\n    address: x\n    cuisine: x\n    stars: 3\n    platform: tock",
            "restaurant #1 (ps): needs a 'booking_url' or a 'phone'",
        ),
        (
            "restaurants:\n  - short_name: ps\n    name: Per Se\n    address: x\n    cuisine: x\n    stars: 3\n    platform: fax\n    phone: '1'",
            "restaurant #1 (ps): unknown 'platform' 'fax'",
        ),
        (
            "restaurants:\n  - short_name: Le Bernardin\n    name: Le Bernardin\n    address: x\n    cuisine: x\n    stars: 3\n    platform: resy\n    resy_venue_id: 1",
            "'short_name' must be lowercase letters, digits and hyphens",
        ),
        (
            ("restaurants:\n"
            "  - {short_name: lb, name: A, address: x, cuisine: x, stars: 3, platform: resy, resy_venue_id: 1}\n"
            "  - {short_name: lb, name: B, address: x, cuisine: x, stars: 2, platform: resy, resy_venue_id: 2}"),
            "restaurant #2 (lb): duplicate 'short_name'",
        ),
    ],
)
def test_a_malformed_restaurant_list_stops_start_up_with_a_clear_message(tmp_path, text, message):
    path = write(tmp_path, text)

    with pytest.raises(RestaurantListError) as error:
        load_restaurants(path)

    assert message in str(error.value)
    assert str(path) in str(error.value)


def test_start_up_stops_with_the_message_when_the_list_is_malformed(tmp_path, capsys):
    from nyc_michelin.__main__ import main

    path = write(tmp_path, "restaurants:\n  - short_name: ps\n    name: Per Se\n    address: x\n    cuisine: x\n    stars: 3\n    platform: tock")

    with pytest.raises(SystemExit) as stopped:
        main(["--restaurants", str(path), "--db", str(tmp_path / "t.sqlite3")])

    assert stopped.value.code != 0
    assert "restaurant #1 (ps): needs a 'booking_url' or a 'phone'" in capsys.readouterr().err


def test_a_missing_restaurant_list_stops_start_up_with_a_clear_message(tmp_path):
    with pytest.raises(RestaurantListError, match="cannot read"):
        load_restaurants(tmp_path / "nope.yaml")
