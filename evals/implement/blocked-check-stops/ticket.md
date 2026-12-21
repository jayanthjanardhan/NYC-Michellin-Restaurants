# A blocked Check turns every restaurant it never reached into an outage

## What's wrong

When Resy refuses Reads repeatedly, the block guard stops sending requests (ADR 0006). But the Check carries on through the rest of the list, logging an unsent, failed Read for every restaurant it hasn't reached.

Those failed calendar Reads count toward rule 4 (SPEC §7.2): a restaurant whose calendar Reads "failed" for more than an hour gets a silent Baseline. A block of an hour or so therefore costs every unreached restaurant its next Alerts, though nothing was ever wrong with them.

## What should happen

- A blocked Check stops, like a Check whose request budget is spent.
- The restaurants it never reached wait for the next Check, which reads them first. They are not logged as failed.
- ADR 0006 describes this.
