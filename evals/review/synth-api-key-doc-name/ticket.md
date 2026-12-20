# Changing Resy's API key shouldn't need a code release

## What's wrong

The reader sends the public API key that resy.com's own JavaScript uses, hard-coded in `resy.py`. Resy can rotate it at any time. Then every Read fails, the red banner shows, and the only fix is a code change and a redeploy, even if I find the new key in a minute.

## What should happen

- If the `RESY_API_KEY` environment variable is set, the reader sends that key instead of the built-in one. Surrounding whitespace is ignored, and a blank value counts as unset.
- Without it, nothing changes.
- Every other request header stays exactly as it is.
- `docs/running-on-the-mac.md` says what to do when the key rotates.
