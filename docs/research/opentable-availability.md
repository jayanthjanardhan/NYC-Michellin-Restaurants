# How can OpenTable availability be read by a program?

Research for ticket #5. Researched 2026-12-11. Terms follow `GLOSSARY.md`: **Open Slot**, **Tracked Restaurant**, **Tracking Window**, **New Slot**, **Alert**.

## Summary

- **Official route (Partner API).** It works and it is clean, but it is only for approved business partners. The Online Booking API (Consumer API v2) has a documented availability endpoint, and the developer portal offers an "Availability only" subscription. Access needs a company partnership application, approval, OAuth client credentials and a paid subscription. A one-person hobby tool is unlikely to qualify. [S1][S2]
- **Unofficial route (the website's own GraphQL calls).** These are `POST /dapi/fe/gql?opname=RestaurantsAvailability` and `RestaurantMultiDayAvailability`. They need **no login** (anonymous session plus CSRF token), but they sit behind **Akamai Bot Manager**, which blocks any client that is not a real browser. Maintained open-source clients now get past it only by running inside a real, human-seeded Chrome. [S5][S6][S7]
- **Terms.** The OpenTable Terms of Use (rev. 2026-07-22) forbid using any "robot, spider, scraper … or other automatic … means to access, copy, search, or **monitor**" the Services "except as expressly authorized by OpenTable". They also forbid seeking out non-public APIs. `robots.txt` disallows all bots and names the availability GraphQL operations specifically. A track-only tool is still "monitoring", so the unofficial route breaks the ToS even though it books nothing. [S4][S9]
- **Direct link to an Open Slot.** Use `https://www.opentable.com/r/<slug>?covers=<2|3>&dateTime=<YYYY-MM-DD>T<HH>%3A<MM>`, which opens the restaurant page pre-filled with that party size and time. The Partner API also returns per-slot `booking_url` and `booking_restref_url` values. [S1][S5][S7]
- **Request cost per Tracked Restaurant per check** (90 days × party sizes 2 and 3): **180 requests** on any per-day endpoint (Partner API, or web `RestaurantsAvailability`). It may be as few as **2** with web `RestaurantMultiDayAvailability` (`forwardDays: 95`), but that call is unverified for complete per-day slot lists.

## 1. Access methods

### 1a. Official: OpenTable Partner APIs (docs.opentable.com)

- **What exists.** The *Online Booking API (aka Consumer API v2)* has `GET {base}/v2/availability/{rid}?start_date_time=…&forward_minutes=…&backward_minutes=…&party_size=…`. It also has availability metadata, slot locks and make-reservation calls. There is also an *In-House Booking API* (`/inhouse/v1/availability/{rid}`), but it is for restaurants' own voice/AI agents. [S1]
- **Window per call.** `forward_minutes` and `backward_minutes` each accept "up to 720 minutes" (see the doc's "Tips" page). One call can therefore cover a whole day for one party size, but no more than one day. [S1]
- **Response.** The response has `times_available[]` → `availability_types[]` → `dining_area[]` with `booking_url` and `booking_restref_url`. It also returns `no_availability_reasons` (for example `NoTimesExist`, `BelowMinPartySize`). [S1]
- **Who can get it.** "To obtain access to OpenTable APIs, it is requisite to register and secure approval as an integration partner." The form asks for company name, company website, organisation operating details and product details, and checks email and phone. Approved partners get a Developer Portal account. There they choose "Booking Partner API" with either "Full Booking" or "**Availability only**" access and see monthly pricing (prices are not public). They start with pre-production test restaurants and get production restaurants "upon certification". [S1][S2]
- **Auth.** OAuth 2.0 client-credentials (`https://oauth.opentable.com/api/v2/oauth/token?grant_type=client_credentials`). No diner account is involved. [S1]
- **Fit.** This is the only ToS-compliant way to read availability programmatically. The barriers are a business application, approval, certification and unknown fees, so it looks like a long shot for a single-user personal tool. Applying is still possible: nothing in the docs explicitly excludes individuals.

### 1b. Unofficial: the consumer website's GraphQL (`www.opentable.com/dapi/fe/gql`)

How it works, according to well-maintained open-source clients (captured May 2026):

- **Endpoint.** `POST https://www.opentable.com/dapi/fe/gql?optype=query&opname=RestaurantsAvailability`. The body is an Apollo *persisted query*: `operationName`, `variables`, and `extensions.persistedQuery.sha256Hash`. [S5][S6]
  - Variables include `restaurantIds`, `date`, `time`, `partySize`, `forwardMinutes`, `backwardMinutes`, `forwardDays: 0` (single day), and `databaseRegion: "NA"`. "The page hits this endpoint per-day when scanning a window." [S5]
  - `RestaurantMultiDayAvailability` is the calendar widget's call. It takes `forwardDays: 95`, `forwardMinutes: 1440` and `forwardTimeslots: 5`, and returns `availabilityDays[]` with `slots`. [S6] It is unverified whether it returns *every* slot per day or only a capped sample (note `forwardTimeslots`).
- **Login.** Not needed. The anonymous flow uses session cookies (`OT-SessionId`) plus an `x-csrf-token` taken from the server-rendered HTML (`__CSRF_TOKEN__`). "There is no auth cookie in the anonymous flow." [S5][S6]
- **Fragility.** The persisted-query hash "rotates on OpenTable frontend bundle releases". Clients ship self-healing code that harvests the new hash from a browser run. [S5]
- **Older mobile API.** `PUT mobile-api.opentable.com/api/v3/restaurant/availability` with a bearer token sniffed from the iOS app (2021). [S10] This is now "Akamai-fronted too" and does not work as a workaround. [S5]

## 2. Rate limits and anti-bot measures

- **Partner API.** "Rate limits apply to all API requests and may vary by endpoint and use case … please contact your OpenTable representative." The API returns `429 Too Many Requests` when exceeded. The Platform Policy forbids circumventing the limits. No numbers are published. [S1]
- **Website: Akamai Bot Manager.**
  - Observed during this research (2026-12-11): a plain `curl` of `https://www.opentable.com/r/le-bernardin-new-york` returned **HTTP 403** and set Akamai `bm_s` / `bm_so` cookies.
  - Clients report cookies `_abck`, `bm_sz`, `bm_sv`, `ak_bmsc` and a rotating sensor script. [S6]
  - "Akamai's WAF blocks `opname=RestaurantsAvailability` on /dapi/fe/gql for any non-real-Chrome client, regardless of cookies, headers, or TLS fingerprint". Spoofed TLS fingerprints, header tricks and stealth headless Chrome were all tried and failed as of 2026-05. [S5]
  - What still works is attaching to the user's real Chrome (`--remote-debugging-port`), or running each check as an in-page `fetch()` inside a real, visible, human-seeded browser tab: "headless is a giveaway". [S5][S7]
  - Blocks are 403s lasting "minutes to hours", not 429s. One client backs off 5 → 60 minutes and paces itself at a default **0.5 requests/second**. [S5]
- **Implication for v1.** The unofficial route needs a real desktop Chrome running continuously, probably on a residential IP. Datacenter or serverless hosting is likely to be blocked. That pushes against the ~$10/month hosted budget and is the biggest feasibility risk. [S5][S6][S7]

## 3. Terms of Service on automated access

OpenTable Terms of Use, "REVISION DATE: July 22, 2026" [S4]:

> You agree not to (and not to allow any third party to): (1) use any deep-link, robot, spider, scraper, generative AI or other AI technology including, but not limited to, those that operate by interacting with or otherwise making use of your browser, such as automated assistants or other automatic or manual device, process, or means to access, copy, search, or monitor any portion of the Services or OpenTable Content, except as expressly authorized by OpenTable; (2) take any action that imposes … an unreasonable or a disproportionately large load …; … (6) reverse engineer … or otherwise seek to obtain the source code or non-public APIs to the Services …

The Terms also say "The Services and OpenTable Content are offered solely for User's personal use". OpenTable "may suspend your ability to use all or any element of the Services … without notice". [S4]

The Partner API Platform Policy (last updated 2024-12-20) adds: do not "Scrape any OpenTable website or system for data, or otherwise seek to access data or OpenTable materials through means not approved by OpenTable in writing". [S1]

`robots.txt` (generated 2026-12-09) starts with "By accessing OpenTable's website, you agree to OpenTable's Terms of Use" and `User-agent: * / Disallow: /`. Even the whitelisted search bots are disallowed from `/dapi/fe/gql?…opname=RestaurantsAvailability` and `…RestaurantMultiDayAvailability`. [S9]

**Reading.** Watching availability with any automated means, even in your own browser and without booking, is explicitly prohibited unless OpenTable authorizes it. The risk is losing access or having the OpenTable account closed. This is a policy finding, not legal advice.

## 4. Direct link to an Open Slot

- **Web (no partner ID needed).** Use `https://www.opentable.com/r/<slug>?covers=<party>&dateTime=<YYYY-MM-DD>T<HH>%3A<MM>`. Example: `https://www.opentable.com/r/le-bernardin-new-york?covers=2&dateTime=2026-12-20T19%3A30`. This opens the restaurant page with that party size and time selected, and the user clicks the time to book. A watch-only open-source tool builds exactly this as its alert link (`store.py`). Another client confirms "`?covers=N&dateTime=YYYY-MM-DDTHH:MM` is the page's hydration shape". [S5][S7]
- **Partner API responses** carry per-slot links. [S1]
  - `booking_url`: `https://www.opentable.com/book/validate?rid=…&d=…&sd=…&p=2&pt=100&hash=…&ref=&tc=default&diningAreaId=1`. This one needs the slot hash.
  - `booking_restref_url`: `https://www.opentable.com/restref/client?rid=…&dateTime=…&partySize=2&restref=…`.
- **Directory API** (partners) links use `natural_profile_url` plus `?ref=<referralId>`. [S1]
- **No true one-click slot link exists without a slot lock.** Holding a specific slot needs `slotHash` and `slotAvailabilityToken` and a lock call, which is booking automation and out of scope. The pre-filled profile page is the right target for an **Alert**.

## 5. Request cost: 90 days × 2 party sizes, per Tracked Restaurant

| Method | Unit of one request | Requests per restaurant per check | Per restaurant per day at one check / 10 min (144 checks) |
|---|---|---|---|
| Partner API `/v2/availability` (±720 min) | 1 day × 1 party size | 90 × 2 = **180** | 25,920 |
| Web `RestaurantsAvailability` (`forwardDays: 0`) | 1 day × 1 party size | **180** | 25,920 |
| Web `RestaurantMultiDayAvailability` (`forwardDays: 95`) | ~95 days × 1 party size | **2** (unverified completeness) | 288 |

At the 0.5 req/s pace that open-source clients use against Akamai, 180 requests take about 6 minutes per restaurant, too slow for several restaurants within a 10-minute cycle. Ways to keep under the ~10-minute alert target:

- Use the multi-day call.
- Poll only the 14-day **Alert Window** every 10 minutes (14 × 2 = 28 per-day requests) and refresh the rest of the **Tracking Window** less often (for example hourly or a few times a day).

(Derived arithmetic; the rate figure comes from [S5].)

## Open questions for later tickets

- Does `RestaurantMultiDayAvailability` return every slot per day, or only `forwardTimeslots` around a time? This needs a live, in-browser check.
- Which NYC starred restaurants are actually on OpenTable? That sets how many restaurants this cost applies to.
- Should the user apply for Partner API "Availability only" access, given its unknown price and business-only form?

## Sources

- [S1] OpenTable API Documentation (Postman collection behind docs.opentable.com), including Platform Policy, Platform Basics, Rate Limits, Request API access, Authorization, Online Booking API v2 (Single RID Search V2 and its example response), Tips for Successful Implementation, Directory API: https://docs.opentable.com/ (raw JSON: https://docs.opentable.com/api/collections/38767429/2sAXxTcWRy?segregateAuth=true&versionTag=latest)
- [S2] OpenTable "Join the OpenTable Partner network" form: https://www.opentable.com/restaurant-solutions/api-partners/become-a-partner/
- [S4] OpenTable Terms of Use, revision date 2026-07-22: https://www.opentable.com/c/legal/terms-and-conditions/
- [S5] mvanhorn/printing-press-library, `table-reservation-goat` OpenTable client (Apache-2.0, 2026): `client.go`, `chrome_avail.go`, `cooldown.go`, `hash_store.go` in https://github.com/mvanhorn/printing-press-library/tree/main/library/food-and-dining/table-reservation-goat/internal/source/opentable
- [S6] atfinke/opentable-mcp, "OpenTable Web API — Read-Only Search Spec (Reverse-Engineered)", captured 2026-05: https://github.com/atfinke/opentable-mcp/blob/main/docs/api-spec.md
- [S7] jtur671/opentable-watcher-mcp (watch-and-alert only), README and `src/otwatcher/store.py`: https://github.com/jtur671/opentable-watcher-mcp
- [S9] https://www.opentable.com/robots.txt (generated 2026-12-09, fetched 2026-12-11)
- [S10] JonLuca De Caro, "Building an OpenTable bot" (2021-12-03): https://jonluca.substack.com/posts/opentable
