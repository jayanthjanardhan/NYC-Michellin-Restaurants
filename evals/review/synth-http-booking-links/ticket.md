# A booking link without https:// gives a broken Book button

## What's wrong

An Offline Restaurant's `booking_url` in `restaurants.yaml` is shown on the Board as its **Book** link. The loader only checks that the field is there.

When an edit leaves off the scheme (`www.exploretock.com/perse`), the browser treats the link as a path on the tracker itself, and Book goes to a 404 page. Other malformed links load just as quietly: `http://`, a missing host, a link with a space pasted in, or a `javascript:` URL.

## What should happen

- Start-up stops when a restaurant's `booking_url` isn't a full `https://` link with a host. The message names the file, the entry (as `restaurant #N (short_name)`) and the field, like the loader's other messages.
- Full https links, query strings included, load as before. The shipped list still loads.
- The field notes at the top of `restaurants.yaml` say what a booking link must be.
