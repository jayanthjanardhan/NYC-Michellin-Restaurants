"""Web app: thin wiring that serves the page rendered from the Page view."""

from __future__ import annotations

from datetime import date, datetime
from pathlib import Path
from typing import Callable

from flask import Flask, render_template, request

from . import store
from .page import build_page
from .restaurants import Restaurant
from .windows import NEW_YORK, PARTY_SIZES


def ny_now() -> datetime:
    return datetime.now(NEW_YORK)


def create_app(
    db_path: str | Path,
    restaurants: list[Restaurant],
    clock: Callable[[], datetime] = ny_now,
) -> Flask:
    app = Flask(__name__)

    @app.get("/")
    def board():
        page_offset = request.args.get("page", 0, type=int)
        party_size = request.args.get("party", type=int)
        if party_size not in PARTY_SIZES:
            party_size = None
        with store.connect(db_path) as db:
            page = build_page(db, restaurants, clock(), page_offset=page_offset, party_size=party_size)
        return render_template("board.html", page=page, ny=NEW_YORK, selected=_selected_cell(page))

    return app


def _selected_cell(page):
    """The (row, cell) named by `?cell=<short name>/<YYYY-MM-DD>`, if it is on this page."""
    short_name, _, day = request.args.get("cell", "").partition("/")
    try:
        day = date.fromisoformat(day)
    except ValueError:
        return None
    for row in page.rows:
        if row.short_name == short_name:
            for cell in row.cells:
                if cell.day == day:
                    return row, cell
    return None
