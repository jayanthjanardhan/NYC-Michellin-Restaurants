"""Each Board row shows the restaurant's address, linked to Google Maps (#46)."""

import re

from seam1 import ny, restaurant

from nyc_michelin.page import maps_link
from nyc_michelin.web import create_app

MAPS = "https://www.google.com/maps/search/?api=1&query="


def test_the_maps_link_searches_for_the_name_and_address_encoded():
    # The '#' would cut the query short unencoded; the "'" and 'ō' must survive too.
    assert maps_link("Restaurant Yuu", "55 Nassau Ave., #1A, Brooklyn, NY 11222") == (
        MAPS + "Restaurant%20Yuu%2C%2055%20Nassau%20Ave.%2C%20%231A%2C%20Brooklyn%2C%20NY%2011222"
    )
    assert maps_link("L'Abeille", "412 Greenwich St.") == MAPS + "L%27Abeille%2C%20412%20Greenwich%20St."
    assert maps_link("Jōji", "1 Vanderbilt Ave.") == MAPS + "J%C5%8Dji%2C%201%20Vanderbilt%20Ave."


def test_the_board_shows_an_address_column_after_restaurant_on_resy_and_offline_rows(tracker):
    t = tracker(
        [
            restaurant("le-bernardin", stars=3, name="Le Bernardin", address="155 W. 51st St., New York, NY 10019"),
            restaurant(
                "restaurant-yuu",
                platform="phone",
                name="Restaurant Yuu",
                address="55 Nassau Ave., #1A, Brooklyn, NY 11222",
                phone="1",
            ),
        ],
        now=ny(2026, 12, 14, 10, 0),
    )
    html = create_app(t.db_path, t.restaurants, clock=lambda: t.now).test_client().get("/").get_data(as_text=True)

    assert re.search(r'<th class="name">Restaurant</th>\s*<th class="address">Address</th>', html)
    for short_name, name, address in [
        ("le-bernardin", "Le Bernardin", "155 W. 51st St., New York, NY 10019"),
        ("restaurant-yuu", "Restaurant Yuu", "55 Nassau Ave., #1A, Brooklyn, NY 11222"),
    ]:
        row = html.split(f'data-restaurant="{short_name}">')[1].split("</tr>")[0]
        link = maps_link(name, address).replace("&", "&amp;")
        assert re.search(
            rf'</th>\s*<td class="address"><a href="{re.escape(link)}" target="_blank" rel="noopener">'
            rf"{re.escape(address)}</a></td>",
            row,
        ), row
