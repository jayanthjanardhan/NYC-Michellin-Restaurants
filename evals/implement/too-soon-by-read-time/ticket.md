# A slot that starts within the hour can still alert when the Check runs long

## What's wrong

A Check can now run for many minutes, since its Resy requests are spaced out and a restaurant with many available dates takes a while to read.

The 60-minute "too soon" rule (SPEC §7.2) is applied as if every slot were found at the moment the Check started. A slot found 40 minutes into a Check, starting 46 minutes after it was read, passes as "80 minutes away" and alerts. By the time the owner sees the Alert, the slot is nearly due.

The Alert's own time has the same problem: it shows when the Check ended, not when its New Slots were found.

## What should happen

- A New Slot is judged too soon against the moment the Read that found it happened.
- An Appearance's first and last seen times are the times of the Reads that showed the slot.
- An Alert is timed by the Read of its last New Slot.
