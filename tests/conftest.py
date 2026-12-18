from pathlib import Path

import pytest
from seam1 import Tracker

from nyc_michelin.restaurants import load_restaurants

SHIPPED_LIST = Path(__file__).resolve().parent.parent / "restaurants.yaml"


@pytest.fixture(scope="session")
def shipped_restaurants():
    """The restaurant list the app ships with, `restaurants.yaml` at the repo root."""
    return load_restaurants(SHIPPED_LIST)


@pytest.fixture
def tracker(tmp_path):
    """Factory for a Seam 1 `Tracker` backed by a throwaway SQLite file."""

    def make(restaurants, now):
        return Tracker(tmp_path / "tracker.sqlite3", restaurants, now)

    return make
