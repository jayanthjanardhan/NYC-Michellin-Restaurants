# A Check keeps calling Resy after Resy says "Too Many Requests"

## What's wrong

The block guard (ADR 0006) stops a Check after 6 failed Reads in a row. It counts every failure the same way: a timeout, a 500, a malformed answer.

But a **403** (the bot-protection block page) or a **429** (Too Many Requests) is Resy telling us outright that it is refusing this client. Each of the next 5 requests digs the block deeper, which is exactly what got the home IP blocked in #40.

## What should happen

- The Resy reader raises a distinct error, `Refused`, for HTTP 403 and 429. It is a kind of `ReadFailed`, so everything that handles failed Reads still works: the Read is logged as failed and changes nothing.
- After a `Refused`, the Check sends no more requests to Resy. Its session counts as blocked, and the restaurants it hasn't reached wait for the next Check, as for any block.
- The next Check calls Resy again.
- Every other failure (5xx, 400, timeouts, malformed answers) still counts toward the 6-in-a-row guard, as now.
- Log a warning when a Check stops on a refusal. ADR 0006 records the rule.

## Interface

`nyc_michelin.resy.Refused`, a subclass of `ReadFailed`.
