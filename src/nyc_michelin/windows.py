"""New York time and the date windows the rules use (SPEC §7.2 rule 9)."""

from __future__ import annotations

from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

NEW_YORK = ZoneInfo("America/New_York")

PARTY_SIZES = (2, 3)
# Tracking Window: today plus the next 89 days (90 days).
TRACKING_WINDOW_DAYS = 90
# Alert Window: today plus the next 13 days (14 days). Also the Board's page size.
ALERT_WINDOW_DAYS = 14


def ny_today(now: datetime) -> date:
    """Today's date in New York for an aware `now`."""
    return now.astimezone(NEW_YORK).date()


def tracking_window(now: datetime) -> tuple[date, date]:
    """First and last date (inclusive) of the Tracking Window."""
    today = ny_today(now)
    return today, today + timedelta(days=TRACKING_WINDOW_DAYS - 1)
