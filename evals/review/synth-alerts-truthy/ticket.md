# Let me turn off Alerts for a restaurant

## What I want

Some restaurants open tables every day: Cote always has a 5:30 pm, for example. Their Alerts are noise, and they bury the ones I care about.

I want to turn Alerts off for a restaurant in `restaurants.yaml`, and still see its availability on the Board.

## Details

- A new optional field on a restaurant, `alerts`. With `alerts: false`, the restaurant's New Slots never alert; it is still checked and shown on the Board as before. The default is `true`.
- `alerts` must be `true` or `false`. Anything else stops start-up with a message naming the entry and the field, like the loader's other messages.
- The decision is stored with its reason, as every alert decision is: `alerts-off`.
  - A Baseline is still a Baseline: reason `baseline`.
  - The other rules apply only to restaurants with Alerts on.
- **Interface:**
  - `Restaurant` gets an `alerts: bool` field, `True` by default.
  - `decide_alert(...)` takes `alerts_on: bool = True`.
- The field notes in `restaurants.yaml` and the SPEC describe it.
