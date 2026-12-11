# How can Tock availability be read by a program?

Research for issue #4 (map: #1). Researched 2026-12-11.

Note: `GLOSSARY.md` does not exist yet on `main`. This file uses the terms that map #1 defines in bold: **Open Slot**, **Tracked Restaurant**, **Tracking Window**, **New Slot**, **Alert**, **Offline Restaurant**.

## Summary

- **No public consumer API.** Tock has no documented way for a consumer to read availability. Its official API docs (`api.exploretock.com`) describe merchant-side reservation records, not open inventory. Everything below is the private API that the Tock web app uses. Tock can change it at any time, and it was reverse-engineered by third parties.
- **One request covers the whole calendar.** `POST https://www.exploretock.com/api/consumer/calendar/full/v2` returns every bookable experience at a venue and every time slot ("ticket group") on every open date. That includes `availableTickets`, min/max party size and price. One call therefore covers both party sizes (2 and 3) and the full **Tracking Window**, up to however far ahead the venue has released dates. The response is protobuf, not JSON.
- **No login is needed to read.** Both open-source readers work signed out. Login is needed only for account data and booking.
- **Cloudflare is the real gate.** `www.exploretock.com` sits behind a Cloudflare *managed challenge*. A plain server-side request to a venue page gets `403` with `cf-mitigated: challenge`. Readers get past it by running in a real signed-in browser tab, by headless browsers with stealth plugins, or by TLS-impersonating HTTP clients.
- **The ToS forbids automated access outright.** Section 8.4, "Do Not Crawl the Services", bans "robots, spiders, scripts, scrapers, crawlers" and "any automated system on the Site", and cites the CFAA. There is no exception for personal or read-only use.
- **Direct link to a slot:** `https://www.exploretock.com/{venueSlug}/experience/{experienceId}/{experienceSlug}?date=YYYY-MM-DD&size=N&time=HH%3AMM`.

## 1. Access method

### 1a. Calendar endpoint (protobuf)

The Tock web app loads availability with one call per venue
([DylanSimowitz/tock `protobuf.md`](https://github.com/DylanSimowitz/tock/blob/main/protobuf.md), [`tock_requests_monitor.py`](https://github.com/DylanSimowitz/tock/blob/main/tock_requests_monitor.py), last pushed 2026-06):

```
POST https://www.exploretock.com/api/consumer/calendar/full/v2
Accept / Content-Type: application/octet-stream
X-Tock-Stream-Format: proto2
X-Tock-Scope: {"businessId":<id>,"businessGroupId":"<gid>","site":"EXPLORETOCK"}
X-Tock-Build-Number: <window.__BUILD_NUMBER__ from the venue page>
X-Tock-Path: /<venueSlug>/
X-Tock-Metro-Area-Id: <metro id>
Origin / Referer: https://www.exploretock.com/<venueSlug>/
body: daba1d00   (an empty ConsumerCalendarRequest in Tock's message-set wrapper)
```

- `businessId`, `businessGroupId` and the build number are scraped from the venue page `https://www.exploretock.com/{venueSlug}/`. That means **one page GET followed by one calendar POST**. The IDs are stable and can be cached, but the build number changes with each Tock deploy.
- The response unwraps as field 1 → field 1 → extension `60686` = `ConsumerFullCalendarV2`, which holds `ticketType[]` (experiences: `id`, `name`, `slug`, `purchaseSize[]`) and a map of business day → date → `CalendarTicketGroup[]`.
- The key fields of `CalendarTicketGroup` are `date`, `time`, `availableTickets`, `soldTickets`, `lockedTickets`, `heldTickets`, `minPurchaseSize`, `maxPurchaseSize`, `isEvensOnly`, `isCommunal`, `allowsStragglers`, `exclusivity`/`isExclusivityActive`, `cutoffTimeSecs` and `ticketTypePrice[]` (`ticketTypeId`, `priceCents`).
- Sending a JSON body to the `/api/consumer/*` endpoints returns `415 Unsupported Media Type`, because they only accept protobuf ([chrischall/tock-mcp `docs/TOCK-API.md`](https://github.com/chrischall/tock-mcp/blob/main/docs/TOCK-API.md)).

**Rule for an Open Slot at party size N**, ported from the Tock frontend in `tock_requests_monitor.py`. A slot does not qualify if any of these hold:

- it is past its cutoff
- N is below `minPurchaseSize` or above `maxPurchaseSize`
- `isEvensOnly` is true and N is odd (which matters for party size 3)
- exclusivity is active
- the experience's `purchaseSize` list does not include N

If none of those hold, the slot is an **Open Slot** when its status is AVAILABLE and `availableTickets >= N`:

- **Non-communal rows:** status is AVAILABLE unless `soldTickets > 0` or `lockedTickets > 0`.
- **Communal rows:** apply the `available`/`locked` arithmetic, and a straggler guard: when `available == N+1` and stragglers are not allowed, the slot is not offered.

### 1b. Server-rendered page state (JSON in HTML)

Every venue page also embeds `window.$REDUX_STATE`. Its `calendar.offerings` contains:

- `experience[]` with `partySize[]`, `pricePerPerson`, `ticketPriceInformation.priceType` and `state`
- `openDate[]` and `openTime[]`, which are the *union* over all offerings

`/{venueSlug}/search?date=YYYY-MM-DD&size=N&time=HH:MM` returns the same store, centred on that date ([tock-mcp `docs/TOCK-API.md`](https://github.com/chrischall/tock-mcp/blob/main/docs/TOCK-API.md)). This is plain JSON and easier to parse. But it gives only union dates and times, not remaining tickets per slot and party size. It works for a coarse "has any open date" check, but is too weak to detect a **New Slot** for party size 2 or 3.

### 1c. Login

Reads need no login. The Python monitor sends no cookies at all, and tock-mcp says "Discovery works signed-out; the account tools need you signed in". Signed-in data (reservation history) goes through `POST /api/graphql/<Op>`. Booking goes through `/api/ticket/*` and needs the session headers `x-tock-authorization`, `x-tock-session` and `x-tock-fingerprint` ([tock-mcp `docs/TOCK-API.md`](https://github.com/chrischall/tock-mcp/blob/main/docs/TOCK-API.md)). Booking is out of scope for this tool.

### 1d. Official API

`api.exploretock.com/docs/latest/reservation.html` documents a reservation object ("a booking or a walk-in recorded within Tock") for integrations on the merchant side. It has no endpoint for availability or inventory, and it gives no way for a consumer to get access ([Tock API docs](https://api.exploretock.com/docs/latest/reservation.html)). It is not usable here.

## 2. Rate limits and anti-bot measures

- **Cloudflare managed challenge.** I made three unauthenticated GETs on 2026-12-11 with a desktop Chrome User-Agent:
  - `/robots.txt` and `/le-bernardin` returned `HTTP 403`, `server: cloudflare`, `cf-mitigated: challenge` and a "Just a moment..." interstitial.
  - `/terms` returned `200`.

  So the challenge applies to most paths, venue pages included. tock-mcp reports the same thing ("a plain server-side GET returns 403 + cf-mitigated: challenge … for every path"). The Python monitor's own note says "Some Cloudflare/Tock rules are picky about path/referer", and it retries with an experience path as the referer.
- **How others get past it** (all of these are evasion, and the ToS forbids them):
  - tock-mcp sends requests through the user's own open exploretock.com browser tab via an extension. Its doc says "An in-tab fetch … returns the full SSR HTML with no challenge".
  - [TianqiYe/tockstalk-bot](https://github.com/TianqiYe/tockstalk-bot) uses Playwright-extra with a stealth plugin, waits up to 150 s for the challenge to clear on its own, and logs "consecutive blocks" because sessions get flagged.
  - DylanSimowitz/tock's TypeScript version depends on `impers`, a curl-impersonate binding that copies Chrome's TLS fingerprint ([package.json](https://github.com/DylanSimowitz/tock/blob/main/package.json)).

  Whether a plain HTTP client gets through depends on the IP's reputation. Datacenter IPs (cheap cloud hosts, GitHub Actions) are the most likely to be challenged. This was not tested against the calendar POST, to avoid further automated hits.
- **Fingerprint header.** Tock's app sends `x-tock-fingerprint`, an "anti-bot device fingerprint". Read-only calendar calls work without the real value: the Python monitor sends the literal string `"requests-checker"`. Booking calls do not.
- **Rate limits.** Tock publishes no rate limit, and none of the sources measured one. The monitors poll every 30 s (Python default `--interval 30`) or in bursts four times at 15 s intervals (tockstalk). Neither reports a specific threshold. Expect Cloudflare to escalate (challenges, then blocks) rather than return a clean 429.

## 3. Terms of Service

[Tock Terms of Use](https://www.exploretock.com/terms), effective date February 12, 2026:

- **§8.4 Do Not Crawl the Services:** "Robots, spiders, scripts, scrapers, crawlers, and all similar technologies are strictly prohibited. You agree not to use or provide software (except for general purpose web browsers and email clients, or software expressly licensed by Tock) or services that circumvent, interact, or interoperate with our Services in ways that are prohibited by these Terms. The use by you, or anyone authorized by you, of machines, computers, scripts or any automated system on the Site is strictly prohibited and may result in criminal liability under the Computer Fraud and Abuse Act…"
- **§8.1:** without written consent you may not "dissemble, decompile or reverse engineer any part of the Services". That covers decoding the protobuf schema.
- Tock "reserves the right to restrict or deny Booking purchasing privileges to anyone that Tock determines to be, or has been, in violation of these Terms" (Bookings section). The realistic risk is a ban of the user's Tock account and IP, not only blocked requests. Keeping the checker signed out keeps it apart from the user's account, but the IP can still be blocked.

No exception exists for personal or read-only use. Any program that reads Tock breaks §8.4, so the risk has to be accepted explicitly in a map decision.

## 4. How prepaid and ticketed experiences show up

- Tock models everything as an **experience** (`ticketType`) sold as **tickets**. A dinner "reservation" is a ticket type too. Each experience has a `priceType` (`ticketPriceInformation.priceType`, e.g. `PREPAID`, or `DEPOSIT`), a per-person price (`pricePerPerson {minCents,maxCents}`, and `priceCents` per slot) and allowed `partySize[]` ([tock-mcp](https://github.com/chrischall/tock-mcp/blob/main/docs/TOCK-API.md)). Tock's help centre describes prepaid (full payment up front), deposit, credit-card-hold and free reservation types ([Tock help, via search](https://tock.zendesk.com/hc/en-us/articles/360031145011)).
- One venue often has **several experiences**, such as the dining room menu, the counter, the salon/bar and special events. Each has its own slug, party sizes and slots. Calendar rows link to an experience through `ticketTypePrice.ticketTypeId`. The checker must report experience name and price alongside each **Open Slot**. It should probably also let each **Tracked Restaurant** choose which experiences count, because add-ons, gift cards and events show up in the same list. Past experiences stay listed too, and the Python monitor filters them out by finding a past year in the name.
- **Party size limits are per experience and per slot.** Some experiences are even-only (`isEvensOnly`), which removes party size 3. Some are counter seats limited to 1–2. Communal and counter rows sell individual seats (`isCommunal`), so `availableTickets` counts seats, not tables.
- **Locked/held tickets.** During checkout, tickets sit in someone's cart as `lockedTickets`/`heldTickets`. If that checkout is abandoned, the tickets return to `availableTickets` a few minutes later. This churn is what produces many **New Slots**, and it also produces flicker, so a slot can appear and vanish between checks.
- **Notify.** Tock's own "Notify" list emails waitlisted guests when matching, publicly bookable availability opens ([Tock Notify help](https://tock.zendesk.com/hc/en-us/articles/29890386127252), returned 403 to fetch; summary taken from search snippet). It is a first-party, ToS-safe alternative alert channel for each restaurant.

## 5. Direct link to a slot

```
https://www.exploretock.com/{venueSlug}/experience/{experienceId}/{experienceSlug}?date=YYYY-MM-DD&size={N}&time=HH%3AMM
```

Example from the source: `https://www.exploretock.com/internationalculinaryinstituteofmyrtlebeach/experience/609140/summer-2026-chefs-table?date=2026-07-09&size=6&time=11%3A45` ([protobuf.md](https://github.com/DylanSimowitz/tock/blob/main/protobuf.md)). `experienceId` and `experienceSlug` come from `ticketType.id` and `ticketType.slug`.

A coarser fallback is `https://www.exploretock.com/{venueSlug}/search?date=YYYY-MM-DD&size=N&time=HH:MM`. Opening the link only shows the slot; the user then books it in the browser (prepaid checkout).

## 6. Request cost: 90 days × 2 party sizes per restaurant

| Method | Requests per Tracked Restaurant per check | At 1 check / 10 min |
|---|---|---|
| Calendar endpoint (1a) | **1 POST** (+1 venue-page GET when the build number or IDs need refreshing; or always 2 if simple) | 144–288 / day |
| SSR search page (1b), one per date × size | 90 × 2 = **180 GETs**, and still no ticket counts | 25,920 / day |

The calendar endpoint covers all released dates (`openDate[]`) and all party sizes in one response. Dates beyond the venue's release horizon simply do not appear, which is normal: many Tock venues release only 30–60 days ahead. With N Tock restaurants in NYC, the load is about N to 2N requests per 10 minutes. That is light compared with a browser user, but every request still has to get through Cloudflare.

## Open questions for the map

1. Do we accept the §8.4 ToS violation for Tock at all, or treat Tock venues as **Offline Restaurants** (link to the page, plus the user's own Tock Notify)?
2. If we read Tock, what is the Cloudflare strategy? The options are a real browser (headless Chrome and stealth: heavier, at odds with the ~$10/month budget), a TLS-impersonating client from a residential IP (for example a home machine), or both. Hosting in a datacenter is likely to be challenged.
3. Which experiences count as tracked for each restaurant (main dining room only, or counter and bar too)?

## Sources

- Tock Terms of Use, effective 2026-02-12: https://www.exploretock.com/terms
- Tock reservation API data model (merchant side): https://api.exploretock.com/docs/latest/reservation.html
- DylanSimowitz/tock, a read-only monitor with protobuf notes: https://github.com/DylanSimowitz/tock
- chrischall/tock-mcp, reverse-engineered surface doc: https://github.com/chrischall/tock-mcp/blob/main/docs/TOCK-API.md
- TianqiYe/tockstalk-bot, a Playwright stealth bot (evidence of Cloudflare behaviour): https://github.com/TianqiYe/tockstalk-bot
- Tock help centre (Notify; reservation types): https://tock.zendesk.com/hc/en-us/articles/29890386127252, https://tock.zendesk.com/hc/en-us/articles/360031145011
- My own probe of response headers, 2026-12-11: 403 + `cf-mitigated: challenge` on `/robots.txt` and `/le-bernardin`, 200 on `/terms`.
