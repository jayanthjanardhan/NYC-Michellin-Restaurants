# Some restaurants need a longer Alert Window

## What I want

A few restaurants (Atomix, Masa, Chef's Table at Brooklyn Fare) release tables 30 days ahead, and a New Slot 20 days out there is worth an Alert. The Alert Window is 14 days for everyone. I want to set it per restaurant.

## What should happen

- `alert_days` in `restaurants.yaml` sets a restaurant's Alert Window, in days. Default 14; only Resy restaurants; checked when the list loads.
- A New Slot inside that restaurant's own window alerts, under every other rule as before.
- **Every rule tied to the Alert Window applies at the end of its own window.** In particular rule 7: the date that rolls into its window at midnight is read before midnight, so its slots don't alert as New Slots after midnight. So its whole window plus one day is read every Check.
- **The request budget still holds** (ADR 0007): a Check never sends more than 100 requests and never reads part of a restaurant's near dates. The longest window allowed must keep one restaurant's worst case within one Check.
- It's for a handful of restaurants. SPEC, the glossary, ADR 0007 and the list's field notes describe it.
