# Coding standards

## Fail with a thrown response, not a return value

A loader or an action that cannot continue throws. It does not return an error shape for the component to unpack.

```ts
if (!course) throw data("Course not found", { status: 404 });
```

The route then has one success path. A returned error shape gives every component a second path to forget about.

## Parse untrusted input with a schema

Form data, search parameters and request bodies get a zod schema before the values reach any query. Do not read `formData.get("x") as string`. The cast is a lie the type checker believes.

## Do not write `any`, and do not write `!`

Both switch the type checker off at the exact point you are least sure. If a value can be missing, narrow it with a check. If you cannot name the type, the shape is wrong — fix the shape.

---

# In this repo (Python)

The rules above are written for TypeScript. This codebase is Python (Flask, `requests`, SQLite), so here is how each one applies, with examples from the code.

## Fail by raising, not by returning an error value

A function that cannot do its job raises. It does not return an empty result, a `None` or an `(ok, error)` pair that the caller has to check.

```python
# resy.py: every way a Read can fail becomes one exception
if response.status_code != 200:
    raise ReadFailed(f"HTTP {response.status_code}: {response.text[:200]}")
```

The caller then has one success path, and a failure can't be mistaken for an answer. This matters most for Reads: an empty answer means Resy really shows nothing, so a failure returned as `set()` would end every Open Slot and cause false Alerts (ADR 0003).

`None` is fine when it is a real value, not an error. `parse_last_visit` returns `None` because "no last visit" has a meaning: everything is unseen.

## Parse untrusted input at the edge, into typed values

Query parameters, cookies, `restaurants.yaml` and Resy's JSON are parsed and checked where they enter, before they reach any query or rule. Code past that point gets typed values and never re-checks them.

```python
# web.py: an unknown party size becomes "both", never reaches build_page as a stray int
party_size = request.args.get("party", type=int)
if party_size not in PARTY_SIZES:
    party_size = None
```

- Parse into a typed value (`date`, `datetime`, `int`, a dataclass), not a string you pass along.
- An unexpected shape from Resy is `ReadFailed` (catch `SHAPE_ERRORS` at the parse), never a `KeyError` further in.
- A malformed `restaurants.yaml` stops start-up with a `RestaurantListError` that says what is wrong and where.

## Do not write `Any`, `cast()` or `# type: ignore`

They switch the type checker off where you are least sure. If a value can be `None`, narrow it with a check before you use it:

```python
# page.py: an Offline Restaurant has no Resy venue id, so check before building a Resy link
book_url=(
    booking_link(restaurant.resy_venue_id, day, row["party_size"])
    if restaurant and restaurant.is_checked
    else None
),
```

If you cannot name the type, the shape is wrong: fix the shape (a dataclass, a `Protocol`), don't hide it.

None of the three appear in `src/` today. No type checker runs yet, so this rule is kept by review until one does.
