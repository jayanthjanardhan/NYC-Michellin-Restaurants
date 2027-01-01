# Running the tracker on the MacBook

The tracker runs on the owner's MacBook as a login service (a LaunchAgent): one Python process that serves the page and runs a Check every 5 minutes. Why it is not on a server: SPEC.md §5.

| What | Where |
|---|---|
| Page | http://127.0.0.1:8000 (this Mac only) |
| Service | `com.nyc-michelin.tracker`, defined in `~/Library/LaunchAgents/com.nyc-michelin.tracker.plist` |
| App (a copy of the code, not the repo) | `~/Library/Application Support/nyc-michelin/app` |
| Database | `~/Library/Application Support/nyc-michelin/tracker.sqlite3` |
| Log | `~/Library/Logs/nyc-michelin.log` |

The service starts at login and restarts the app if it stops. Checks run only while the Mac is awake; after more than an hour asleep, each restaurant's next Read is a silent Baseline.

## Everyday commands

```bash
tail -f ~/Library/Logs/nyc-michelin.log                       # watch Checks: "Check started" / "Check finished in N s"
launchctl print gui/$(id -u)/com.nyc-michelin.tracker | grep state
launchctl kickstart -k gui/$(id -u)/com.nyc-michelin.tracker  # restart
```

## Redeploy after a change

Merge the change to `main`, then from the repo:

```bash
A=~/Library/Application\ Support/nyc-michelin
git fetch origin
git archive origin/main | tar -x -C "$A/app"
(cd "$A/app" && uv sync --no-dev)
launchctl kickstart -k gui/$(id -u)/com.nyc-michelin.tracker
```

Editing `restaurants.yaml` also needs this: the list is loaded at start-up. A restart within an hour carries on normally.

## Install from scratch

```bash
A=~/Library/Application\ Support/nyc-michelin
mkdir -p "$A/app" ~/Library/Logs ~/Library/LaunchAgents
git archive origin/main | tar -x -C "$A/app"
(cd "$A/app" && uv sync --no-dev)
```

Then write `~/Library/LaunchAgents/com.nyc-michelin.tracker.plist` (replace `/Users/you` with your home folder):

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>com.nyc-michelin.tracker</string>
  <key>ProgramArguments</key>
  <array>
    <string>/Users/you/Library/Application Support/nyc-michelin/app/.venv/bin/python</string>
    <string>-m</string><string>nyc_michelin</string>
    <string>--restaurants</string><string>/Users/you/Library/Application Support/nyc-michelin/app/restaurants.yaml</string>
    <string>--db</string><string>/Users/you/Library/Application Support/nyc-michelin/tracker.sqlite3</string>
    <string>--host</string><string>127.0.0.1</string>
    <string>--port</string><string>8000</string>
  </array>
  <key>WorkingDirectory</key><string>/Users/you/Library/Application Support/nyc-michelin/app</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>30</integer>
  <key>StandardOutPath</key><string>/Users/you/Library/Logs/nyc-michelin.log</string>
  <key>StandardErrorPath</key><string>/Users/you/Library/Logs/nyc-michelin.log</string>
</dict>
</plist>
```

and start it:

```bash
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.nyc-michelin.tracker.plist
```

## Stop or remove it

```bash
launchctl bootout gui/$(id -u)/com.nyc-michelin.tracker      # stop now; it starts again at the next login
rm ~/Library/LaunchAgents/com.nyc-michelin.tracker.plist     # also run this to remove it for good
```

Run only one copy against the database: two would double the requests to Resy.

## If Resy blocks this Mac

The page's red banner shows after 3 failed Checks in a row (a Check that gets no times counts as failed, even if calendars still work), and the log says `Resy refused 6 requests in a row`. A Check stops making requests at that point, but the next one tries again 5 minutes later. Resy blocked a DigitalOcean server this way on 2026-12-15, and the home connection on 2026-12-15 and 2026-12-28 (times only; calendars kept working). If it happens, stop the service for a while before trying again.
