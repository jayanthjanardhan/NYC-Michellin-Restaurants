"""Web app: thin wiring that serves the page rendered from the Page view."""

from __future__ import annotations

from datetime import datetime
from pathlib import Path
from typing import Callable

from flask import Flask, render_template, request

from . import store
from .page import build_page
from .restaurants import Restaurant
from .windows import NEW_YORK


def ny_now() -> datetime:
    return datetime.now(NEW_YORK)


# The browser's last visit (set by "Mark all seen"), as an ISO 8601 moment with an offset.
LAST_VISIT_COOKIE = "last_visit"


def parse_last_visit(value: str | None) -> datetime | None:
    """The browser's last visit, or None (everything unseen) if missing or unreadable."""
    try:
        moment = datetime.fromisoformat(value or "")
    except ValueError:
        return None
    return moment if moment.tzinfo else None


def create_app(
    db_path: str | Path,
    restaurants: list[Restaurant],
    clock: Callable[[], datetime] = ny_now,
) -> Flask:
    app = Flask(__name__)

    @app.get("/")
    def board():
        with store.connect(db_path) as db:
            last_visit = parse_last_visit(request.cookies.get(LAST_VISIT_COOKIE))
            page = build_page(db, restaurants, clock(), last_visit=last_visit)
        return render_template("board.html", page=page, ny=NEW_YORK, last_visit_cookie=LAST_VISIT_COOKIE)

    return app
