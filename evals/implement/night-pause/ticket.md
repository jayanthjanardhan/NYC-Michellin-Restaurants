# Don't check Resy in the middle of the night

## What I want

Resy releases no tables between 2 and 6 am, but the tracker still sends a Check every 5 minutes all night: about 4,800 requests a night for nothing. The more we send, the likelier another block (#40).

## What should happen

- **Night pause:** from 2 am up to 6 am New York time (6:00 itself is not paused), a Check reads nothing. It sends no requests and logs no Reads.
- **The pause is not an outage.** A slot that opens during the night must alert at the first Check after 6 am, like any New Slot, and not vanish into a silent Baseline because nothing was read for four hours.
- **Real outages are still caught.** The tracker stopping for more than an hour, or a restaurant's Reads failing for more than an hour, still makes its next good Read a silent Baseline (SPEC §7.2 rule 4). Only the hours outside the pause count toward that hour: from 1:30 to 6:25 is 55 minutes, but from 0:30 to 6:31 is over two hours.
- SPEC §7.3 and rule 4 describe the pause.
