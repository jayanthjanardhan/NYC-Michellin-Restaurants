# NYC Michelin Availability Tracker: v1 Spec

Status: **built**, 2026-12-17. v1 is on `main` and runs on the owner's MacBook (§5). Section 7 records each decision; later changes are in [docs/adr/](docs/adr/).
Vocabulary follows [GLOSSARY.md](GLOSSARY.md). Detailed findings are in [docs/research/](docs/research/).

## 1. Goal

A personal tool for one user (the repo owner) that:

1. Tracks every **Open Slot** for party sizes **2 and 3** at every **Tracked Restaurant** across the 90-day **Tracking Window**.
2. Shows them all on a simple, read-only web page.
3. Shows an **Alert** on that page usually within about **25 minutes**, at worst about an hour, when a **New Slot** appears inside the **Alert Window** (today plus the next 13 days) during **Preferred Seating**. Alerts are page-only: the user checks the page; nothing is sent.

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
| Alert delivery | Page-only ([decided 2026-12-12](https://github.com/jayanthjanardhan/NYC-Michellin-Restaurants/issues/10)). One Alert per check, grouping every New Slot that check found, in an Alert list on the web page. No email, pop-ups or push. |
| Alert list | The last 15 days of Alerts. Alerts not yet seen in this browser are highlighted (last visit remembered by the browser), and the tab title shows the unseen count, e.g. "(3) NYC Michelin". Each slot in an Alert shows whether it is still open or gone. |
| Alert latency | A New Slot usually appears in the Alert list within about 25 minutes, at worst about an hour: each restaurant is read every 15–25 minutes when it has a few open dates, and about hourly when every near date is open at every restaurant (only 3 fit in a Check), within a budget of 100 Resy requests per Check (§7.3, [ADR 0007](docs/adr/0007-a-request-budget-per-check.md)). Seeing it is up to the user. |
| Web page | Read-only "Board": new-Alert cards on top, then a restaurant × day grid of every current Open Slot with booking links per time. Layout in §7.4. |
| Offline Restaurants | Shown on the web page with their booking link or phone number, but not checked. |
| Booking | Not automated. Links only. |
| Hosting budget | About $10/month all-in. Current: $0, running on the owner's MacBook (§5). |
| Checking hours | Only while the MacBook is awake. After more than an hour asleep, the next Read is a silent Baseline (§7.2 rule 4), so missed openings are lost, not falsely alerted. |

## 3. Restaurant list

Source: [docs/research/nyc-starred-restaurant-platforms.md](docs/research/nyc-starred-restaurant-platforms.md) (full table with booking URLs, sources and confidence).

- **Edition:** MICHELIN Guide New York 2026 (stars announced 14 Dec 2026; [#36](https://github.com/jayanthjanardhan/NYC-Michellin-Restaurants/issues/36)). The list itself is `restaurants.yaml`.
- **71 Tracked Restaurants:** 5 three-star, 15 two-star, 51 one-star.

| Platform | Restaurants | Status in v1 |
|---|---|---|
| Resy | 36 | Checked |
| Tock | 15 | Offline Restaurant (decision 7.1) |
| OpenTable | 14 | Offline Restaurant (decision 7.1) |
| SevenRooms | 4 (Sushi Noz, Noz 17, Semma, Rezdôra) | Offline Restaurant |
| Unknown | 2 (Joo Ok, Or'esh) | Offline Restaurant. Joo Ok books on Resy; it is checked once its venue id is found. |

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

## 5. Hosting

Source: [docs/research/hosting-and-email.md](docs/research/hosting-and-email.md).

- **Proposed host:** one small always-on server running its own scheduler, with **SQLite** on local disk. DigitalOcean Droplet ($4–6/mo) or Fly.io's smallest machine (~$2–4/mo plus a small volume).
- **Rejected:** GitHub Actions and Railway cron (5-minute minimum, runs can be late or dropped; GitHub Actions would cost ~$52/mo in a private repo), Fly scheduled machines (hourly at most), Cloudflare Workers free (too few requests per run), Render free (sleeps).
- **Chosen host (2026-12-15): the owner's MacBook**, as a login service (LaunchAgent), with the page at `http://127.0.0.1:8000`. How to run and redeploy it: [docs/running-on-the-mac.md](docs/running-on-the-mac.md). The DigitalOcean Droplet chosen first ([#19](https://github.com/jayanthjanardhan/NYC-Michellin-Restaurants/issues/19)) was deleted because Resy blocked it (below, [#37](https://github.com/jayanthjanardhan/NYC-Michellin-Restaurants/issues/37)). The owner has no always-on machine at home, so the tracker checks only while the MacBook is awake.
- **No email in v1.** Alerts are page-only. For a later version: DigitalOcean blocks outgoing SMTP (ports 587 and 465), so email would go through the Gmail API over HTTPS; see the research on branch [`research/droplet-email`](https://github.com/jayanthjanardhan/NYC-Michellin-Restaurants/blob/research/droplet-email/docs/research/droplet-email.md) ([#22](https://github.com/jayanthjanardhan/NYC-Michellin-Restaurants/issues/22)).
- **Cloud IP blocking (Resy): blocked.** On 2026-12-12 a few spaced requests from the DigitalOcean Droplet (nyc3) got the same answers as from home ([#21](https://github.com/jayanthjanardhan/NYC-Michellin-Restaurants/issues/21)). But on 2026-12-15 the first real Check from the Droplet was blocked by Resy's bot protection (Imperva) after about 8 requests at 1.5 s spacing: every later request got an empty HTTP 500, still so 20 minutes later, while the home connection kept working. Data-center addresses get far less leeway than a home one. To protect the home address, a Check skips the rest of a restaurant after 3 of its Reads fail in a row, and stops making requests after 6 failed Reads in a row (a working calendar doesn't restart the count of refused times) ([ADR 0006](docs/adr/0006-stop-a-check-when-resy-keeps-refusing.md)).

## 6. Out of scope for v1

- Automated booking.
- Other users, including family members.
- Non-starred restaurants (Bib Gourmand, Recommended).
- Party sizes other than 2 and 3.
- SMS and push notifications.
- Email Alerts (a later version may add them; see §5).
- Any notification while the page is closed (web push, browser pop-ups), and phone notifications.
- Reading SevenRooms, restaurants' own websites, or any platform other than Resy, Tock and OpenTable. Those restaurants are Offline Restaurants.

## 7. Open decisions

Each has a recommendation; confirm or change it to make the spec build-ready.

**7.1 Terms-of-service risk, per platform.** Reading any platform breaks its terms. Options: accept the risk for all three; accept it for some and treat the rest as Offline Restaurants; or track none automatically.
*Recommendation:* accept it for **Resy** only (30 restaurants, cheapest to read, proven open-source readers, no account involved). Treat **Tock** and **OpenTable** as Offline Restaurants in v1 and rely on their own "Notify" waitlist emails for those.

**7.2 When a New Slot should not trigger an Alert.** *Decided* ([#16](https://github.com/jayanthjanardhan/NYC-Michellin-Restaurants/issues/16)):

1. **Same slot** = restaurant + date + seating time + party size (+ Tock experience, if Tock is tracked).
2. **Baseline:** a restaurant's first successful read (first check ever, or newly added to the list) is recorded with no Alert.
3. **Failed reads are unknown, never empty.** A failed read (whole restaurant, or one Resy date's times) never overwrites the last good state and never counts as a slot being gone.
4. **Re-baseline after an outage:** if the tracker wasn't running for more than 1 hour (the Mac asleep, the app stopped), or a restaurant's own reads kept failing for more than 1 hour, its next good read is a silent Baseline. Shorter gaps, reads that are old only because of their normal schedule, and a restaurant that only waited its turn for the request budget (§7.3), however long, are compared normally ([decided on #40](https://github.com/jayanthjanardhan/NYC-Michellin-Restaurants/issues/40#issuecomment-7819662737)).
5. **Reappearing slots:** a slot that comes back after being gone (across successful reads) for less than 1 hour never alerts, whatever its history. Gone 1 hour or more, it alerts again.
6. **No confirmation:** a New Slot alerts on the first check that sees it.
7. **Midnight rollover:** slots already seen before their date entered the Alert Window are not New Slots.
8. **Release drops** (dates newly released inside the Alert Window) do alert.
9. **Boundaries:** New York time. Alert Window = today plus the next 13 days. Preferred Seating includes both ends: 5:00–8:00 pm daily, 12:00–3:00 pm Saturday and Sunday.
10. **Too soon:** slots starting within 1 hour of the check (or already past) do not alert; they still show on the page.
11. **No quiet hours:** Alerts are recorded at any hour.
12. **Decided once:** whether a slot alerts is settled at the check where it first appears; a suppressed slot never alerts later for staying open.

**7.3 Checking schedule.**
*Decided* ([#34](https://github.com/jayanthjanardhan/NYC-Michellin-Restaurants/issues/34), [#40](https://github.com/jayanthjanardhan/NYC-Michellin-Restaurants/issues/40)): a Check every 5 minutes, sending **at most 100 requests to Resy**, spaced 1–2 s apart ([ADR 0007](docs/adr/0007-a-request-budget-per-check.md)).

1. A Check reads **whole restaurants**, least recently read first: both calendars (all 90 days), then the times of every available date in the Alert Window plus the day that rolls into it at midnight. It starts a restaurant only while the worst case for one (32 requests) still fits. A restaurant left out is first in the next Check; nothing about it changes.
2. With what is left, it reads the times of later dates, for each restaurant it read whose hourly later-dates read is due. A later date left unread is read again next Check.
3. So each restaurant is read every 15–25 minutes when it has a few open dates, about hourly at worst, and a Baseline (first Check, or after more than an hour asleep) is spread over several Checks and alerts on nothing.

The first live Check, before the budget, was a Baseline of 36 restaurants: 1,342 requests in 33 minutes, and Resy blocked the home IP (#40).

**7.4 Web page layout.** *Decided: the "Board" layout* ([#17](https://github.com/jayanthjanardhan/NYC-Michellin-Restaurants/issues/17); prototype variant B on branch [`prototype/availability-page`](https://github.com/jayanthjanardhan/NYC-Michellin-Restaurants/blob/prototype/availability-page/prototypes/availability-page/index.html)). One page, top to bottom:

1. **Red failure banner** (§7.6), only while a platform is failing.
2. **Header:** title and status line (e.g. "Resy checked 2 min ago · Tock, OpenTable, SevenRooms not checked").
3. **Since your last visit:** one card per unseen Alert, side by side. Each card lists its New Slots with **Book** or **gone**. Buttons: **Mark all seen**, and **Show all Alerts, 15 days**, which opens the same cards for every Alert in the Alert list.
4. **Board:** a grid with one row per checked restaurant (most stars first) and one column per day, after the restaurant's name, its address (a link to Google Maps, [#46](https://github.com/jayanthjanardhan/NYC-Michellin-Restaurants/issues/46)) and its cuisine as the MICHELIN Guide labels it ([#85](https://github.com/jayanthjanardhan/NYC-Michellin-Restaurants/issues/85)). It shows the Alert Window (14 days) first; arrows page 14 days at a time through the 90-day Tracking Window. Each cell shows the number of Open Slots that day, shaded by count, with a blue outline if it holds a slot from an unseen Alert. Clicking a cell shows its times as booking-link chips, Preferred Seating times highlighted. One filter: party size (2, 3 or both).
5. **Offline Restaurants** as grey rows at the bottom of the board, each with its address, its cuisine and how to book it (link or phone).

The tab title shows the unseen count. The restaurant, stars and "Alert Window only" filters of the earlier recommendation are dropped: the board's rows and default 14-day view cover them. At full size the board has 36 checked rows and 35 offline rows.

**7.5 Access to the web page.**
*Decided:* the page is served on the MacBook itself at `127.0.0.1` only, so it is not reachable from any network and needs no password. (While the tracker ran on the Droplet, the page was reachable only over **Tailscale**.)

**7.6 Detecting blocking.**
*Decided:* if a platform fails for 3 checks in a row, show a red banner at the top of the web page until it works again. A check that asks for times and gets none has failed, even if calendars still work. Show the last successful check time per platform on the page. If the whole checker or server is down, that time is the only sign.

**7.7 Tech stack.**
*Decided (accepted with the spec review, 2026-12-12):* Python (requests + SQLite + a minimal web framework such as FastAPI or Flask) in one process with a built-in scheduler, running on the owner's MacBook (§5). The app uses Flask.

**7.8 Pre-build checks.**
*Recommendation:* before coding, (a) make one Resy calendar request from the chosen host to confirm it isn't blocked, and (b) update the restaurant list after the 14 Dec 2026 announcement.

**7.9 Storing Open Slot history.** *Decided* ([#24](https://github.com/jayanthjanardhan/NYC-Michellin-Restaurants/issues/24)). Terms (**Check**, **Read**, **Appearance**) are in GLOSSARY.md.

1. **Appearances:** one row per Appearance: restaurant, date, seating time, party size, first seen, last seen, gone at (empty while open). A slot that closes and reopens gets a new row. Current Open Slots = Appearances not yet gone.
2. **Alert decision on the Appearance**, made once when it starts (§7.2 rule 12): alerted, or not alerted with the reason (Baseline, outside Alert Window, outside Preferred Seating, starts within 1 hour, back within 1 hour of its last Appearance).
3. **Ending an Appearance:** "last seen" advances on each successful Read that still shows the slot; "gone at" is set by the first successful Read that no longer does. Failed Reads change nothing. For Resy dates beyond the Alert Window (times read hourly, or less often when a Check's budget is spent, §7.3) the page may notice a slot is gone an hour or more late; Alerts are unaffected.
4. **Alerts:** one row per Check that alerted, linked to its Appearances. "Seen" state lives only in the browser.
5. **Read log:** one row per Read: restaurant, time, success or failure, error text. It drives the failure banner (§7.6), the re-baseline after more than an hour of failed Reads or of the tracker not running (§7.2 rule 4), and the last successful check times.
6. **Retention:** Appearances and Alerts for 1 year; the Read log for 15 days. No raw platform responses are stored.
7. **Restaurant list:** a file in the repo (`restaurants.yaml`: name, address, cuisine, stars, platform, Resy venue id, booking link or phone), loaded at start-up; history refers to restaurants by a stable short name. A newly added restaurant gets a silent Baseline; a removed one leaves the board at once, its open Appearances are ended, and its history is kept.
8. **No backups in v1.** If the database is lost, the checker restarts from a fresh Baseline.
