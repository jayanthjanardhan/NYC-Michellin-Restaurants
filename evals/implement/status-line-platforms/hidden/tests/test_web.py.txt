"""The web app serves the page built from the Page view (a thin smoke test; HTML is not tested in detail)."""

import re
from datetime import date

from nyc_michelin.web import create_app
from seam1 import ny, restaurant


def test_web_app_serves_the_board(tracker):
    t = tracker(
        [restaurant("le-bernardin", stars=3, name="Le Bernardin"), restaurant("crown-shy", name="Crown Shy")],
        now=ny(2026, 12, 14, 10, 0),
    )
    t.resy.open("le-bernardin", date(2026, 12, 15), "19:00")
    t.resy.open("le-bernardin", date(2026, 12, 15), "19:30", party_size=3)
    t.check()

    app = create_app(t.db_path, t.restaurants, clock=lambda: t.now)
    response = app.test_client().get("/")

    assert response.status_code == 200
    html = response.get_data(as_text=True)
    assert html.index("Le Bernardin") < html.index("Crown Shy")
    assert 'data-day="2026-12-15" data-count="2"' in html


def test_web_app_shows_an_alert_card_with_a_book_link(tracker):
    t = tracker([restaurant("le-bernardin", stars=3, name="Le Bernardin")], now=ny(2026, 12, 14, 10, 0))
    t.check()
    t.advance(minutes=5)
    t.resy.open("le-bernardin", date(2026, 12, 18), "19:00")
    t.check()

    app = create_app(t.db_path, t.restaurants, clock=lambda: t.now)
    html = app.test_client().get("/").get_data(as_text=True)

    venue_id = t.restaurants[0].resy_venue_id
    assert "<title>(1) NYC Michelin</title>" in html
    assert 'class="alert-card unseen"' in html
    assert f'href="https://resy.com/link?venue_id={venue_id}&amp;date=2026-12-18&amp;seats=2"' in html


def _two_alerts_and_a_visit_between(tracker):
    t = tracker([restaurant("le-bernardin", stars=3, name="Le Bernardin")], now=ny(2026, 12, 14, 10, 0))
    t.check()
    t.advance(minutes=5)
    t.resy.open("le-bernardin", date(2026, 12, 18), "19:00")
    t.check()
    t.advance(minutes=5)
    last_visit = t.now
    t.advance(minutes=5)
    t.resy.open("le-bernardin", date(2026, 12, 19), "19:00")
    t.check()
    return t, last_visit


def test_the_browsers_last_visit_cookie_selects_the_unseen_cards(tracker):
    t, last_visit = _two_alerts_and_a_visit_between(tracker)
    client = create_app(t.db_path, t.restaurants, clock=lambda: t.now).test_client()

    client.set_cookie("last_visit", last_visit.isoformat())
    html = client.get("/").get_data(as_text=True)

    assert "<title>(1) NYC Michelin</title>" in html
    assert html.count('class="alert-card unseen"') == 2  # once in the strip, once in the 15-day list
    assert html.count('class="alert-card"') == 1  # the seen Alert, in the 15-day list only
    outlined = re.findall(r'<td data-day="([\d-]+)"[^>]*>\s*<a class="cell c1 has-unseen-alert"', html)
    assert outlined == ["2026-12-19"]


def test_mark_all_seen_carries_the_moment_the_page_was_built(tracker):
    t, _ = _two_alerts_and_a_visit_between(tracker)
    client = create_app(t.db_path, t.restaurants, clock=lambda: t.now).test_client()

    html = client.get("/").get_data(as_text=True)

    assert "<title>(2) NYC Michelin</title>" in html
    assert f'data-mark-seen-at="{t.now.isoformat()}"' in html
    assert "Mark all seen" in html
    assert "Show all Alerts, 15 days" in html


def test_an_unreadable_last_visit_cookie_counts_as_no_visit(tracker):
    t, _ = _two_alerts_and_a_visit_between(tracker)
    client = create_app(t.db_path, t.restaurants, clock=lambda: t.now).test_client()

    client.set_cookie("last_visit", "yesterday-ish")
    html = client.get("/").get_data(as_text=True)

    assert "<title>(2) NYC Michelin</title>" in html


def test_web_app_pages_filters_and_shows_a_cells_times_and_offline_rows(tracker):
    t = tracker(
        [
            restaurant("le-bernardin", stars=3, name="Le Bernardin"),
            restaurant("per-se", stars=3, platform="tock", name="Per Se", booking_url="https://www.exploretock.com/perse"),
            restaurant("oxomoco", platform="phone", name="Oxomoco", phone="718-349-6500"),
        ],
        now=ny(2026, 12, 14, 10, 0),
    )
    t.resy.open("le-bernardin", date(2026, 12, 29), "19:00", party_size=2)
    t.resy.open("le-bernardin", date(2026, 12, 29), "21:30", party_size=3)
    t.check()
    client = create_app(t.db_path, t.restaurants, clock=lambda: t.now).test_client()
    venue_id = t.restaurants[0].resy_venue_id

    html = client.get("/?page=1&party=3&cell=le-bernardin/2026-12-29").get_data(as_text=True)

    assert 'data-day="2026-12-29" data-count="1"' in html
    assert 'href="/?page=0&amp;party=3"' in html and 'href="/?page=2&amp;party=3"' in html
    assert f'href="https://resy.com/link?venue_id={venue_id}&amp;date=2026-12-29&amp;seats=3"' in html
    assert f"seats=2" not in html.split('class="cell-detail"')[1].split("</section>")[0]
    assert "https://www.exploretock.com/perse" in html and "718-349-6500" in html
    assert html.index("Le Bernardin") < html.index("Per Se") < html.index("Oxomoco")

    pref = client.get("/?page=1&cell=le-bernardin/2026-12-29").get_data(as_text=True)
    assert 'class="chip pref"' in pref  # 7:00 pm is Preferred Seating

    assert client.get("/?page=nonsense&party=7").status_code == 200


def test_web_app_shows_the_status_line_and_the_banner_while_resy_is_failing(tracker):
    t = tracker([restaurant("le-bernardin", stars=3, name="Le Bernardin")], now=ny(2026, 12, 14, 10, 0))
    t.check()
    app = create_app(t.db_path, t.restaurants, clock=lambda: t.now)

    html = app.test_client().get("/").get_data(as_text=True)
    assert "Resy checked just now" in html
    assert "not checked" not in html  # no Offline Restaurants on the list
    assert 'class="failure-banner"' not in html

    t.resy.fail("le-bernardin")
    for _ in range(3):
        t.advance(minutes=5)
        t.check()
    html = app.test_client().get("/").get_data(as_text=True)
    assert 'class="failure-banner"' in html
    assert html.index('class="failure-banner"') < html.index("<header")
