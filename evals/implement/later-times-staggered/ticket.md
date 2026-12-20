# Every restaurant's later dates are read in the same Check

## What's wrong

Times for available dates beyond the Alert Window are read about once an hour (#34). In practice, every restaurant's later dates come due in the same Check: one Check an hour is far longer than the rest and sends most of the hour's Resy requests at once, while the other Checks are light.

A restaurant's Baseline also forces a read of all its later dates. After an outage, that piles every restaurant's later dates into one Check too.

## What should happen

- Each restaurant still has its later dates read once in each hour of Checks.
- Restaurants fall due in different Checks across the hour, not all in one.
- Which Check reads a restaurant's later dates is stable from hour to hour.
