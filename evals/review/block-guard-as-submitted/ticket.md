# Stop a Check calling Resy once Resy keeps refusing

On 2026-12-15 Resy's bot protection blocked the Droplet after a short burst. Every later request came back as an empty HTTP 500. The Check kept going regardless, sending the rest of its requests into the block and digging it deeper.

After a run of failed Reads, a Check should make no more requests to Resy. Its remaining Reads are logged as failed without being sent, which changes nothing, and the next Check tries again. One restaurant that fails on its own must not stop the Check.
