"""Web app: thin wiring that serves the page rendered from the Page view."""

from __future__ import annotations

from datetime import datetime
from pathlib import Path
from typing import Callable

from flask import Flask, render_template

from . import store
from .page import build_page
from .restaurants import Restaurant
from .windows import NEW_YORK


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
        with store.connect(db_path) as db:
            page = build_page(db, restaurants, clock())
        return render_template("board.html", page=page, ny=NEW_YORK)

    return app
