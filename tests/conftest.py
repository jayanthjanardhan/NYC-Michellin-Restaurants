import pytest

from seam1 import Tracker


@pytest.fixture
def tracker(tmp_path):
    """Factory for a Seam 1 `Tracker` backed by a throwaway SQLite file."""

    def make(restaurants, now):
        return Tracker(tmp_path / "tracker.sqlite3", restaurants, now)

    return make
