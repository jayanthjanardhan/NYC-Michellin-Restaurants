# Ticket #46: Show each restaurant's address on the Board, linked to Google Maps

## What

Add an **Address** column to the Board, right after the **Restaurant** column. Each cell shows the restaurant's street address as a link that opens it in **Google Maps**, so the owner can see where a restaurant is in one click.

## Decided with the owner

- **Every row gets an address**: the Resy rows and the Offline Restaurant rows at the bottom of the Board, all 71.
- **Link target: Google Maps** (opens in a new tab, `target="_blank" rel="noopener"` like the existing Book links).
- **The addresses are given below**, looked up on 18 Dec 2026. Don't look them up again or change them. Use them as written.

## Suggested shape (explore: check this against the code)

- `restaurants.yaml`: a new **`address`** field on every restaurant, documented in the field list at the top of the file. Required, so a missing one fails start-up like any other malformed entry.
- `src/nyc_michelin/restaurants.py`: parse and carry `address`.
- `src/nyc_michelin/templates/board.html`: a new `<th>Address</th>` after `<th class="name">Restaurant</th>`, and a matching cell in both the Resy rows and the Offline rows (the offline `colspan` cell stays after it).
- Link: `https://www.google.com/maps/search/?api=1&query=<URL-encoded "name, address">`. Adding the name helps Google land on the restaurant, not just the building, since some share one (Per Se and Masa; Saga and Crown Shy; bōm and Oiji Mi; L'Abeille and Muku; Jōji and Le Pavillon).
- Tests: the Board shows the address cell, with the right encoded link, for a Resy row and an Offline row; a restaurant without `address` fails to load.

## Acceptance criteria

- [ ] All 71 restaurants in `restaurants.yaml` have the `address` below.
- [ ] The Board has an Address column immediately after Restaurant, on every row.
- [ ] Each address is a link that opens Google Maps for that restaurant in a new tab.
- [ ] A restaurant with no `address` stops start-up with a clear error.
- [ ] ruff is clean, and the tests pass within the pre-commit limit.

## Open question for explore

The Board already has one column per day and a sticky Restaurant column. A long address column (e.g. Jean-Georges) pushes the day columns right. Should the address wrap, be truncated, or go on a narrower second line? Pick something sensible, or flag it.

## Addresses (short_name → address)

Source: each restaurant's MICHELIN Guide page, except Joo Ok, which comes from the restaurant's own site and Apple Maps.

| short_name | address |
|---|---|
| eleven-madison-park | 11 Madison Ave., New York, NY 10010 |
| jungsik | 2 Harrison St., New York, NY 10013 |
| le-bernardin | 155 W. 51st St., New York, NY 10019 |
| per-se | 10 Columbus Circle, New York, NY 10019 |
| sushi-sho | 3 E. 41st St., New York, NY 10017 |
| aquavit | 65 E. 55th St., New York, NY 10022 |
| aska | 47 S. 5th St., Brooklyn, NY 11249 |
| atera | 77 Worth St., New York, NY 10013 |
| atomix | 104 E. 30th St., New York, NY 10016 |
| cesar | 333 Hudson St., New York, NY 10013 |
| chefs-table-at-brooklyn-fare | 431 W. 37th St., New York, NY 10018 |
| frevo | 48 W. 8th St., New York, NY 10011 |
| gabriel-kreuther | 41 W. 42nd St., New York, NY 10036 |
| jean-georges | 1 Central Park West, New York, NY 10023 |
| joo-ok | 22 W. 32nd St., 16th Fl., New York, NY 10001 |
| masa | 10 Columbus Circle, Ste. 401, New York, NY 10019 |
| odo | 17 W. 20th St., New York, NY 10011 |
| saga | 70 Pine St., New York, NY 10005 |
| sushi-noz | 181 E. 78th St., New York, NY 10075 |
| the-modern | 9 W. 53rd St., New York, NY 10019 |
| bar-miller | 620 E. 6th St., New York, NY 10009 |
| bridges | 9 Chatham Sq., New York, NY 10038 |
| corima | 3 Allen St., New York, NY 10002 |
| crown-shy | 70 Pine St., New York, NY 10005 |
| cynthia | 32 Jones St., New York, NY 10014 |
| dirt-candy | 86 Allen St., New York, NY 10002 |
| estela | 47 E. Houston St., New York, NY 10012 |
| family-meal-at-blue-hill | 75 Washington Pl., New York, NY 10011 |
| huso | 323A Greenwich St., New York, NY 10013 |
| jeju-noodle-bar | 679 Greenwich St., New York, NY 10014 |
| kosaka | 220 W. 13th St., New York, NY 10011 |
| labeille | 412 Greenwich St., New York, NY 10013 |
| manhatta | 28 Liberty St., New York, NY 10005 |
| muku | 412 Greenwich St., New York, NY 10013 |
| oresh | 450 W. Broadway, New York, NY 10012 |
| semma | 60 Greenwich Ave., New York, NY 10011 |
| sixty-three-clinton | 63 Clinton St., New York, NY 10002 |
| sushi-nakazawa | 23 Commerce St., New York, NY 10014 |
| torien | 292 Elizabeth St., New York, NY 10012 |
| torrisi | 275 Mulberry St., New York, NY 10012 |
| tsukimi | 288 E. 10th St., New York, NY 10003 |
| yamada | 16 Elizabeth St., New York, NY 10013 |
| yoshino | 342 Bowery, New York, NY 10012 |
| bom | 17 W. 19th St., New York, NY 10011 |
| casa-mono | 52 Irving Pl., New York, NY 10003 |
| cote | 16 W. 22nd St., New York, NY 10010 |
| gramercy-tavern | 42 E. 20th St., New York, NY 10003 |
| jua | 36 E. 22nd St., New York, NY 10010 |
| noda | 37 W. 20th St., New York, NY 10011 |
| noz-17 | 458 W. 17th St., New York, NY 10011 |
| oiji-mi | 17 W. 19th St., New York, NY 10011 |
| rezdora | 27 E. 20th St., New York, NY 10003 |
| cafe-boulud | 100 E. 63rd St., New York, NY 10065 |
| daniel | 60 E. 65th St., New York, NY 10065 |
| essential-by-christophe | 103 W. 77th St., New York, NY 10024 |
| joji | 1 Vanderbilt Ave., New York, NY 10017 |
| kochi | 652 Tenth Ave., New York, NY 10036 |
| le-pavillon | 1 Vanderbilt Ave., New York, NY 10017 |
| mari | 679 Ninth Ave., New York, NY 10036 |
| noksu | 49 W. 32nd St., New York, NY 10001 |
| tempura-matsui | 222 E. 39th St., New York, NY 10016 |
| yingtao | 805 9th Ave., New York, NY 10019 |
| yugin | 767 5th Ave., New York, NY 10153 |
| arthur | 132 Franklin St., Brooklyn, NY 11222 |
| francie | 136 Broadway, Brooklyn, NY 11249 |
| i-cavallini | 284 Grand St., Brooklyn, NY 11211 |
| oxomoco | 128 Greenpoint Ave., Brooklyn, NY 11222 |
| restaurant-yuu | 55 Nassau Ave., #1A, Brooklyn, NY 11222 |
| shota-omakase | 50 S. 3rd St., Brooklyn, NY 11249 |
| the-four-horsemen | 295 Grand St., Brooklyn, NY 11211 |
| meju | 5-28 49th Ave., Queens, NY 11101 |



## Interface (added for the eval)

The tests use `nyc_michelin.page.maps_link(name, address) -> str`: the Google Maps search link for a restaurant's name and address.
