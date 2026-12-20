# Refactor: find the selected cell in the Page view, not in the web layer

## What's wrong

`web.py` is meant to be thin wiring around the Page view, which builds everything the page displays (and which the Seam 1 tests assert on). But `_selected_cell` in `web.py` reads `?cell=<short name>/<YYYY-MM-DD>` from the request itself, parses it, and searches the page's rows. So which cell's times are shown can't be tested at the Page view, and the template gets a separate `selected` variable alongside `page`.

## What should happen

- `build_page` takes the requested cell, `selected_cell`, as the `"<short name>/<YYYY-MM-DD>"` text from the URL (or `None`).
- The `PageView` it returns says which cell that is: `selected`, a `(row, cell)` pair taken from its own rows, or `None`. It is `None` when nothing was requested, the text doesn't parse, or the cell isn't on this page.
- The web layer passes the query parameter through and does no lookup of its own. `_selected_cell` goes away.
- The template reads the selection from the Page view.
- The page looks and behaves exactly as before.
