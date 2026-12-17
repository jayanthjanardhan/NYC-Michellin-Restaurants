# Run the tracker on the owner's MacBook, not a server

The tracker runs on the owner's MacBook as a LaunchAgent, and serves the page on 127.0.0.1 only. Its first real Check from a DigitalOcean Droplet was blocked by Resy's bot protection (Imperva) after about 8 requests at 1.5 s spacing. Every request after that got an empty HTTP 500, and it was still blocked 20 minutes later, while the home connection kept working ([#37](https://github.com/jayanthjanardhan/NYC-Michellin-Restaurants/issues/37)). Data-center addresses get far less leeway than a home one, and the owner has no always-on machine at home. So we accept that the tracker checks only while the MacBook is awake. After more than an hour asleep, each restaurant's next Read is a silent Baseline (ADR 0003): openings that appeared during that time are lost, not alerted late. Because the page is served only on 127.0.0.1, it needs no password and no Tailscale. How to run and redeploy it: `docs/running-on-the-mac.md`.

## Considered Options

- **A DigitalOcean Droplet, with the page reached over Tailscale.** This was chosen first ([#19](https://github.com/jayanthjanardhan/NYC-Michellin-Restaurants/issues/19)). Spaced test requests on 2026-12-12 worked ([#21](https://github.com/jayanthjanardhan/NYC-Michellin-Restaurants/issues/21)), but a real Check was blocked on 2026-12-15, and the Droplet was deleted.
- **Other cloud hosts (Fly.io, and so on).** They would hit the same data-center IP problem.
- **Scheduled cloud jobs (GitHub Actions, Railway cron, Fly scheduled machines, Cloudflare Workers).** Already rejected for being late, dropped or too infrequent, for request limits, or for cost (`docs/research/hosting-and-email.md`).

## Consequences

- Run only one copy against the database, or the requests to Resy double.
- The Mac's home IP is now the one that matters, which is why ADR 0006 exists.
