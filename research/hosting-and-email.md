# Research: hosting and email delivery under $10/month

Ticket: #6 "What hosting and email delivery fit under $10/month?" (parent map #1)
Researched: 2026-12-11, from official pricing and docs pages (fetched that day). Prices exclude tax/VAT.

## Requirements this is measured against

- A checker that polls ~70 restaurants on Resy, Tock and OpenTable **every few minutes, 24/7**.
- Persistent storage of **Open Slot** history.
- A small web page.
- **Alert** emails delivered within ~10 minutes of an Open Slot appearing.
- Single user, ~$10/month all-in.

## Short answer

- **Hosting:** an always-on small VM/container running an in-process scheduler plus SQLite on local disk is the
  simplest fit. Cheapest verified options: **DigitalOcean Basic Droplet $4-6/mo** or **Fly.io shared-cpu-1x
  ($2.19-3.69/mo) + 1 GB volume ($0.15/mo)**. Both leave most of the budget unused.
- **Platform cron services are a poor fit** for "every few minutes": GitHub Actions and Railway floor at 5 minutes
  with documented delays/drops; Fly scheduled Machines are hourly at best; Cloudflare's free plan allows only 10 ms
  CPU per cron run and 50 subrequests.
- **Email:** **Resend free (3,000/mo, 100/day)** or **Gmail SMTP with an app password** (500/day, sending to yourself)
  cost $0 and cover a single user's Alerts. Postmark free is only 100/mo; SES needs sandbox exit and is not
  free past the new-account credits.
- **Biggest unknown: outbound IP reputation.** No platform documents whether Resy/Tock/OpenTable block datacenter
  IPs; every option here egresses from a datacenter (Azure/AWS for GitHub Actions). This must be tested
  empirically before committing (see "Open questions").

## Hosting comparison

| Option | Cheapest fit | Schedule frequency / reliability | Persistent storage | Web page | Outbound IP |
|---|---|---|---|---|---|
| **DigitalOcean Droplet** | $4/mo (512 MiB, 1 vCPU, 10 GiB, 500 GiB transfer); $6/mo (1 GiB, 25 GiB) [1] | Unlimited: you run your own cron/loop | Local SSD (10-25 GiB) | Yes, any server | DigitalOcean datacenter IP, dedicated to you |
| **Hetzner Cloud** | US (Ashburn/Hillsboro): CPX11 listed at **€17.99/mo** (2 vCPU, 2 GB, 1 TB traffic, incl. IPv4) [2]. Cheaper CX23 €5.99 / CPX02 €5.49 are EU-only and marked "currently unavailable" [2][3] | Unlimited (own cron) | Local NVMe | Yes | Hetzner datacenter IP. EU servers add transatlantic latency to US APIs |
| **Fly.io** | shared-cpu-1x 256 MB **$2.19/mo**, 512 MB **$3.69/mo**; volume **$0.15/GB-mo**; dedicated IPv4 $2/mo optional (shared IPv4 free) [4] | Always-on Machine with in-process scheduler: unlimited. Built-in scheduled Machines only `hourly/daily/weekly/monthly`, "fuzzy" [5] | Volumes (billed even when stopped) [4] | Yes | Fly datacenter IP (shared egress unless configured) |
| **Railway** | Hobby **$5/mo incl. $5 usage**; RAM ~$10/GB-mo, vCPU ~$20/vCPU-mo, volume ~$0.15/GB-mo, egress $0.05/GB [6] | Cron: min **5 min** between runs, UTC; "does not guarantee minute-level timing", runs skipped if previous still active [7]. Or always-on service with own loop | Volumes | Yes | Railway (cloud) IP |
| **Render** | Paid web service **$7/mo** (512 MB); cron **$0.00016/min** prorated; disk **$0.25/GB-mo**; Hobby workspace $0 [8] | Free web services spin down after 15 min idle, ~1 min wake [9] so not usable for 24/7 checking; paid service or cron jobs OK | Disk on paid only; free Postgres **expires after 30 days** [9] | Yes | Render cloud IP |
| **Cloudflare Workers + Cron Triggers** | Free; Paid **$5/mo min** [10] | Cron down to every minute, UTC; may be missed during ~15 min config propagation; runs on "underutilized machines" [11]. **Free: 10 ms CPU per cron, 50 subrequests, 5 triggers/account**; Paid: 30 s default / 5 min CPU, 10,000 subrequests [12] | D1 (free 5 GB, 100k rows written/day) and KV (free 1,000 writes/day) [10] | Yes (Workers) | Cloudflare edge IPs; platforms themselves may sit behind Cloudflare bot management (unverified) |
| **GitHub Actions scheduled workflows** | Free in public repos; private: $12/mo included compute, Linux 2-core $0.006/min [13] | Min **every 5 min**; delayed under load (esp. top of hour); "some queued jobs may be dropped"; disabled after 60 days without repo activity in public repos [14] | None between runs (would need to commit to the repo or an external DB) | GitHub Pages only (static) | Azure/AWS runner IPs, shared and widely known [15] |

### Cost sanity check

- A run every 5 min = 8,640 runs/month. On GitHub Actions in a private repo, even 1 billed minute per run is
  8,640 min x $0.006 = ~$52/mo, far over budget (public repo would be free but exposes the config). Derived from [13].
- Railway always-on at 0.25 GB RAM and modest CPU fits inside the $5 Hobby credit only if CPU use stays low; usage
  above the credit is billed. Derived from [6].
- DigitalOcean $6 or Fly ~$4 (512 MB + 1 GB volume) leaves ~$4-6 of headroom for a dedicated IP or proxy if needed.

## Email comparison

| Service | Free tier | Cheapest paid | Setup | Notes |
|---|---|---|---|---|
| **Resend** | **3,000/mo, 100/day**, 3 domains [16] | Pro $20/mo, 50k/mo [16] | API key + verify a sending domain (DNS records) | Shared IPs; dedicated IP only on Scale ($30 add-on) [16]. Requires owning a domain |
| **Postmark** | **100/mo**, does not expire [17] | Basic $15/mo, 10k/mo [17] | API token + sender signature/domain | 100/mo may be tight if Alerts are chatty |
| **Amazon SES** | No permanent free tier; new AWS accounts get up to $200 credits (6-month free plan) [18]. $0.10 per 1,000 a la carte [18] | Pay-as-you-go | Verify identity; new accounts start in **sandbox** (verified recipients only, 200/24h, 1/s); production access reviewed within ~96 h [19] | Cheapest at scale, most setup |
| **Gmail SMTP** | **500 emails/day** for personal accounts [20] | n/a | Needs 2-Step Verification + app password [21]; smtp.gmail.com | Sending from your own Gmail to yourself; no domain needed. App passwords unavailable with Advanced Protection or security-key-only 2SV [21] |

For one user, Alert volume is tiny (tens per day at most), so any free tier except Postmark's 100/mo comfortably
fits. Gmail-to-self is the lowest setup cost; Resend is the cleanest API if a domain is available.

## Open questions / not verified

- **Datacenter IP blocking by Resy / Tock / OpenTable.** No first-party source found; these platforms do not
  publish their bot policies. Must be tested by making a few availability requests from each candidate host
  (and compared with a residential connection). If blocked, fallbacks are a home machine (e.g. Raspberry Pi,
  residential IP) or a residential proxy (not priced here).
- **Hetzner US pricing** (€17.99 for CPX11 in US) as reported from the plan page looked high; confirm in the
  Hetzner Console before ruling it out.
- **Gmail SMTP deliverability** to self is expected to be fine but was not tested.
- Whether 10 ms CPU on Cloudflare Free suffices for polling 70 restaurants: almost certainly not (50 subrequest
  cap alone is below 70+ calls per sweep) [12].

## Sources

1. DigitalOcean Droplet pricing - https://www.digitalocean.com/pricing/droplets
2. Hetzner Cloud Regular Performance - https://www.hetzner.com/cloud/regular-performance/
3. Hetzner Cloud Cost-Optimized - https://www.hetzner.com/cloud/cost-optimized/ (and overview https://www.hetzner.com/cloud/)
4. Fly.io pricing - https://docs.fly.io/about/pricing
5. Fly.io `fly machine run --schedule` - https://docs.fly.io/machines/flyctl/fly-machine-run/
6. Railway pricing - https://railway.com/pricing
7. Railway cron jobs - https://docs.railway.com/reference/cron-jobs
8. Render pricing - https://render.com/pricing
9. Render free instances - https://render.com/docs/free
10. Cloudflare Workers pricing - https://developers.cloudflare.com/workers/platform/pricing/
11. Cloudflare Cron Triggers - https://developers.cloudflare.com/workers/configuration/cron-triggers/
12. Cloudflare Workers limits - https://developers.cloudflare.com/workers/platform/limits/
13. GitHub Actions billing - https://docs.github.com/en/billing/concepts/product-billing/github-actions
14. GitHub Actions `schedule` event - https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows
15. GitHub-hosted runners - https://docs.github.com/en/actions/concepts/runners/github-hosted-runners
16. Resend pricing - https://resend.com/pricing
17. Postmark pricing - https://postmarkapp.com/pricing
18. Amazon SES pricing - https://aws.amazon.com/ses/pricing/
19. Amazon SES production access - https://docs.aws.amazon.com/ses/latest/dg/request-production-access.html
20. Gmail sending limits - https://support.google.com/mail/answer/22839
21. Google app passwords - https://support.google.com/accounts/answer/185833
