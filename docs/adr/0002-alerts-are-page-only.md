# Alerts are page-only: nothing is sent

An Alert is a card on the web page, not a message. The owner opens the page to see it, so an Alert that arrives while the page is closed is not seen until the next visit. The plan was to send Alerts by Gmail SMTP. Then DigitalOcean turned out to block outgoing SMTP from the Droplet ([#20](https://github.com/jayanthjanardhan/NYC-Michellin-Restaurants/issues/20)), and while working out another way to send ([#22](https://github.com/jayanthjanardhan/NYC-Michellin-Restaurants/issues/22)) the owner decided on 2026-12-12 that the page alone was enough. "Seen" lives only in the browser (a remembered last visit), never in the database. So the tracker has no notion of who has seen what, and "Mark all seen" moves that browser's last visit forward to the newest Alert it has shown.

## Considered Options

- **Email by Gmail SMTP.** This was the original plan, and it is blocked on DigitalOcean.
- **Email by the Gmail API over HTTPS.** This gets around the SMTP block. Research is kept on branch `research/droplet-email` in case a later version adds email.
- **Web push, browser pop-ups or phone notifications.** Ruled out of v1. The page is now served only on 127.0.0.1 (ADR 0005), so push would also need it reachable from outside.
