"""Start-up: `uv run python -m nyc_michelin [--restaurants restaurants.yaml] [--db tracker.sqlite3]`.

Loads the restaurant list (a malformed list stops start-up with its message),
then serves the page. The 5-minute Check scheduler and the real Resy reader
are wired in by #34 and #27.
"""

from __future__ import annotations

import argparse
import sys

from .restaurants import RestaurantListError, load_restaurants
from .web import create_app


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="nyc_michelin")
    parser.add_argument("--restaurants", default="restaurants.yaml")
    parser.add_argument("--db", default="tracker.sqlite3")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8000)
    args = parser.parse_args(argv)

    try:
        restaurants = load_restaurants(args.restaurants)
    except RestaurantListError as error:
        print(f"Start-up stopped: {error}", file=sys.stderr)
        sys.exit(1)

    create_app(args.db, restaurants).run(host=args.host, port=args.port)


if __name__ == "__main__":
    main()
