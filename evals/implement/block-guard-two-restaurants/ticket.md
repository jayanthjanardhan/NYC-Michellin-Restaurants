# One restaurant with broken dates stops the whole Check

## What's wrong

A Check stops sending requests once Resy has refused 6 Reads in a row (the block guard).

A single restaurant can trip it on its own: its calendar Reads succeed, but its times Reads all fail. That is six or more failures in a row from one restaurant. The Check then stops, and every restaurant after it goes unread, in every Check, for as long as that restaurant is broken.

## What should happen

- A run of failures at one restaurant is that restaurant's problem, not a block. It must not stop the restaurants after it being read.
- A real block, failures across more than one restaurant, still stops the Check after 6 failed Reads in a row.
