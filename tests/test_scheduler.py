"""The scheduler wiring (#34): Checks every 5 minutes, never overlapping; Resy
requests spaced 1-2 s apart; the page still served while a Check runs.

Time is faked: nothing here really sleeps.
"""

import itertools
import threading
from datetime import date, timedelta

from seam1 import FakeResy, ny, restaurant

from nyc_michelin import store
from nyc_michelin.__main__ import main
from nyc_michelin.checker import run_check
from nyc_michelin.restaurants import load_restaurants
from nyc_michelin.resy_access import ResyAccess
from nyc_michelin.schedule import run_checks
from nyc_michelin.web import create_app, ny_now
from nyc_michelin.windows import ny_today


class FakeClock:
    def __init__(self):
        self.now = 0.0

    def __call__(self):
        return self.now

    def sleep(self, seconds):
        assert seconds >= 0
        self.now += seconds


def test_requests_to_resy_are_spaced_1_to_2_seconds_apart(tracker):
    clock = FakeClock()
    t = tracker([restaurant("le-bernardin"), restaurant("crown-shy")], now=ny(2026, 12, 14, 10, 0))
    for short_name in ("le-bernardin", "crown-shy"):
        t.resy.open(short_name, date(2026, 12, 20), "19:00")
        t.resy.open(short_name, date(2026, 12, 21), "19:00", party_size=3)
    sent_at = []

    class Timed:
        def read_calendar(self, *args):
            sent_at.append(clock())
            return t.resy.read_calendar(*args)

        def read_times(self, *args):
            sent_at.append(clock())
            return t.resy.read_times(*args)

    with store.connect(t.db_path) as db:
        run_check(db, t.restaurants, ResyAccess(Timed(), clock=clock, sleep=clock.sleep), lambda: t.now)

    gaps = [b - a for a, b in itertools.pairwise(sent_at)]
    assert len(sent_at) == 8
    assert all(1.0 <= gap <= 2.0 for gap in gaps), gaps


def test_spacing_counts_time_already_passed_since_the_last_request():
    clock = FakeClock()
    resy = ResyAccess(FakeResy([]), clock=clock, sleep=clock.sleep)
    resy.start_check().read_calendar(1, 2, date(2026, 12, 14), date(2027, 3, 13))
    clock.now += 60  # e.g. the wait between Checks
    resy.start_check().read_calendar(1, 2, date(2026, 12, 14), date(2027, 3, 13))
    assert clock.now == 60


def test_checks_run_every_5_minutes_and_never_overlap():
    clock = FakeClock()
    durations = iter([120, 420, 60, 30])  # the second Check overruns its 5 minutes
    started, running = [], []

    def check():
        assert not running, "a Check started while another was running"
        running.append(True)
        started.append(clock())
        clock.now += next(durations)
        running.pop()

    run_checks(check, clock=clock, wait=clock.sleep, keep_going=lambda: len(started) < 4)

    assert started == [0, 300, 720, 1020]


def test_a_failing_check_does_not_stop_the_schedule():
    clock = FakeClock()
    started = []

    def check():
        started.append(clock())
        if len(started) == 1:
            raise RuntimeError("database is locked")

    run_checks(check, clock=clock, wait=clock.sleep, keep_going=lambda: len(started) < 2)

    assert started == [0, 300]


def test_the_page_is_served_while_a_check_is_running(tracker):
    t = tracker([restaurant("le-bernardin", stars=3, name="Le Bernardin")], now=ny(2026, 12, 14, 10, 0))
    t.resy.open("le-bernardin", date(2026, 12, 20), "19:00")
    t.check()
    t.advance(minutes=5)

    in_check, release = threading.Event(), threading.Event()

    class SlowResy:
        def read_calendar(self, *args):
            return t.resy.read_calendar(*args)

        def read_times(self, *args):
            in_check.set()
            release.wait(10)
            return t.resy.read_times(*args)

    def slow_check():
        with store.connect(t.db_path) as db:
            run_check(db, t.restaurants, ResyAccess(SlowResy(), sleep=lambda _: None), lambda: t.now)

    # The first Read wrote to the Read log, so the Check holds an open write transaction.
    checking = threading.Thread(target=slow_check)
    checking.start()
    try:
        assert in_check.wait(5)
        response = create_app(t.db_path, t.restaurants, clock=lambda: t.now).test_client().get("/")
        assert response.status_code == 200
        assert "Le Bernardin" in response.get_data(as_text=True)
    finally:
        release.set()
        checking.join(10)


def test_start_up_runs_checks_in_the_background_and_the_page_shows_their_data(tmp_path):
    path = tmp_path / "restaurants.yaml"
    path.write_text(
        "restaurants:\n"
        "  - {short_name: le-bernardin, name: Le Bernardin, address: '155 W. 51st St.', cuisine: Seafood, stars: 3, platform: resy, resy_venue_id: 1387}\n"
    )
    [le_bernardin] = load_restaurants(path)
    resy = FakeResy([le_bernardin])
    day = ny_today(ny_now())
    resy.open("le-bernardin", day, "23:59")
    resy.open("le-bernardin", day, "23:45", party_size=3)
    served = {}

    def serve(app, stop):
        for _ in range(500):  # the first Check runs at start-up, on another thread
            html = app.test_client().get("/").get_data(as_text=True)
            if f'data-day="{day.isoformat()}" data-count="2"' in html:
                served["html"] = html
                break
            threading.Event().wait(0.01)
        stop.set()

    main(["--restaurants", str(path), "--db", str(tmp_path / "t.sqlite3")], resy=ResyAccess(resy, sleep=lambda _: None), serve=serve)

    assert "html" in served
    assert ("calendar", 1387, 2, day, day + timedelta(days=89)) in resy.requests
