"""Restaurant list loader: the hand-maintained `restaurants.yaml`, loaded at start-up.

A malformed list raises `RestaurantListError`, whose message names the file,
the entry and the problem; start-up prints it and stops.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path

import yaml

# Every platform a restaurant can be on, and its name as the page shows it.
# The one place platforms are listed: the loader, Page view and template use it.
PLATFORM_NAMES = {
    "resy": "Resy",
    "tock": "Tock",
    "opentable": "OpenTable",
    "sevenrooms": "SevenRooms",
    "phone": "phone only",
    "unknown": "platform unknown",
}
PLATFORMS = tuple(PLATFORM_NAMES)
# Platforms the tracker reads. Every other platform is an Offline Restaurant.
CHECKED_PLATFORMS = ("resy",)
# Booking sites the tracker doesn't read: "Book on <name>", and named on the status line.
UNCHECKED_BOOKING_PLATFORMS = ("tock", "opentable", "sevenrooms")

_SHORT_NAME = re.compile(r"^[a-z0-9]+(-[a-z0-9]+)*$")


class RestaurantListError(Exception):
    """The restaurant list can't be used; the message says why."""


@dataclass(frozen=True)
class Restaurant:
    """A Tracked Restaurant. `short_name` is the stable key history refers to."""

    short_name: str
    name: str
    address: str  # street address; the Board links it to Google Maps
    cuisine: str  # as the MICHELIN Guide labels it, e.g. Contemporary or Japanese
    stars: int
    platform: str
    resy_venue_id: int | None = None
    booking_url: str | None = None
    phone: str | None = None

    @property
    def is_checked(self) -> bool:
        """True when Checks read it; False for an Offline Restaurant."""
        return self.platform in CHECKED_PLATFORMS


def load_restaurants(path: str | Path) -> list[Restaurant]:
    path = Path(path)
    try:
        text = path.read_text()
    except OSError as error:
        raise RestaurantListError(f"{path}: cannot read the restaurant list ({error})") from error
    try:
        data = yaml.safe_load(text)
    except yaml.YAMLError as error:
        raise RestaurantListError(f"{path}: not valid YAML ({error})") from error
    if not isinstance(data, dict) or not isinstance(data.get("restaurants"), list):
        raise RestaurantListError(f"{path}: expected a top-level 'restaurants' list")

    restaurants: list[Restaurant] = []
    seen: set[str] = set()
    for number, entry in enumerate(data["restaurants"], start=1):
        restaurant = _parse_entry(path, number, entry)
        if restaurant.short_name in seen:
            raise RestaurantListError(
                f"{path}: restaurant #{number} ({restaurant.short_name}): duplicate 'short_name'"
            )
        seen.add(restaurant.short_name)
        restaurants.append(restaurant)
    return restaurants


def _parse_entry(path: Path, number: int, entry: object) -> Restaurant:
    if not isinstance(entry, dict):
        raise RestaurantListError(f"{path}: restaurant #{number}: expected a mapping of fields")
    label = entry.get("short_name") or entry.get("name") or "?"

    def fail(problem: str) -> RestaurantListError:
        return RestaurantListError(f"{path}: restaurant #{number} ({label}): {problem}")

    for field in ("short_name", "name", "address", "cuisine", "stars", "platform"):
        if entry.get(field) in (None, ""):
            raise fail(f"missing '{field}'")
    short_name = str(entry["short_name"])
    if not _SHORT_NAME.match(short_name):
        raise fail("'short_name' must be lowercase letters, digits and hyphens")
    stars = entry["stars"]
    if stars not in (1, 2, 3) or isinstance(stars, bool):
        raise fail("'stars' must be 1, 2 or 3")
    platform = entry["platform"]
    if platform not in PLATFORMS:
        raise fail(f"unknown 'platform' '{platform}' (expected one of {', '.join(PLATFORMS)})")

    venue_id = entry.get("resy_venue_id")
    booking_url = entry.get("booking_url")
    phone = entry.get("phone")
    if platform == "resy":
        if not isinstance(venue_id, int) or isinstance(venue_id, bool):
            raise fail("a resy restaurant needs an integer 'resy_venue_id'")
    elif not booking_url and not phone:
        raise fail("needs a 'booking_url' or a 'phone'")

    return Restaurant(
        short_name=short_name,
        name=str(entry["name"]),
        address=str(entry["address"]),
        cuisine=str(entry["cuisine"]),
        stars=stars,
        platform=platform,
        resy_venue_id=venue_id,
        booking_url=str(booking_url) if booking_url else None,
        phone=str(phone) if phone else None,
    )
