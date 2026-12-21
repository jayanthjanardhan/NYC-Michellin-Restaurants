# Resy access can be given a bigger budget than the one decided

## What's wrong

`ResyAccess` takes a `budget` of requests per Check, defaulting to `REQUESTS_PER_CHECK` (100, decided on #40). Nothing stops a caller passing 1,000, or 0, which undoes the decision that keeps the home IP from being blocked again.

It also takes a `gap` override that lets callers turn off the spacing between requests. Tests use it, but production code could too.

## What should happen

- `ResyAccess` refuses a budget above `REQUESTS_PER_CHECK`, or below 1, with a `ValueError`.
- The spacing between requests can't be overridden. Tests that must not really wait pass a fake `sleep` instead.
