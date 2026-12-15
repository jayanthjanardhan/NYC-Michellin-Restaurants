"""Seam 2: the Resy reader against saved real Resy responses.

Fixtures in tests/fixtures/resy/ are real api.resy.com responses for Crown Shy
(venue 10726), captured 2026-12-14 with per-visitor fields stripped. A failure
here means Resy changed its API, not that the tracker's rules are wrong.
"""

from datetime import date, time
from pathlib import Path

import pytest
import requests
import responses

from nyc_michelin.resy import HttpResyReader, ReadFailed, booking_link

FIXTURES = Path(__file__).parent / "fixtures" / "resy"
CALENDAR_URL = "https://api.resy.com/4/venue/calendar"
FIND_URL = "https://api.resy.com/4/find"
CROWN_SHY = 10726


def saved(name: str) -> str:
    return (FIXTURES / name).read_text()


@pytest.fixture
def resy():
    with responses.RequestsMock() as mock:
        yield mock


@pytest.fixture
def reader():
    return HttpResyReader()


def test_calendar_response_becomes_available_dates_per_party_size(resy, reader):
    resy.get(CALENDAR_URL, body=saved("calendar_crown_shy_party_2.json"), content_type="application/json")

    dates = reader.read_calendar(CROWN_SHY, 2, date(2026, 12, 14), date(2027, 3, 13))

    assert len(dates) == 24
    assert date(2026, 12, 15) in dates
    assert date(2027, 1, 11) in dates
    # closed, sold-out and Christmas closures are not available
    for not_open in [date(2026, 12, 14), date(2026, 12, 24), date(2026, 12, 25), date(2026, 12, 31), date(2027, 1, 10)]:
        assert not_open not in dates
    request = resy.calls[0].request
    assert "venue_id=10726" in request.url
    assert "num_seats=2" in request.url
    assert "start_date=2026-12-14" in request.url
    assert "end_date=2027-03-13" in request.url


def test_times_response_becomes_open_slots_at_new_york_times(resy, reader):
    resy.get(FIND_URL, body=saved("find_crown_shy_2026-12-15_party_2.json"), content_type="application/json")

    times = reader.read_times(CROWN_SHY, date(2026, 12, 15), 2)

    assert times == [
        time(11, 30), time(11, 45), time(12, 0), time(12, 15), time(12, 30), time(12, 45),
        time(13, 0), time(13, 15), time(13, 30), time(13, 45),
        time(17, 30), time(17, 45), time(18, 0), time(18, 15),
        time(19, 30), time(19, 45), time(20, 0), time(20, 15), time(20, 30), time(20, 45),
        time(21, 0), time(21, 15), time(21, 30),
    ]
    request = resy.calls[0].request
    assert "venue_id=10726" in request.url
    assert "day=2026-12-15" in request.url
    assert "party_size=2" in request.url


def test_calendar_with_no_availability_is_a_successful_read_with_no_dates(resy, reader):
    resy.get(CALENDAR_URL, body=saved("calendar_crown_shy_beyond_release.json"), content_type="application/json")

    assert reader.read_calendar(CROWN_SHY, 2, date(2027, 2, 1), date(2027, 3, 13)) == set()


def test_times_for_a_sold_out_date_is_a_successful_read_with_no_slots(resy, reader):
    resy.get(FIND_URL, body=saved("find_crown_shy_2026-12-31_party_2_sold_out.json"), content_type="application/json")

    assert reader.read_times(CROWN_SHY, date(2026, 12, 31), 2) == []


def read_calendar(reader):
    return reader.read_calendar(CROWN_SHY, 2, date(2026, 12, 14), date(2027, 3, 13))


def read_times(reader):
    return reader.read_times(CROWN_SHY, date(2026, 12, 15), 2)


BOTH_READS = pytest.mark.parametrize(
    "url, read", [(CALENDAR_URL, read_calendar), (FIND_URL, read_times)], ids=["calendar", "times"]
)

# PerimeterX-style block page: HTML where JSON was expected.
BLOCK_PAGE = "<!DOCTYPE html><html><head><title>Access to this page has been denied.</title></head></html>"


@BOTH_READS
@pytest.mark.parametrize(
    "status, body",
    [
        (400, saved("error_400_invalid_num_seats.json")),
        (403, BLOCK_PAGE),
        (429, '{"message": "Too Many Requests"}'),
        (500, '{"message": "Internal Server Error"}'),
        (503, ""),
    ],
    ids=["400", "403", "429", "500", "503"],
)
def test_an_http_error_is_a_failed_read(resy, reader, url, read, status, body):
    resy.get(url, body=body, status=status)

    with pytest.raises(ReadFailed, match=str(status)):
        read(reader)


@BOTH_READS
@pytest.mark.parametrize(
    "error",
    [requests.exceptions.ConnectTimeout(), requests.exceptions.ReadTimeout(), requests.exceptions.ConnectionError()],
    ids=["connect-timeout", "read-timeout", "connection-error"],
)
def test_a_timeout_or_network_error_is_a_failed_read(resy, reader, url, read, error):
    resy.get(url, body=error)

    with pytest.raises(ReadFailed):
        read(reader)


@pytest.mark.parametrize(
    "body",
    [
        BLOCK_PAGE,
        "",
        "[]",
        "null",
        '{"last_calendar_day": "2027-01-11"}',
        '{"scheduled": null}',
        '{"scheduled": [{"date": "2026-12-15"}]}',
        '{"scheduled": [{"date": "15/12/2026", "inventory": {"reservation": "available"}}]}',
        '{"scheduled": [{"inventory": {"reservation": "available"}}]}',
    ],
    ids=["html", "empty", "list", "null", "no-scheduled", "scheduled-null", "no-inventory", "bad-date", "no-date"],
)
def test_an_unexpected_calendar_shape_is_a_failed_read(resy, reader, body):
    resy.get(CALENDAR_URL, body=body, status=200)

    with pytest.raises(ReadFailed):
        read_calendar(reader)


@pytest.mark.parametrize(
    "body",
    [
        BLOCK_PAGE,
        "{}",
        '{"results": {}}',
        '{"results": {"venues": []}}',
        '{"results": {"venues": [{"venue": {"id": {"resy": 99999}}, "slots": []}]}}',
        '{"results": {"venues": [{"venue": {"id": {"resy": 10726}}}]}}',
        '{"results": {"venues": [{"venue": {"id": {"resy": 10726}}, "slots": [{"date": {}}]}]}}',
        '{"results": {"venues": [{"venue": {"id": {"resy": 10726}}, "slots": [{"date": {"start": "7:30 PM"}}]}]}}',
        '{"results": {"venues": [{"venue": {"id": {"resy": 10726}}, "slots": [{"date": {"start": "2026-12-16 19:30:00"}}]}]}}',
    ],
    ids=["html", "empty-object", "no-venues", "venues-empty", "other-venue", "no-slots", "slot-no-start", "bad-start", "other-day"],
)
def test_an_unexpected_times_shape_is_a_failed_read(resy, reader, body):
    resy.get(FIND_URL, body=body, status=200)

    with pytest.raises(ReadFailed):
        read_times(reader)


def test_calendar_read_for_party_of_three_asks_resy_for_three_seats(resy, reader):
    resy.get(CALENDAR_URL, body=saved("calendar_crown_shy_party_3.json"), content_type="application/json")

    dates = reader.read_calendar(CROWN_SHY, 3, date(2026, 12, 14), date(2027, 3, 13))

    assert len(dates) == 24
    assert date(2027, 1, 10) not in dates
    assert "num_seats=3" in resy.calls[0].request.url


def test_booking_link_opens_resy_on_the_restaurant_date_and_party_size():
    assert booking_link(CROWN_SHY, date(2026, 12, 15), 2) == "https://resy.com/link?venue_id=10726&date=2026-12-15&seats=2"
    assert booking_link(1387, date(2027, 1, 3), 3) == "https://resy.com/link?venue_id=1387&date=2027-01-03&seats=3"
