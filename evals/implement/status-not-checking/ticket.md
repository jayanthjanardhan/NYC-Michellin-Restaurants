# The page looks fine when the tracker has stopped

## What's wrong

The red banner shows when Resy keeps failing (SPEC §7.6). But when the tracker isn't running at all (the Mac asleep, the app quit, the scheduler thread dead), no Check runs, nothing fails, and the page looks normal. Only "Resy checked 3 h ago" on the status line hints at it, and that's easy to miss.

Checks start every 5 minutes, so a gap of more than 15 minutes with no Read at all means the tracker has stopped.

## What should happen

- When the last Read, good or failed, was more than 15 minutes ago, the status line ends with ` · no Check for <duration>: is the tracker running?`.
  - The duration is written the way the line already writes times: "16 min", "2 h 10 min", "2 h".
  - Full example: `Resy checked 2 h 10 min ago · Tock not checked · no Check for 2 h 10 min: is the tracker running?`
- At exactly 15 minutes there's no warning, and none before the first Check.
- Checks whose Reads all fail are still Checks: the red banner covers those, not this line.
- The Page view says whether the tracker has stopped as `status.not_checking`. The page then shows the status line as `<p class="status not-checking">`, styled so it stands out.
- SPEC §7.4 describes it.
