"""Start-up: `uv run python -m nyc_michelin [--restaurants restaurants.yaml] [--db tracker.sqlite3]`.

Loads the restaurant list (a malformed list stops start-up with its message),
starts the 5-minute Check scheduler with the real Resy reader on a background
thread (the first Check runs at once), then serves the page.
"""

from __future__ import annotations

import argparse
import logging
import sys
import threading
from collections.abc import Callable

from flask import Flask

from .restaurants import RestaurantListError, load_restaurants
from .resy import HttpResyReader
from .resy_access import ResyAccess
from .schedule import start_scheduler
from .web import create_app, ny_now


def main(
    argv: list[str] | None = None,
    *,
    resy: ResyAccess | None = None,
    serve: Callable[[Flask, threading.Event], None] | None = None,
) -> None:
    """`resy` and `serve` are for tests: by default the real Resy reader behind
    `ResyAccess` (spaced, budgeted, block-guarded) and Flask's threaded server."""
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

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    stop = threading.Event()
    checker = start_scheduler(
        args.db, restaurants, resy or ResyAccess(HttpResyReader()), clock=ny_now, stop=stop
    )
    app = create_app(args.db, restaurants)
    try:
        if serve:
            serve(app, stop)
        else:
            app.run(host=args.host, port=args.port, threaded=True)
    finally:
        stop.set()
        checker.join(timeout=5)


if __name__ == "__main__":
    main()
