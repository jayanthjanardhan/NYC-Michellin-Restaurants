# Try a Read again when Resy has a hiccup

## What I want

The Read log shows Resy answering 502 and 503 now and then, gone a second later. Each one is a failed Read, so the slots on it wait for the next Check. I want a Read that gets one of those to try once more.

## What should happen

- A Read that gets HTTP 500, 502, 503 or 504 from Resy is tried once more, about 2 seconds later. A second failure fails the Read as now.
- **Never retry a refusal.** 403 and 429 are Resy refusing us; retrying those digs a block deeper (#40, ADR 0006). They fail at once, as now.
- **The retry is a request like any other** (ADR 0007): it is spaced from the one before, it counts against the Check's budget of 100, and a failure counts toward the block guard. Resy access is the one place those rules live.
- Tests never really wait.
