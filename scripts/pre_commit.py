"""The checks every commit must pass: the linter, then the tests within a time limit.

Run by .githooks/pre-commit. It checks the working tree, not only what is staged.

When the tests break the time limit, it names the test that was running when
they were stopped and the slowest tests that had finished, so you know which
test to make faster.
"""

from __future__ import annotations

import subprocess
import sys
import threading
import time

# The whole test suite must finish within this many seconds, so the hook stays
# fast enough to run on every commit. A slower suite is stopped and the commit fails.
TEST_TIME_LIMIT = 5.0
# A passing suite slower than this share of the limit gets a warning: it is close to failing.
WARN_AT = 0.8
# Tests slower than this are listed when the suite is slow or was stopped.
SLOW_TEST = 0.5


def lint() -> bool:
    result = subprocess.run([sys.executable, "-m", "ruff", "check", "."], check=False)
    if result.returncode != 0:
        print("pre-commit: FAILED lint (ruff). Fix the problems above.", file=sys.stderr)
        return False
    print("pre-commit: lint (ruff) passed")
    return True


def tests() -> bool:
    # -v prints each test's id when it starts and its result when it ends, so the
    # time between result lines is each test's duration, and an id with no result
    # is the test that was running when the suite was stopped.
    command = [sys.executable, "-u", "-m", "pytest", "-v", "-p", "no:cacheprovider"]  # -u: lines arrive as printed
    started = time.monotonic()
    process = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    lines: list[tuple[float, str]] = []  # (seconds since start, line)

    def collect() -> None:
        assert process.stdout is not None
        for line in process.stdout:
            lines.append((time.monotonic() - started, line.rstrip("\n")))

    reader = threading.Thread(target=collect, daemon=True)
    reader.start()
    try:
        process.wait(timeout=TEST_TIME_LIMIT)
        stopped = False
    except subprocess.TimeoutExpired:
        process.kill()
        process.wait()
        stopped = True
    reader.join(timeout=1)
    elapsed = time.monotonic() - started

    durations = _test_durations(lines)
    slow = sorted(((d, t) for t, d in durations.items() if d >= SLOW_TEST), reverse=True)

    if stopped:
        running = _running_test(lines)
        print(
            f"pre-commit: FAILED tests: the suite ran longer than {TEST_TIME_LIMIT:g} s and was stopped.",
            file=sys.stderr,
        )
        print(f"  Running when stopped: {running or 'unknown (before the first test)'}", file=sys.stderr)
        for duration, test in slow:
            print(f"  Slow test that finished: {test} ({duration:.1f} s)", file=sys.stderr)
        print(f"  {len(durations)} tests finished before the stop. Make the slow tests faster.", file=sys.stderr)
        return False

    if process.returncode != 0:
        print("\n".join(line for _, line in lines), file=sys.stderr)
        print("pre-commit: FAILED tests (pytest). See the failures above.", file=sys.stderr)
        return False

    print(f"pre-commit: tests (pytest) passed: {len(durations)} tests in {elapsed:.1f} s")
    if elapsed >= WARN_AT * TEST_TIME_LIMIT:
        print(
            f"pre-commit: WARNING: the tests took {elapsed:.1f} s, close to the {TEST_TIME_LIMIT:g} s limit.",
            file=sys.stderr,
        )
        for duration, test in slow:
            print(f"  Slow test: {test} ({duration:.1f} s)", file=sys.stderr)
    return True


RESULTS = (" PASSED", " FAILED", " ERROR", " SKIPPED", " XFAIL", " XPASS")


def _test_durations(lines: list[tuple[float, str]]) -> dict[str, float]:
    """Each finished test's duration: the time since the previous test finished."""
    durations: dict[str, float] = {}
    previous = None
    for at, line in lines:
        if line.startswith("collected "):
            previous = at  # the first test starts when collection ends
        elif (test := _finished_test(line)) is not None:
            durations[test] = at - previous if previous is not None else 0.0
            previous = at
    return durations


def _finished_test(line: str) -> str | None:
    """The test id on a result line, or None. Ids can hold spaces (parametrized tests)."""
    if "::" not in line:
        return None
    ends = [line.rfind(result) for result in RESULTS]
    end = max(ends)
    return line[:end].strip() if end > 0 else None


def _running_test(lines: list[tuple[float, str]]) -> str | None:
    """The test whose id was printed with no result yet: the one cut off by the stop."""
    if lines:
        last = lines[-1][1]
        if "::" in last and _finished_test(last) is None:
            return last.strip()
    return None


def main() -> int:
    sys.stdout.reconfigure(line_buffering=True)  # keep messages in order with stderr
    return 0 if lint() and tests() else 1


if __name__ == "__main__":
    sys.exit(main())
