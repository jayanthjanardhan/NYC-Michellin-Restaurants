# Research: how the Droplet should send Alerts when DigitalOcean blocks SMTP

Ticket: #22 "How should the Droplet send Alerts when DigitalOcean blocks SMTP?" (follows #15 and #20)
Researched: 2026-12-12, using official docs, pricing pages and policy pages fetched that day, plus a live DNS
lookup of `_dmarc.gmail.com`. Where only community or search-excerpt evidence existed, that is said next to the claim.

## Requirements this is measured against

- Send each **Alert** (one email that lists every **New Slot** a check found inside the **Alert Window** and
  **Preferred Seating**) from the $6/mo DigitalOcean Droplet (Ubuntu 24.04, nyc3, new personal account).
- One recipient: the owner's own Gmail inbox. Small volume: at most a few dozen a day, usually far fewer, with bursts.
- No owned domain. Total budget about $10/month, and the Droplet already uses $6.
- Email only: SMS and push are out of scope (SPEC §6). Python is the likely stack.

## Answer in brief

- **The block is official and covers all three ports.** DigitalOcean's docs say SMTP ports **25, 465 and 587** are
  blocked on Droplets "by default", including through a Reserved IP, and tell you to use a third-party email
  service [1][2]. DigitalOcean publishes **no** documented unblock process. Community staff replies describe a
  manual support ticket after **60 days** of account history, with no promise it is granted [3][4]. Don't plan on it.
- **Recommended: the Gmail API over HTTPS (port 443), using an OAuth client created in Google's "Personal mode".**
  Google documents Personal mode for an app whose only user is its creator. It needs **no OAuth verification**,
  shows **no unverified-app screen**, and is "not subject to the OAuth user cap or **7-day test user token
  expiration**" [5][6]. The Droplet sends `users.messages.send` as the owner, to the owner. That is Gmail mail
  signed by Gmail itself, so it has no DMARC problem. Cost: **$0** (Standard-tier Gmail API projects "never incur
  Google Cloud charges") [8]. Limit: the account's ordinary ~500 sends/day [10].
- **Avoid an External app left in "Testing" status.** Its refresh tokens **expire 7 days** after consent [6][7], so
  Alerts would silently stop every week. Moving an External app to "In production" without verification is allowed
  for small apps (users click through the unverified-app warning) [9][11], but 2026 developer-forum reports say the
  "Publish app" button stays disabled until homepage and privacy-policy URLs are filled in [12]. Personal mode
  avoids all of this.
- **Third-party HTTPS email APIs can't send `From: you@gmail.com` cleanly.** Brevo silently rewrites free-mail
  senders to a Brevo domain [13]. Postmark and SMTP2GO refuse gmail.com senders [14][17]. SendGrid and Amazon SES
  verify them but warn the mail will be spam-foldered or rejected because DKIM/SPF cannot align with gmail.com
  [15][16]. Google's own sender rules say "Don't impersonate Gmail From: headers" [18]. gmail.com's DMARC record
  today is `p=none; sp=quarantine` (live lookup, 2026-12-12), and Google says it "will begin" quarantine [18].
- **Best no-Google fallback: Resend with its built-in `onboarding@resend.dev` sender.** It sends only to the
  Resend account's own email address, which is exactly this case. Free tier: 3,000/mo, **100/day**, no domain needed
  [19][20]. Caveat: Resend calls `resend.dev` "only available for testing purposes" [19].
- **Cheapest clean upgrade path: buy a domain** (~$11.17/yr for .com at Cloudflare Registrar, about $0.93/mo) [21],
  then use Resend free with a verified domain. Total stays ~$7/mo.
- **Monthly cost of the recommendation: $0 on top of the $6 Droplet.**

## 1. DigitalOcean's SMTP block

| Question | Finding | Source |
|---|---|---|
| Is it official? | Yes. "SMTP ports 25, 465, and 587 are blocked on Droplets to prevent spam and other abuses on our platform." Applies "to all Droplets by default", including traffic through a Reserved IP. Page last verified 2026-04-07. | [1] |
| When 465/587 were added | Release note: "SMTP ports 465 and 587 are now blocked on Droplets" (2025). Port 25 has been restricted for new accounts since 2022-06-22. | [2][22] |
| What DO recommends | "We recommend using a third-party email as a service provider"; it strongly advises against running your own mail server. | [1] |
| Can it be lifted? | **Not documented by DigitalOcean.** A staff reply quoted on the community site says: "we do require accounts to wait 60 days before we can look into removing the restriction". Other threads report slow or no ticket replies, and a staff answer says that "in many cases this is not possible". | [3][4] (community, not official docs) |
| Fit for this project | Poor. The account is new, so the earliest request would be about mid-February 2027, with no guarantee. And even if granted, Gmail SMTP from a datacenter IP brings no benefit over the Gmail API. | derived |

The Droplet's test on 2026-12-12 (587 and 465 time out) matches the documented policy. Outbound **443** is not
blocked, and the Resy calls already use it (#21), so any HTTPS API works.

## 2. Gmail API over HTTPS from a personal Google account

### How it works

`POST https://gmail.googleapis.com/gmail/v1/users/me/messages/send` with body `{"raw": "<base64url RFC 2822
message>"}`. The scope is `https://www.googleapis.com/auth/gmail.send` [23]. Google classes this scope as
**Sensitive** ("Send email on your behalf") [24], so an ordinary External app would need verification before it
could go public.

### The 7-day refresh-token problem

- "A Google Cloud Platform project with an OAuth consent screen configured for an external user type and a
  publishing status of 'Testing' is issued a refresh token expiring in 7 days", unless the only scopes are
  name/email/profile [7]. The Google Auth Platform audience page says the same: test-user authorizations "will expire
  seven days from the time of consent", and so does any offline refresh token [6].
- Other ways a refresh token dies [7]: unused for **6 months**; the user **changes their password** while the token
  holds Gmail scopes; access revoked; more than **100** refresh tokens per account per client (the oldest is
  silently invalidated).

### How a single-user app avoids it

Three documented routes, best first:

1. **Personal mode (recommended).** "If you are the only user of your app and you create your app using the
   Personal mode onboarding page (`https://console.cloud.google.com/auth/overview/personal`), your app is restricted
   exclusively to your Google Account, does not display the unverified app screen, and does not need to go through
   verification" [5]. The audience page adds that Personal mode apps "are not subject to the OAuth user cap or 7-day
   test user token expiration", that "publishing status is not applicable", that sign-in by any other account fails
   with `client_user_mismatch`, and that the user type **cannot later be changed** to External or Internal [6].
2. **External, published "In production", unverified.** The verification-exemptions page says apps for "fewer than
   100 users" can skip verification. Users "will be allowed to click through 'unverified app' warning screens" [9].
   Unverified apps are capped at 100 new users [11]. Production status removes the Testing-only 7-day rule [6][7].
   Friction: several 2026 Google developer-forum threads report "Publish app" disabled because "the Branding
   configuration is incomplete" (homepage, privacy-policy and terms URLs), with no Google answer [12].
3. **Internal user type.** This avoids the cap and the screen, but only for Google Workspace or Cloud Identity
   organizations [9]. A personal @gmail.com account has no organization, so it doesn't apply.

### Limits and cost

- Quota: `messages.send` costs 100 units. The per-user limit is 6,000 units/minute (that is, 60 sends/minute), far
  above any Alert burst [8].
- Daily sending limit: personal Gmail stops sending at "more than 500 emails sent in a day" [10]. The quota page
  points to those same Gmail limits [8].
- Cost: "On the Standard Tier, projects never incur Google Cloud charges." Scaled-tier charges start 2027-04-01 and
  only after 10,000,000 requests/day [8]. No billing account is needed for this use. (Google Cloud projects can be
  created without one. That is not re-checked here.)

### Deliverability

The message is sent by Gmail as the authenticated owner, so it is DKIM-signed for gmail.com and aligned. No DMARC
issue arises, and it is the same mail path as the app-password plan SPEC §5 already accepted.

## 3. HTTPS transactional email APIs without an owned domain

The core problem: without a domain, the only "From" you can verify is the owner's gmail.com address. A third party
cannot DKIM-sign for gmail.com or appear in its SPF (`v=spf1 redirect=_spf.google.com`), so DMARC fails on
alignment. Today `_dmarc.gmail.com` is `v=DMARC1; p=none; sp=quarantine; rua=mailto:mailauth-reports@google.com`
(dig, 2026-12-12). So mail fails DMARC but is not *ordered* to quarantine by the record. Gmail's sender guidelines,
however, list "Don't impersonate Gmail From: headers. Gmail will begin using a DMARC quarantine enforcement policy"
as a requirement for all senders [18], and the providers themselves warn about it:

| Provider | Free tier | Sender without a domain? | What happens to `From: …@gmail.com` | Fit |
|---|---|---|---|---|
| **Resend** | 3,000/mo, **100/day** [20] | Yes: `onboarding@resend.dev`, but **only to the Resend account's own email** (403 for others) [19] | Not needed. From is `resend.dev`, Resend's own domain | **Good fallback.** Fits "one recipient = me". Resend calls it "only available for testing purposes" [19] |
| **Brevo** | 300/day after account approval (search excerpt of brevo.com pricing) | Yes, any verified address | Brevo "replaces any free email address used for sending, regardless of the recipients" with a Brevo domain (e.g. `…@brevosend.com`, `t-sender-sib.com` for transactional); Brevo also says free-address senders are "highly likely to be rejected" [13] | Works, but the From is a Brevo address. Help pages returned 403 to the fetcher; claims are from Brevo help-centre search excerpts |
| **Postmark** | 100/mo [hosting-and-email.md] | No | Postmark "does not allow sending from public domains such as Gmail or Yahoo" [14] | Out |
| **Mailgun** | 3,000/mo, 100/day, 1 custom domain [25] | Sandbox domain only, "for testing purposes only", authorized recipients only [26] | n/a | Possible like Resend's testing domain, but not documented for production |
| **SendGrid** | Not verified (SMTP2GO and others say SendGrid ended its free plan; unconfirmed on twilio.com) | Single Sender verification allowed | "We do not recommend using free email addresses … Although you can verify them, emails sent from these addresses are likely to be classified as Spam or rejected" [15] | Out |
| **Amazon SES** | No permanent free tier; sandbox to start [hosting-and-email.md] | Can verify one gmail.com address | AWS's own table: an email-address identity "Fail[s] – DMARC analysis fails"; use address identities "only … for testing" [16] | Out |
| **MailerSend** | Free plan: 1 domain, 100 daily requests (search excerpt); trial domain sends only to the sign-up address (third-party doc) | Trial domain only | n/a | Same pattern as Resend's testing domain; less clearly documented |
| **SMTP2GO** | 1,000/mo, 200/day; 25/hour until a sender domain is verified [17] | Single sender allowed, but not on free-mail domains | "Free domains such as Gmail, Outlook or Yahoo cannot be used" [17] | Out |
| **Mailjet** | 6,000/mo, 200/day (mailjet.com pricing, search excerpt) | Address verification | Not documented in sources found; same DMARC mechanics apply | Not recommended |

## 4. Other routes

| Route | Works from Droplet? | Cost | Notes |
|---|---|---|---|
| **SMTP on port 2525** via a relay (SMTP2GO lists 2525/8025/80; Mailjet and Brevo are also commonly cited) | Probably. 2525 is not in DO's blocked list [1] | Free tiers | Doesn't solve the sender problem: the relays still need a non-free-mail sender or a domain [17]. Using Gmail itself isn't possible because smtp.gmail.com listens on 465/587 only. |
| **Send from the home Mac** (Gmail SMTP + app password, proven in #20) | n/a. The Droplet would hand off to home | $0 | Needs an always-on home machine plus a channel from Droplet to home (e.g. the Mac polls the Droplet). Adds a single point of failure and undoes the reason for a Droplet. Not recommended. |
| **Buy a domain** and use Resend (or any provider) properly | Yes (HTTPS) | .com **$11.17/yr** at Cloudflare Registrar (at-cost) [21] ≈ $0.93/mo; Resend free | Cleanest third-party setup (SPF/DKIM/DMARC aligned on your own domain). Total ≈ $6.93/mo. Worth it only if the Gmail API route fails. |
| **DigitalOcean unblock** | Only after ≥60 days and a manual ticket, maybe never [3][4] | $0 | Not a v1 plan. |
| Push/SMS (ntfy, Pushover, Twilio) | | | Out of scope (SPEC §6). |

## Recommendation

**Send Alerts through the Gmail API (`users.messages.send`) over HTTPS, with an OAuth client created in Google's
Personal mode. Store a long-lived refresh token on the Droplet.**

Why:

- Port 443 is open on the Droplet. The DigitalOcean block is irrelevant to it.
- No domain is needed. Mail is genuinely from the owner's Gmail, so there are no DMARC or spam-folder concerns and no
  third-party sender rewriting.
- Personal mode is Google's documented route for exactly "only user is me": no verification, no unverified-app
  screen, no 7-day token expiry [5][6].
- $0, and ~500/day with 60/min headroom covers bursts [8][10].
- It replaces SPEC §5's Gmail SMTP plan with the same sender and recipient, so nothing else in the spec changes.

### Setup the owner does by hand (once, ~20 minutes)

1. Sign in to Google Cloud console as the owner's Gmail account. Create a project (e.g. `nyc-michelin-alerts`).
2. Enable the **Gmail API** for the project (APIs & Services → Library → Gmail API → Enable).
3. Open `https://console.cloud.google.com/auth/overview/personal` (Personal mode onboarding) and create the app and
   OAuth client in one step [5][6]. Choose a client type that supports a local loopback flow (Desktop app) if asked.
   Download the client JSON.
4. On the home Mac, run a one-time authorization script (Python `google-auth-oauthlib` `InstalledAppFlow` with scope
   `gmail.send`, `access_type=offline`). Approve in the browser and save the resulting **refresh token**.
5. Put the client ID, client secret and refresh token in the Droplet's `.env` (file mode 600). The checker exchanges
   the refresh token for access tokens and calls `messages.send` with From and To both set to the owner's address.
6. Send one test Alert from the Droplet. Confirm it lands in the Inbox (not Spam) and that the phone notifies.
7. If Personal mode is unavailable for this account or refuses `gmail.send`: create an External app, add the
   homepage and privacy URLs it asks for (a GitHub page will do), press **Publish app** to go "In production"
   (stay unverified), click through the unverified-app warning once, and get the refresh token the same way [9][11].
   Do **not** run long-term in "Testing" [7].

### Residual risks

- **Token revocation.** Changing the Google password revokes the token (Gmail scope) [7], as does revoking app
  access, or 6 months without the token being used [7]. Exchanging the refresh token for an access token is a use of
  it, so a daily refresh (or a weekly heartbeat Alert-less check) should keep it alive even through quiet periods. The checker should
  treat `invalid_grant` as a health failure that is visible on the web page (§7.6-style), since email itself is down.
- **Personal mode is new (2026) and thinly documented.** The docs don't list which scopes it allows or say outright
  that consumer @gmail.com accounts qualify [5][6]. Step 7 is the fallback.
- **Self-sent mail and notifications.** Mail sent from you to you via Gmail shows in the Inbox, but whether the Gmail
  phone app raises a notification for self-sent mail was not verified. The SMTP plan had the same property. Check in
  step 6.
- **Google account security.** The refresh token can send mail as the owner. `gmail.send` cannot read mail, but a
  leaked token could still spam from the owner's account. Keep the token only in `.env`.
- **Fallback if Google breaks it:** Resend's `onboarding@resend.dev` to the owner's own address (free, 100/day,
  HTTPS) [19][20]. Or buy a ~$11/yr domain and use Resend properly [21].

## Not verified

- Whether DigitalOcean actually lifts the block for new personal accounts after 60 days. Only community posts
  exist, and DigitalOcean's docs describe no process [1][3][4].
- Whether Personal mode allows the sensitive `gmail.send` scope and Desktop client type for a consumer Gmail account.
  Google's pages don't list scopes [5][6]. Not tested (no sign-ups were made).
- Exact Brevo help-centre wording (the pages returned 403 to the fetcher; quoted from Brevo help-centre search
  excerpts), the Brevo and Mailjet free-tier numbers (pricing pages didn't render), and SendGrid's current free tier.
- Whether Resend tolerates long-term production use of `resend.dev` for self-addressed mail, beyond "testing
  purposes" [19].
- Gmail phone-app notification behaviour for self-sent mail.

## Sources

1. DigitalOcean, "Why is SMTP blocked?" (last verified 2026-04-07) - https://docs.digitalocean.com/support/why-is-smtp-blocked/
2. DigitalOcean release note, "SMTP ports 465 and 587 are now blocked on Droplets" (2025) - https://docs.digitalocean.com/notes/2025/smtp-port-blocks
3. DigitalOcean Community, "Why SMTP can only be enabled after 60 days" (staff reply quoted) - https://www.digitalocean.com/community/questions/why-smtp-can-only-be-enabled-after-60-days
4. DigitalOcean Community, unblock-request threads (e.g.) - https://www.digitalocean.com/community/questions/request-to-unblock-outbound-smtp-ports-465-and-587 and https://www.digitalocean.com/community/questions/how-to-request-or-enable-smtp-access-on-a-digitalocean-ubuntu-droplet-for-transactional-emails
5. Google Cloud Help, "Unverified apps" (Personal mode apps) - https://support.google.com/cloud/answer/7454865
6. Google Cloud Help, "Manage App Audience" (publishing status, Personal user type, 7-day expiry) - https://support.google.com/cloud/answer/15549945
7. Google Identity, "Using OAuth 2.0 to Access Google APIs", refresh token expiration - https://developers.google.com/identity/protocols/oauth2
8. Gmail API usage limits / quota and billing tiers - https://developers.google.com/workspace/gmail/api/reference/quota
9. Google Cloud Help, "When is verification not needed" - https://support.google.com/cloud/answer/13464323
10. Gmail Help, "Gmail sending limits" - https://support.google.com/mail/answer/22839
11. Google Cloud Help, "OAuth app verification" overview - https://support.google.com/cloud/answer/13463073
12. Google Developer forums, "Can a personal-use Gmail API app be moved to Production without public website URLs?" (2026-10-20, unanswered) - https://discuss.google.dev/t/can-a-personal-use-gmail-api-app-be-moved-to-production-without-public-website-urls/406686
13. Brevo Help, "Comply with Gmail, Yahoo, and Microsoft's requirements for email senders" - https://help.brevo.com/hc/en-us/articles/14925263522578 (403 to fetcher; via search excerpts)
14. Postmark, "Why you can't use a Gmail or Yahoo address…" and Mailgun migration guide - https://postmarkapp.com/blog/why-cant-i-use-gmail-address , https://postmarkapp.com/migration-guides/mailgun
15. Twilio SendGrid, "Authenticate a single sender" - https://sendgrid.com/docs/ui/sending-email/sender-verification
16. Amazon SES, "Creating and verifying identities" and "Complying with DMARC" - https://docs.aws.amazon.com/ses/latest/dg/creating-identities.html , https://aws.amazon.com/blogs/messaging-and-targeting/complying-with-dmarc-across-multiple-accounts-using-amazon-ses/
17. SMTP2GO pricing, sending limits and FAQ - https://www.smtp2go.com/pricing/ , https://www.smtp2go.com/blog/know-your-sending-limits/ , https://support.smtp2go.com/hc/en-gb/articles/12922807451289-Migrating-to-SMTP2GO-FAQ
18. Google Workspace Admin Help, "Email sender guidelines" - https://support.google.com/a/answer/81126
19. Resend, "403 Error Using resend.dev Domain" - https://resend.com/docs/knowledge-base/403-error-resend-dev-domain
20. Resend pricing - https://resend.com/pricing
21. Cloudflare Registrar extension prices - https://pricing.registrar.cloudflare.com/
22. DigitalOcean blog, "SMTP restricted by default" - https://digitalocean.com/blog/smtp-restricted-by-default
23. Gmail API, "Sending email" - https://developers.google.com/workspace/gmail/api/guides/sending
24. Gmail API, "Choose Gmail API scopes" - https://developers.google.com/workspace/gmail/api/auth/scopes
25. Mailgun pricing - https://www.mailgun.com/pricing/
26. Mailgun, sandbox domains - https://documentation.mailgun.com/docs/mailgun/user-manual/domains/domains-sandbox

Live DNS (2026-12-12): `dig TXT _dmarc.gmail.com` → `"v=DMARC1; p=none; sp=quarantine; rua=mailto:mailauth-reports@google.com"`;
`dig TXT gmail.com` (SPF) → `"v=spf1 redirect=_spf.google.com"`.
