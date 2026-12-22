"""Each Board row shows the restaurant's cuisine right after its address (#85)."""

import re

from seam1 import ny, restaurant

from nyc_michelin.web import create_app


def test_the_board_shows_a_cuisine_column_after_address_on_resy_and_offline_rows(tracker):
    t = tracker(
        [
            restaurant("le-bernardin", stars=3, cuisine="Seafood"),
            restaurant("restaurant-yuu", platform="phone", cuisine="French Contemporary", phone="1"),
        ],
        now=ny(2026, 12, 14, 10, 0),
    )
    html = create_app(t.db_path, t.restaurants, clock=lambda: t.now).test_client().get("/").get_data(as_text=True)

    assert re.search(r'<th class="address">Address</th>\s*<th class="cuisine">Cuisine</th>', html)
    for short_name, cuisine in [("le-bernardin", "Seafood"), ("restaurant-yuu", "French Contemporary")]:
        row = html.split(f'data-restaurant="{short_name}">')[1].split("</tr>")[0]
        assert re.search(rf'</a></td>\s*<td class="cuisine">{cuisine}</td>', row), row
    offline = html.split('data-restaurant="restaurant-yuu">')[1].split("</tr>")[0]
    assert re.search(r'<td class="cuisine">French Contemporary</td>\s*<td colspan=', offline), offline
