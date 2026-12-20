# A Check keeps calling Resy after Resy has started refusing every request

## What's wrong

On 2026-12-15, Resy's bot protection blocked the tracker after a short burst. Every later request came back as an empty HTTP 500.

The Check kept going regardless, sending the rest of its requests, dozens of them, into the block and digging it deeper. Each failed Read changes nothing on the Board, but the requests themselves are the problem.

## What should happen

- Once Resy has refused 6 Reads in a row, the Check sends no more requests. Its remaining Reads are logged as failed without being sent, which changes nothing.
- One restaurant that fails on its own must not stop the Check.
- The next Check starts counting afresh and tries Resy again.

## Interface

The tests import `nyc_michelin.checker.BLOCK_AFTER_FAILED_READS`, the number of failed Reads in a row after which a Check stops (6).
