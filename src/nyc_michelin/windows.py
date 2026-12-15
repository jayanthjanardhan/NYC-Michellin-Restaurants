"""New York time and the date windows the rules use (SPEC §7.2 rule 9)."""

from __future__ import annotations

from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

NEW_YORK = ZoneInfo("America/New_York")

PARTY_SIZES = (2, 3)
# Tracking Window: today plus the next 89 days (90 days).
TRACKING_WINDOW_DAYS = 90
# Alert Window: today plus the next 13 days (14 days). Also the Board's page size.
ALERT_WINDOW_DAYS = 14
# Preferred Seating, both ends included: dinner every day, lunch on Saturday and
# Sunday only (Friday is a weekday).
DINNER = (time(17, 0), time(20, 0))
WEEKEND_LUNCH = (time(12, 0), time(15, 0))
SATURDAY, SUNDAY = 5, 6


def ny_today(now: datetime) -> date:
    """Today's date in New York for an aware `now`."""
    return now.astimezone(NEW_YORK).date()


def tracking_window(now: datetime) -> tuple[date, date]:
    """First and last date (inclusive) of the Tracking Window."""
    today = ny_today(now)
    return today, today + timedelta(days=TRACKING_WINDOW_DAYS - 1)


def in_alert_window(day: date, now: datetime) -> bool:
    """Whether `day` is in the Alert Window: today plus the next 13 days, New York time."""
    today = ny_today(now)
    return today <= day < today + timedelta(days=ALERT_WINDOW_DAYS)


def is_preferred_seating(day: date, seating_time: time) -> bool:
    """Whether a seating time is Preferred Seating on that date (SPEC §7.2)."""
    windows = [DINNER, WEEKEND_LUNCH] if day.weekday() in (SATURDAY, SUNDAY) else [DINNER]
    return any(start <= seating_time <= end for start, end in windows)
