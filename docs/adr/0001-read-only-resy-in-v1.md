# Read only Resy in v1; every other platform is an Offline Restaurant

Every booking platform forbids automated reading in its terms of service, and none has a public consumer API. We accept that risk for Resy only: it covers 30 of the restaurants, a whole 90-day calendar costs 2 requests per restaurant, open-source readers have proven it works, and it needs no account that could be banned. Tock, OpenTable and SevenRooms restaurants are Offline Restaurants: the page shows how to book them, and the owner relies on those platforms' own "Notify" waitlist emails.

## Considered Options

- **Read Tock too.** It is one request per restaurant, but it sits behind a Cloudflare challenge that needs a real or disguised browser, and its terms ban reverse engineering outright.
- **Read OpenTable too.** Akamai blocks plain requests, and it takes about one request per date per party size (180 to cover the Tracking Window). Its official Partner API needs approval as a business.
- **Track nothing automatically.** Then there would be no tool.

Research: `docs/research/` (one file per platform).
