# Refactor: Board rows should hold their restaurant, not copies of its fields

## What's wrong

`BoardRow` and `OfflineRow` in the Page view copy fields from `Restaurant` one by one (`short_name`, `name`, `address`, `stars`; and for Offline rows, `platform`, `booking_url` and `phone`). `build_page` lists every copy twice, once per row type.

Each new restaurant field means editing four places. The address column (#46) was exactly that: one field added to the restaurant, then to both rows, then to both builders.

## What should happen

- `BoardRow` holds its `restaurant` and its `cells`. `OfflineRow` holds its `restaurant`. Neither copies any restaurant field.
- Rows still read as they do today: `row.name`, `row.short_name`, `row.stars`, `row.address`, and for Offline rows `platform`, `booking_url` and `phone`. Nothing that uses the Page view has to change: the template, the web app and the tests.
- No behaviour changes. The whole suite passes unchanged.
