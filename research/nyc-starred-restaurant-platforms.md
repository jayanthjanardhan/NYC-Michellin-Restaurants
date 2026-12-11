# Which booking platform does each NYC starred restaurant use?

Research for issue #2 (map: #1). Researched 2026-12-11.

> Note: the map issue says vocabulary lives in `GLOSSARY.md`, but that file does not exist on `main` yet. This note uses the terms as the map issue writes them: **Tracked Restaurant** (a NYC restaurant with 1, 2 or 3 Michelin stars) and **Offline Restaurant** (a Tracked Restaurant you can't book on Resy, Tock or OpenTable).

## Answer in brief

- **Guide edition:** MICHELIN Guide New York **2025** (Northeast Cities selection, stars revealed **18–19 Nov 2025**). As of 11 Dec 2026 this is still the current edition. **The 2026 stars are revealed on 14 Dec 2026** (Glasshouse, Manhattan), three days after this research, so expect the list to change soon. ([Michelin, 2025 NYC stars](https://guide.michelin.com/ie/en/article/michelin-guide-ceremony/all-the-stars-in-the-michelin-guide-to-new-york-city-2025); [Philadelphia Inquirer on the 2026 ceremony date](https://www.inquirer.com/food/restaurants/michelin-2026-announcement-restaurants-new-york-20260811.html))
- **Count:** **69 Tracked Restaurants**: 5 with three stars, 14 with two, 50 with one. ([Michelin "all starred" list for New York, pages 1–2](https://guide.michelin.com/us/en/new-york-state/new-york/restaurants/all-starred))
- **Platforms:**

  | Platform | Count |
  |---|---|
  | Resy | 30 |
  | Tock | 16 |
  | OpenTable | 16 |
  | SevenRooms | 6 |
  | Unknown (Oxomoco) | 1 |
  | Own site only / phone only | 0 confirmed |

  Resy, Tock and OpenTable together cover 62 of 69 (90%).
- **Offline Restaurants:** the **6 SevenRooms restaurants** (Sushi Noz, Noz 17, Meju, Semma, YingTao, Rezdôra) plus **Oxomoco** (platform unknown). No restaurant was found to be phone-only or to use only its own site.

## Method and confidence

- The star list and counts come from guide.michelin.com (both result pages, fetched 2026-12-11). Star counts add up to the page's own filter totals (5 / 14 / 50).
- Platforms come mostly from each restaurant's **own homepage or reservations page**. I fetched the HTML and read the booking link or widget it embeds (Resy `widgets.resy.com` or a venue link, `exploretock.com/<slug>`, an OpenTable `rid=`, `sevenrooms.com/explore/<slug>`, or a BentoBox `reservation-service=` attribute). These are marked **site** below.
- Where the restaurant's site could not be fetched or showed nothing, I used the booking platform's own page or the platform's editorial (the Resy blog). These are marked **platform** or **secondary**, and **secondary** rows are flagged.
- Tock and OpenTable block automated fetches (Cloudflare and timeouts), so I could not confirm Tock or OpenTable pages live. Resy venue pages need JavaScript to render.

**Confidence:** H = the restaurant's own site links the platform. M = the platform's own page, or the site plus some conflicting signal. L = secondary sources only.

## The list (69)

### Three stars (5)

| Restaurant | Platform | Booking URL / phone | Source | Conf. |
|---|---|---|---|---|
| Eleven Madison Park | Resy | https://resy.com/cities/new-york-ny/venues/eleven-madison-park | site | H |
| Jungsik New York | Tock | https://www.exploretock.com/jungsik · 212-219-0900 | platform (homepage shows only the phone; the OpenTable page says it is "not on the OpenTable booking network") | M |
| Le Bernardin | Resy | https://resy.com/cities/new-york-ny/venues/le-bernardin | site | H |
| Per Se | Tock | https://www.exploretock.com/perse | site | H |
| Sushi Sho | Tock | https://www.exploretock.com/sushi-sho-nyc | platform (own site unreachable) | M |

### Two stars (14)

| Restaurant | Platform | Booking URL / phone | Source | Conf. |
|---|---|---|---|---|
| Aquavit | Tock | https://www.exploretock.com/aquavit · 212-307-7311 | site (/reservations-1; an older OpenTable widget rid=281 is also still in the page code) | H |
| Aska | Tock | https://www.exploretock.com/aska (slug unverified) | platform policy page (own site returns 403) | M |
| Atera | Tock | https://www.exploretock.com/atera | site | H |
| Atomix | Tock | https://www.exploretock.com/atomix (slug unverified) | site loads Tock's widget script | M |
| César | Tock | https://www.exploretock.com/cesarrestaurant | platform. Flag: the Resy blog also covers it. cesarnyc.com returned a different business's site | M |
| Chef's Table at Brooklyn Fare | OpenTable | https://www.opentable.com/r/chefs-table-at-brooklyn-fare-new-york | secondary (OpenTable listing showing prepaid slots; own site unreachable) | L |
| Gabriel Kreuther | Resy | https://resy.com/cities/new-york-ny/venues/gabriel-kreuther | site | H |
| Jean-Georges | Resy | https://resy.com/cities/new-york-ny/venues/jean-georges | site. Flag: the page also links OpenTable and SevenRooms; Resy is the main widget | M |
| Joo Ok | Resy | Resy (venue URL not captured) | secondary (Resy blog, May 2025: books open on the 1st and 15th at noon; own site unreachable) | L |
| Masa | Tock | https://www.exploretock.com/masa | site | H |
| Odo | Tock | https://www.exploretock.com/odo-new-york/ | site (/reservations) | H |
| Saga | Resy | https://resy.com/cities/new-york-ny/venues/saga-ny | site | H |
| Sushi Noz | **SevenRooms** | https://www.sevenrooms.com/explore/sushinoznyc/reservations/create/search/ | site | H |
| The Modern | OpenTable | https://www.opentable.com/r/the-modern-dining-room-reservations-new-york?restref=3695 | site (/reservations-11; the Kitchen Table is on Resy) | H |

### One star (50)

| Restaurant | Platform | Booking URL / phone | Source | Conf. |
|---|---|---|---|---|
| Bar Miller | OpenTable | https://www.opentable.com/booking/experiences-availability?rid=1363933 · info@barmiller.com | site (barmiller.com) | H |
| bōm | OpenTable | https://www.opentable.com/r/bom-new-york | secondary (OpenTable listing; own site unreachable) | L |
| Bridges | Resy | Resy (venue URL not captured) | secondary (Mapstr; Resy blog venue page) | L |
| Café Boulud at Maison Barnes | Resy | https://resy.com/cities/new-york-ny/venues/cafe-boulud-at-maison-barnes | site | H |
| Casa Mono | OpenTable | OpenTable rid 34048 via site form · 212-253-2773 | site (BentoBox `reservation-service="opentable"`; a stray Resy script is also loaded) | M |
| Corima | Resy | https://resy.com/cities/new-york-ny/venues/corima | site | H |
| Cote | Resy | https://resy.com/cities/ny/cote-nyc | site (cotekoreansteakhouse.com) | H |
| Crown Shy | Resy | https://resy.com/cities/new-york-ny/venues/crown-shy | site | H |
| Daniel | Resy | https://resy.com/cities/new-york-ny/venues/daniel | site | H |
| Dirt Candy | Resy | https://resy.com/cities/new-york-ny/venues/dirt-candy | site | H |
| Essential by Christophe | OpenTable | via site (BentoBox OpenTable form) · 646-478-7928 | site | H |
| Estela | OpenTable | https://www.opentable.com/r/estela?rid=212488 | site (OpenTable widget rid=212488) | H |
| Family Meal at Blue Hill | Resy | https://resy.com/cities/ny/family-meal-at-blue-hill | site (bluehillfarm.com; its Tock link is for Stone Barns) | H |
| Francie | Resy | Resy (venue URL not captured) · 718-218-7572 | secondary. Flag: an OpenTable listing also exists; own site unreachable | L |
| Frevo | Tock | https://www.exploretock.com/frevo/ | site | H |
| Gramercy Tavern | OpenTable | https://www.opentable.com/r/gramercy-tavern-reservations-new-york?restref=942 · 212-477-0777 | site (/reservations) | H |
| Huso | Resy | Resy (venue URL not captured) · 212-931-4876 | secondary (Resy blog, Feb 2025; own site unreachable) | L |
| Icca | Tock | https://www.exploretock.com/icca | site (icca.nyc) | H |
| Jeju Noodle Bar | Resy | https://resy.com/cities/new-york-ny/venues/jeju-noodle-bar | site | H |
| Jōji | Resy | https://resy.com/cities/ny/joji | site (jojiny.com) | H |
| Jua | Resy | https://resy.com/cities/ny/jua · 646-590-1598 | site (/reservation) | H |
| Kochi | OpenTable | https://www.opentable.com/r/kochi-reservations-new-york?restref=1054912 | site | H |
| Kosaka | OpenTable | https://www.opentable.com/r/kosaka-reservations-new-york-city?restref=266032 | site | H |
| L'Abeille | OpenTable | OpenTable rid 1238458 (https://www.opentable.com/r/labeille-new-york) | site (labeille.nyc/reservation) | H |
| Le Coucou | Resy | https://resy.com/cities/ny/le-coucou | site | H |
| Le Pavillon | Resy | https://resy.com/cities/ny/le-pavillon · 212-662-1000 | site (lepavillonnyc.com) | H |
| Mari | OpenTable | https://www.opentable.com/r/mari-reservations-new-york?restref=1237195 | site | H |
| Meju | **SevenRooms** | https://www.sevenrooms.com/explore/meju/reservations/create/search/ | site | H |
| Muku | OpenTable | OpenTable rid 1311958 (https://www.opentable.com/r/muku-new-york) | site (restaurantmuku.nyc/reservations) | H |
| Noda | Resy | https://resy.com/cities/ny/noda | site. Flag: the page also links exploretock.com/noda-nyc | M |
| Nōksu | OpenTable | https://www.opentable.com/r/noksu-new-york-city | secondary (OpenTable listing; own site unreachable; the Resy blog also covers it) | L |
| Noz 17 | **SevenRooms** | https://www.sevenrooms.com/explore/noz17/reservations/create/search/ | site (noz.global) | H |
| Oiji Mi | OpenTable | https://www.opentable.com/restaurant/profile/1243369 | site (/reservations-1) | H |
| Oxomoco | **Unknown** | 646-688-4180 | own site unreachable; no platform found. Probably Resy (heavy Resy blog coverage) but **unverified** | L |
| Rezdôra | **SevenRooms** | https://www.sevenrooms.com/explore/rezdora/reservations/create/search/ | site (BentoBox `reservation-service="sevenrooms"`) | H |
| Restaurant Yuu | Tock | https://www.exploretock.com/restaurant-yuu-brooklyn | platform (own site unreachable) | M |
| Semma | **SevenRooms** | https://www.sevenrooms.com/explore/semma/reservations/create/search/ | site | H |
| Shmoné | Resy | Resy (venue URL not captured) | site text via search (own site says Resy; returns 403 to fetchers) | M |
| Shota Omakase | Tock | https://www.exploretock.com/shota-omakase-brooklyn | platform (one cached Tock page said "not currently accepting reservations") | M |
| Sixty Three Clinton | Resy | https://resy.com/cities/new-york-ny/venues/sixty-three-clinton | site | H |
| Sushi Nakazawa New York | Resy | Resy widget on site (venue URL not captured) | site (only loads Resy's embed.js) | M |
| Tempura Matsui | OpenTable | https://www.opentable.com/restaurant/profile/172303 | secondary (OpenTable listing; own site unreachable) | L |
| The Four Horsemen | Resy | https://resy.com/cities/ny/the-four-horsemen | site (/reservations) | H |
| Torien | Resy | https://resy.com/cities/ny/torien | site (torien-nyc.com) | H |
| Torrisi | Resy | https://resy.com/cities/new-york-ny/venues/torrisi | site | H |
| Tsukimi | Tock | https://www.exploretock.com/tsukimi/ | site. Flag: the page also mentions OpenTable | M |
| Tuome | Resy | https://resy.com/cities/ny/tuome | site (the link is old, from 2020) | M |
| Yamada | Resy | Resy (venue URL not captured) · 646-429-8759 | secondary (Resy blog; news report says "via Resy or email"; own site unreachable) | L |
| YingTao | **SevenRooms** | https://www.sevenrooms.com/explore/yingtao/reservations/create/search | site | H |
| Yoshino | Tock | https://www.exploretock.com/yoshinonewyork | site | H |

## Flags and open questions

1. **The list goes stale on 14 Dec 2026.** Michelin reveals the 2026 Northeast Cities stars then. Re-run the Michelin "all starred" query afterwards and diff it against this list.
2. **Offline Restaurants = 6 SevenRooms + Oxomoco.** This answers the map's open question about other platforms: SevenRooms is the only other platform that matters, at 6 restaurants (2 two-star, 4 one-star). No starred restaurant was found to be phone-only or to use only its own site.
3. **Low-confidence rows** (secondary sources only): Chef's Table at Brooklyn Fare, Joo Ok, bōm, Bridges, Francie, Huso, Nōksu, Oxomoco, Tempura Matsui, Yamada. Check each by hand in a browser before building the list.
4. **Several platforms on one page:** Jean-Georges (Resy, OpenTable and SevenRooms), Noda (Resy and Tock), Tsukimi (Tock and OpenTable), Aquavit (Tock and an old OpenTable widget), Casa Mono (OpenTable and a Resy script). The platform listed is the main booking path, but the checker should be built against the URL listed here.
5. **Resy venue URLs not captured** for Joo Ok, Bridges, Francie, Huso, Shmoné, Sushi Nakazawa and Yamada. Resy pages render with JavaScript and could not be read here.
6. **Tock and OpenTable block automated requests** (Cloudflare challenge and timeouts). This matters for the map's question about how the user learns that a platform has started blocking the checker.

## Sources

- Michelin starred list, New York: https://guide.michelin.com/us/en/new-york-state/new-york/restaurants/all-starred and `/page/2`
- Michelin, 2025 NYC stars article: https://guide.michelin.com/ie/en/article/michelin-guide-ceremony/all-the-stars-in-the-michelin-guide-to-new-york-city-2025
- 2026 ceremony date (14 Dec 2026): https://www.inquirer.com/food/restaurants/michelin-2026-announcement-restaurants-new-york-20260811.html
- Restaurant sites and booking pages: the URLs in the tables above (fetched 2026-12-11)
- Resy blog: Huso https://blog.resy.com/2025/02/huso-nyc/ · Yamada https://blog.resy.com/2025/03/yamada-nyc/ · Joo Ok https://blog.resy.com/2025/05/joo-ok-nyc/ · Bridges https://blog.resy.com/venue/bridges-83681
- Tock: Sushi Sho https://www.exploretock.com/sushi-sho-nyc/ · Shota https://www.exploretock.com/shota-omakase-brooklyn/ · Yuu https://www.exploretock.com/restaurant-yuu-brooklyn/ · César https://www.exploretock.com/cesarrestaurant/ · Jungsik https://www.exploretock.com/jungsik
