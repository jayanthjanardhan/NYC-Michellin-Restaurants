"""The web app serves the page built from the Page view (a thin smoke test; HTML is not tested in detail)."""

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
