# How can Resy availability be read by a program?

Research for ticket #3 (map: #1). Researched 2026-12-11.

Terms follow the map issue's vocabulary (`GLOSSARY.md` was not in the repo yet): **Open Slot**, **Tracked Restaurant**, **Tracking Window** (90 days), **New Slot**, **Alert**.

## Answer in brief

- **No official public API.** Resy's web app (resy.com) talks to `https://api.resy.com` with a **public API key built into its JavaScript bundle**. Reading availability needs **no login and no account**. The key and auth header are the same for every anonymous visitor.
- **Two read endpoints do the job:**
  - `GET /4/venue/calendar` gives the status of **every date in a range** (the web app asks for a full year) for one party size, in **one call**: `available`, `sold-out`, `closed`, and so on.
  - `GET /4/find` gives the **individual slot times** for one venue, one date and one party size.
- **Cost per Tracked Restaurant per check:** 2 calendar calls (party sizes 2 and 3) cover all 90 days. Add 1 `/4/find` call for each date and party size whose calendar status is `available`. The worst case is 2 + 180 = 182 calls. For sold-out Michelin restaurants it is usually close to 2.
- **Terms of Service forbid automated access.** Resy says it "does not currently permit unapproved third-party bots or agents" and has a "zero-tolerance policy for bot use" that ends in account termination. A track-only reader that never logs in has no account to ban, but it still breaks the ToS wording. That risk is the project's to accept.
- **Anti-bot:** resy.com loads PerimeterX (HUMAN) bot defense. No published rate limit exists. One open-source tracker reports the API works without a login from cloud runners (GitHub Actions) at 1–2 s between requests.
- **Direct link to a slot:** `https://resy.com/cities/<location-slug>/venues/<venue-slug>?date=YYYY-MM-DD&seats=N` opens the venue page on that date and party size, where the user taps the time. The redirect form `https://resy.com/link?venue_id=<id>&date=YYYY-MM-DD&seats=N` also works and needs only the numeric id. No URL pre-selects a single time slot.

## 1. Access method

### API host, key and headers (primary: resy.com's own JS bundle)

Read from the production bundle that `https://resy.com/` served on 2026-12-11 (`modules/app.8c97aa84072f7e533da7.js`, `modules/modules.09454708336fcecf4c29.js`):

- Config constant: `baseRequestUrl:"https://api.resy.com/", ... apiKey:"VbWk7s3L4KiK5fzlO7JD3Q5EYolJI7n5"`.
- Header builder: every request sends `{"X-Origin": origin, Authorization: 'ResyAPI api_key="' + apiKey + '"', "Cache-Control": "no-cache"}`. It adds `X-Resy-Auth-Token` / `X-Resy-Universal-Auth` **only when a user token exists**, so anonymous visitors browse availability without them.
- So a program needs: `Authorization: ResyAPI api_key="VbWk7s3L4KiK5fzlO7JD3Q5EYolJI7n5"`, plus `Origin`/`Referer: https://resy.com` and a normal browser `User-Agent`, which the open-source clients below send.
- The key is public but undocumented, and Resy can rotate it. If calls start failing with auth errors, re-read the key from the bundle (search for `apiKey:"`).

Open-source clients agree. `griffinw1/dallas-res-watch` (`platforms/resy.py`, pushed 2026-11-21) is a read-only watcher like this project: "anonymous availability via Resy's JSON API with the public web api_key ... No auth token ... The public key below is the one resy.com's own site ships to every anonymous visitor." `chrischall/resy-mcp` describes it as "the public one baked into resy.com's JS bundle." [dallas-res-watch](https://github.com/griffinw1/dallas-res-watch), [resy-mcp](https://github.com/chrischall/resy-mcp)

**A logged-in account is not needed to read.** It is needed only to book, which is out of scope. One caveat comes from a 2022 write-up: "You get more availability if you have an amex card and you log in." Some inventory (for example Amex / Global Dining Access) may only show to eligible logged-in users. An anonymous reader sees the general public's Open Slots, which is the right view for this tool. [jonluca, 2022](https://jonluca.substack.com/p/resy-api)

### Endpoints

All of these are called by resy.com itself (found in the bundle) unless noted.

| Purpose | Request | Notes |
|---|---|---|
| Venue lookup (slug → id) | `GET /3/venue?url_slug=<slug>&location=<city>` | Bundle: `get("3/venue",{params})`. Response `id.resy` is the numeric venue id (dallas-res-watch `resolve()`). Do this once per restaurant by hand and store the id in the static list. |
| **Per-date availability** | `GET /4/venue/calendar?venue_id=<id>&num_seats=<n>&start_date=YYYY-MM-DD&end_date=YYYY-MM-DD` | The bundle calls it with `start_date: moment()`, `end_date: moment().add(1,"year")`, so one call can cover a year. Response: `{"scheduled":[{"date":"YYYY-MM-DD","inventory":{"reservation":"available"\|"sold-out"\|"closed"\|"not available", "event":…, "walk-in":…}}]}` ([Cierge `resy/venue.go`](https://github.com/daylamtayari/Cierge), dallas-res-watch). |
| **Slot times for a date** | `GET /4/find?lat=0&long=0&day=YYYY-MM-DD&party_size=<n>&venue_id=<id>` | Bundle constant `"4/find"`. Response `results.venues[].slots[]`. Each slot has `date.start` (`"YYYY-MM-DD HH:MM:SS"`, venue-local time) and `config.type` (seating type, for example "Dining Room" or "Bar"). An empty `slots` list means none open. No server-side time filter, so Preferred Seating has to be applied by the client. |
| Booking window (optional) | `GET /2/config?venue_id=<id>` | Gives `lead_time_in_days`, how far ahead the venue releases tables ([Cierge](https://github.com/daylamtayari/Cierge)). Not seen in the bundle; it comes from a third-party client. |

Known quirk: dallas-res-watch reports that "Resy returns HTTP 500 to `/4/find` when the `Accept` header is sent *before* `Authorization`." Send headers in the browser's order.

**Not verified live.** I did not send requests to `api.resy.com` during this research. The request shapes come from Resy's own bundle, and the response shapes and anonymous success come from maintained open-source clients updated in Nov–Dec 2026. A one-request smoke test should confirm them before building.

## 2. Request cost: 90 days × party sizes 2 and 3

Per Tracked Restaurant, per check:

| Step | Calls |
|---|---|
| `/4/venue/calendar` for party size 2 and party size 3, each covering today to +90 days | **2** |
| `/4/find` for each (date, party size) the calendar marks `available` | 0 to 180 |

- Dates past the venue's `lead_time_in_days` come back unavailable, so they cost no `/4/find` calls. Many NYC restaurants release only 14–30 days ahead, so the 90-day window is mostly empty.
- Starred restaurants are usually sold out, so most checks cost about 2 calls plus a few `/4/find` calls.
- **Detecting a New Slot:** a sold-out date turning `available` shows up in the calendar call alone. A *new time* on a date that is already `available` needs `/4/find` for that date. So every currently-available date has to be re-checked with `/4/find` on each check.
- **Example volume:** 30 Resy restaurants, checked every 10 minutes (144 checks/day), with an average of 5 available (date, party size) pairs each, comes to 30 × 144 × 7 ≈ **30,000 requests/day**, or about 3.5/s if they arrive in bursts. With 1–2 s spacing that is 4–8 min per sweep, which fits inside the 10-minute target. Spacing requests matters more than the total.

## 3. Rate limits and anti-bot measures

- **No published rate limit.** Resy documents none. A 2022 write-up said the APIs "didn't seem to have any rate limiting" ([jonluca](https://jonluca.substack.com/p/resy-api)). That is old and should not be relied on.
- **PerimeterX / HUMAN:** resy.com's HTML loads `https://client.px-cloud.net/PXykXv2FQq/main.min.js` (seen in the page fetched 2026-12-11). This is browser-side bot detection. dallas-res-watch reports the plain JSON API works from "anywhere (cloud OK)", including GitHub Actions, with 1–2 s random delays and backoff on 429/5xx. That is a different picture from OpenTable (Akamai 403s) and Tock (Cloudflare), which the same project needs headless Chrome for.
- **Account-level enforcement:** Resy's Security Center states a "zero-tolerance policy for bot use". Accounts with bot activity "will be automatically terminated with all future reservations canceled immediately and no opportunity for reinstatement" (as quoted by [agentics.one, 2026-10-07](https://agentics.one/declassified/2026-10-07-what-resy-says-about-bots-and-agents); the SPA page could not be fetched directly). In September 2026 Resy deactivated a diner whose AI assistant polled about 200 times an hour ([Restaurant Business, 2026-09-10](https://www.restaurantbusinessonline.com/technology/ai-agents-can-help-diners-book-table-it-can-also-get-them-banned)). That enforcement targets **accounts**. An anonymous reader has no account at risk, but its IP could be blocked.
- **Practical guidance:** don't log in; keep about 1 request/s or slower with jitter; back off on 429/403; use one IP. Treat a run of failures as "platform blocking or broken" (see "Not yet specified" in #1).

## 4. Terms of Service on automated access

- resy.com/terms (consumer Terms, versions effective 2020-11-24 and 2025-06-09) prohibits using "manual or automated software, devices, or other processes" to "crawl" or "spider" any page. This is quoted secondhand ([agentics.one](https://agentics.one/declassified/2026-10-07-what-resy-says-about-bots-and-agents)). The page is a JavaScript single-page app and its text could not be fetched as HTML in this research. **Read the live page in a browser before relying on the exact wording.**
- Resy spokesperson, September 2026: Resy "does not currently permit unapproved third-party bots or agents to independently access or interact with the Resy platform" ([Restaurant Business](https://www.restaurantbusinessonline.com/technology/ai-agents-can-help-diners-book-table-it-can-also-get-them-banned)).
- The restaurant-side terms (cloud.send.resy.com/terms, "Resy Technology Service Terms", updated 2024-06-11) govern restaurants, not diners. They are not relevant here.
- New York law (GBL § 391-w, 2025) targets reselling reservations without a restaurant's agreement. A track-only personal tool does not resell ([Holland & Knight](https://hklaw.com/en/insights/publications/2025/02/new-york-curbs-scalping-of-restaurant-reservations)).

**Conclusion:** automated reading of Resy availability is against Resy's ToS, even without booking. Resy's visible enforcement has focused on accounts that book or snipe, not on anonymous low-rate readers. Using Resy as a source is a risk decision for the user.

## 5. Direct link to a slot

From the bundle's routes:

- Venue page: route `/cities/:location/venues/:venueSlug`. The canonical URL is `https://resy.com/cities/<location.urlSlug>/venues/<urlSlug>`. The page reads `date` and `seats` query params, so **`https://resy.com/cities/<loc>/venues/<slug>?date=2026-12-24&seats=2`** opens that day and party size with its times listed.
- Id-only redirect: route `/link` (`LinkCtrl`) takes `venue_id`, `date` (or `day`) and `seats` (or `num_seats`). It looks up the venue and redirects to the venue URL above with `date` and `seats` carried over. **`https://resy.com/link?venue_id=<id>&date=YYYY-MM-DD&seats=N`** therefore needs only the stored numeric id.
- No public URL pre-selects one time. The user taps the time on the page, which matches the track-only design. (`/4/find` slot `config.token` values are booking tokens for the API's book flow and are not links.)

## Sources

Primary:
- resy.com production JS bundle and HTML, fetched 2026-12-11: `https://resy.com/`, `https://resy.com/modules/app.8c97aa84072f7e533da7.js`, `https://resy.com/modules/modules.09454708336fcecf4c29.js`. These were the source for the API base, the key, the header builder, the `4/venue/calendar` params, the `4/find` path, the `/cities/...` and `/link` routes, and the PerimeterX script. Bundle file names change on each deploy.
- Resy spokesperson statement, via [Restaurant Business, 2026-09-10](https://www.restaurantbusinessonline.com/technology/ai-agents-can-help-diners-book-table-it-can-also-get-them-banned).
- [Resy Technology Service Terms (merchant)](https://cloud.send.resy.com/terms).

Maintained open-source clients (source code read):
- [griffinw1/dallas-res-watch](https://github.com/griffinw1/dallas-res-watch): `platforms/resy.py`, `platforms/common.py`, `README.md` (pushed 2026-11-21).
- [daylamtayari/Cierge](https://github.com/daylamtayari/Cierge): `resy/venue.go` (pushed 2026-12-04).
- [chrischall/resy-mcp](https://github.com/chrischall/resy-mcp) README.

Secondary (used only where the primary page could not be fetched):
- [agentics.one, 2026-10-07](https://agentics.one/declassified/2026-10-07-what-resy-says-about-bots-and-agents), quoting resy.com/terms and the Resy Security Center.
- [jonluca, "Reversing Resy's API", 2022-05-09](https://jonluca.substack.com/p/resy-api).
- [Holland & Knight on NY GBL § 391-w](https://hklaw.com/en/insights/publications/2025/02/new-york-curbs-scalping-of-restaurant-reservations).

## Open questions

- Confirm live with one request each that `/4/venue/calendar` and `/4/find` answer anonymously from the chosen host. Also confirm the NYC location slug (`ny` vs `new-york-ny`).
- Read the exact current wording of resy.com/terms in a browser.
- Which Tracked Restaurants are on Resy, and each one's `lead_time_in_days`. Together these set the real request volume.
