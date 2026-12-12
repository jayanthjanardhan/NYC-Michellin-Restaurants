# NYC Michelin Availability Tracker: v1 Spec

Status: **draft**, 2026-12-11. Section 7 lists the decisions still open; v1 is build-ready once those are settled.
Vocabulary follows [GLOSSARY.md](GLOSSARY.md). Detailed findings are in [docs/research/](docs/research/).

## 1. Goal

A personal tool for one user (the repo owner) that:

1. Tracks every **Open Slot** for party sizes **2 and 3** at every **Tracked Restaurant** across the 90-day **Tracking Window**.
2. Shows them all on a simple, read-only web page.
3. Emails an **Alert** within about **10 minutes** when a **New Slot** appears inside the **Alert Window** (next 14 days) during **Preferred Seating**.

The tool only tracks. The user books every reservation themselves through the links it provides.

## 2. Decided requirements

| Area | Decision |
|---|---|
| Users | One user. No accounts, no multi-user support. |
| Restaurants | All NYC Michelin-starred restaurants (1–3 stars), as a static, hand-maintained list. |
| Party sizes | 2 and 3, tracked separately. |
| Tracking Window | Rolling 90 days from today. |
| New Slot | An Open Slot that exists now but did not exist at the previous successful check (cancellation or newly added seating). Exceptions in 7.2. |
| Alert Window | New Slots on dates from today through the next 13 days (New York time) trigger Alerts. New Slots further out appear only on the web page. |
| Preferred Seating | 5–8 pm every day, plus 12 noon–3 pm on Saturday and Sunday. Friday counts as a weekday. Applies to Alerts only. |
| Alert delivery | Email. One email per check, listing every New Slot that check found. |
| Alert latency | About 10 minutes from a slot appearing to the email. |
| Web page | Read-only list of every current Open Slot at every time, filterable by restaurant, date and party size, with a booking link per slot. |
| Offline Restaurants | Shown on the web page with their booking link or phone number, but not checked. |
| Booking | Not automated. Links only. |
| Hosting budget | About $10/month all-in. |

## 3. Restaurant list

Source: [docs/research/nyc-starred-restaurant-platforms.md](docs/research/nyc-starred-restaurant-platforms.md) (full table with booking URLs, sources and confidence).

- **Edition:** MICHELIN Guide New York 2025. **The 2026 stars are announced on 14 Dec 2026**; re-check the list right after and diff it.
- **69 Tracked Restaurants:** 5 three-star, 14 two-star, 50 one-star.

| Platform | Restaurants | Status in v1 |
|---|---|---|
| Resy | 30 | Checked (subject to decision 7.1) |
| Tock | 16 | Checked or Offline (decision 7.1) |
| OpenTable | 16 | Checked or Offline (decision 7.1) |
| SevenRooms | 6 (Sushi Noz, Noz 17, Meju, Semma, YingTao, Rezdôra) | Offline Restaurant |
| Unknown | 1 (Oxomoco) | Offline Restaurant until verified |

Before building, verify by hand in a browser the 10 low-confidence rows and the 7 missing Resy venue links flagged in the research file.

## 4. Reading availability, per platform

All three platforms **forbid automated reading in their terms of service** and none offers a public consumer API. See decision 7.1.

| | Resy | Tock | OpenTable |
|---|---|---|---|
| Access | Private web API (`api.resy.com`), public client key from resy.com's own JavaScript, no login | Private protobuf endpoint (`/api/consumer/calendar/full/v2`), no login | Private web endpoints, no login. Official Partner API exists but requires business approval |
| Calls per restaurant per check | 2 calendar calls (one per party size) for all 90 days, plus 1 per available date for times | 1 call covers all dates and both party sizes | ~1 per date per party size (28 for the Alert Window, 180 for all 90 days); a multi-day call may cut this but is unconfirmed |
| Bot protection | PerimeterX loaded on site; open-source readers work with 1–2 s spacing | Cloudflare challenge; needs a real or disguised browser | Akamai; plain requests blocked; working tools drive a real Chrome |
| Terms of service | Forbids crawling; bans accounts using bots | Bans any automated system and reverse engineering | Bans automated "monitoring"; robots.txt names the availability endpoints |
| Booking link | `resy.com/link?venue_id=…&date=…&seats=…` (date + size; user taps the time) | `exploretock.com/{venue}/experience/{id}/{slug}?date=…&size=…&time=…` | `opentable.com/r/{slug}?covers=…&dateTime=…` |
| Not verified | Verified live 2026-12-12 from the Droplet and from home ([#21](https://github.com/jayanthjanardhan/NYC-Michellin-Restaurants/issues/21)) | Calendar endpoint not called live | Multi-day endpoint completeness |

Platform-specific notes:

- **Tock:** every booking is an "experience" with a payment type and allowed party sizes; some are even-numbers-only, so size 3 may not exist. Seats held during someone's checkout come back if abandoned, so slots can flicker.
- **Resy:** a new time on a date that is already available is visible only by re-reading that date's times, so available dates in the Alert Window must be re-read each check.

Details: [Resy](docs/research/resy-availability.md) · [Tock](docs/research/tock-availability.md) · [OpenTable](docs/research/opentable-availability.md).

## 5. Hosting and email

Source: [docs/research/hosting-and-email.md](docs/research/hosting-and-email.md).

- **Proposed host:** one small always-on server running its own scheduler, with **SQLite** on local disk. DigitalOcean Droplet ($4–6/mo) or Fly.io's smallest machine (~$2–4/mo plus a small volume).
- **Rejected:** GitHub Actions and Railway cron (5-minute minimum, runs can be late or dropped; GitHub Actions would cost ~$52/mo in a private repo), Fly scheduled machines (hourly at most), Cloudflare Workers free (too few requests per run), Render free (sleeps).
- **Proposed email:** Gmail SMTP with an app password (500/day, no domain needed). Resend (3,000/mo free) is the alternative if you own a domain. **Blocked on the Droplet:** DigitalOcean blocks outgoing SMTP (ports 587 and 465 time out, tested 2026-12-12), so the sending route is reopened in [#22](https://github.com/jayanthjanardhan/NYC-Michellin-Restaurants/issues/22).
- **Cloud IP blocking (Resy): tested, not blocked.** On 2026-12-12 the DigitalOcean Droplet (nyc3) and a home connection got identical responses from Resy ([#21](https://github.com/jayanthjanardhan/NYC-Michellin-Restaurants/issues/21)). Blocking under sustained polling is still possible; §7.6 detects it, and the fallback is an always-on machine at home.

## 6. Out of scope for v1

- Automated booking.
- Other users, including family members.
- Non-starred restaurants (Bib Gourmand, Recommended).
- Party sizes other than 2 and 3.
- SMS and push notifications.
- Reading SevenRooms.

## 7. Open decisions

Each has a recommendation; confirm or change it to make the spec build-ready.

**7.1 Terms-of-service risk, per platform.** Reading any platform breaks its terms. Options: accept the risk for all three; accept it for some and treat the rest as Offline Restaurants; or track none automatically.
*Recommendation:* accept it for **Resy** only (30 restaurants, cheapest to read, proven open-source readers, no account involved). Treat **Tock** and **OpenTable** as Offline Restaurants in v1 and rely on their own "Notify" waitlist emails for those.

**7.2 When a New Slot should not trigger an Alert.** *Decided* ([#16](https://github.com/jayanthjanardhan/NYC-Michellin-Restaurants/issues/16)):

1. **Same slot** = restaurant + date + seating time + party size (+ Tock experience, if Tock is tracked).
2. **Baseline:** a restaurant's first successful read (first check ever, or newly added to the list) is recorded with no Alert.
3. **Failed reads are unknown, never empty.** A failed read (whole restaurant, or one Resy date's times) never overwrites the last good state and never counts as a slot being gone.
4. **Re-baseline after an outage:** if a restaurant's scheduled reads failed or did not run for more than 1 hour, its next good read is a silent Baseline. Shorter gaps, and reads that are old only because of their normal schedule, are compared normally.
5. **Reappearing slots:** a slot that comes back after being gone (across successful reads) for less than 1 hour never alerts, whatever its history. Gone 1 hour or more, it alerts again.
6. **No confirmation:** a New Slot alerts on the first check that sees it.
7. **Midnight rollover:** slots already seen before their date entered the Alert Window are not New Slots.
8. **Release drops** (dates newly released inside the Alert Window) do alert.
9. **Boundaries:** New York time. Alert Window = today plus the next 13 days. Preferred Seating includes both ends: 5:00–8:00 pm daily, 12:00–3:00 pm Saturday and Sunday.
10. **Too soon:** slots starting within 1 hour of the check (or already past) do not alert; they still show on the page.
11. **No quiet hours:** Alerts go out at any hour.
12. **Decided once:** whether a slot alerts is settled at the check where it first appears; a suppressed slot never alerts later for staying open.

**7.3 Checking schedule.**
*Recommendation (if Resy only):* every 5 minutes, re-read all 90 days via the calendar call, plus times for available dates inside the Alert Window; times for dates beyond the Alert Window every 60 minutes. Space requests 1–2 s apart. That is about 60–100 requests per check, well inside the 10-minute target.

**7.4 Web page layout.**
*Recommendation:* one page, grouped by date, then restaurant, showing times as booking-link chips, with filters for party size, restaurant, stars and "Alert Window only". Offline Restaurants in a separate section with booking links. A clickable mock-up before building is optional.

**7.5 Access to the web page.**
*Recommendation:* protect it with a single password (HTTP basic auth). The data isn't sensitive, but an open page invites scraping of your own scraper.

**7.6 Detecting blocking.**
*Recommendation:* if a platform fails for 3 checks in a row, send one "checker is failing" email, and one "recovered" email when it works again. Show the last successful check time per platform on the web page.

**7.7 Tech stack.**
*Recommendation:* Python (requests + SQLite + a minimal web framework such as FastAPI or Flask) in one process with a built-in scheduler, deployed to the DigitalOcean Droplet.

**7.8 Pre-build checks.**
*Recommendation:* before coding, (a) make one Resy calendar request from the chosen host to confirm it isn't blocked, and (b) update the restaurant list after the 14 Dec 2026 announcement.
