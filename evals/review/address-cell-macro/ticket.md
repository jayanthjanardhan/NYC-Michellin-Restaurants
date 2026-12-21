# Refactor: build the Board's Maps link in one place

## What's wrong

Review of #46 found the Google Maps link is a derived value stored twice and rendered twice:

- `maps_url` is computed from a restaurant's name and address, yet stored as a field on both `BoardRow` and `OfflineRow`, and computed in both builders in `build_page`.
- `board.html` writes the address `<td>` out twice, once for checked restaurants and once for Offline Restaurants.

## What should happen

- The rows carry just the address. No row stores the Maps link.
- The template renders the address cell in one place, for both kinds of row, building the link with `maps_link`.
- The Board looks and links exactly as before.
