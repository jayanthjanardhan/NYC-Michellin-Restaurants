# Review cases: where each comes from

Every Review case, with its defects (category and severity) and where it came from. The full description of each defect is in its `case.json`.

## From history (#62)

Each is a real change at its real base commit. The defects are those that the change's own review, or a later fix, found and fixed.

- **As submitted:** a PR or ticket exactly as first pushed. Its review fixes are the defects.
- **One fix undone:** the PR as merged, with one review fix taken back out, along with any test that would catch it. That gives one defect per case, so each review finding is measured on its own.
- **Clean:** a change that nothing later had to fix.

PR #43 (the request budget) is left out on purpose. Its cases would all be hard and share one diff, so a reviewer that learned that one diff would score well on a big part of the hard tier. Independent synthetic hard cases (#63) take its place.

| Case | Provenance | Kind | Difficulty | Defects | Source |
|---|---|---|---|---|---|
| `address-column-as-submitted` | history | board-ui | hard | standards medium, standards low, logic low, docs low | PR #47 as first pushed (2606cdf); its review: 4ea9066, 0c2607c, 58a4a50, a01ced0 |
| `block-guard-as-submitted` | history | checker-logic | hard | logic high, logic low, standards low | c1b0603; its review: c21f40f, 31e5cd9 |
| `live-schedule-as-submitted` | history | schedule | hard | logic high, logic medium, logic medium | #34 as first written (25b30c7); review of #38: ae9adfd, 1d59096 |
| `read-log-as-submitted` | history | board-ui | medium | spec low | #31 as first written (2e5b363); review of #38: e6e37ce |
| `since-last-visit-as-submitted` | history | board-ui | hard | logic medium | #32 as first written (34bf2cd); review of #38: c21f40f |
| `board-navigation-as-submitted` | history | board-ui | hard | logic low | #33 as first written (7affca1); review of #38: c21f40f |
| `history-upkeep-as-submitted` | history | checker-logic | hard | logic medium | #35 as first written (71c32f3); review of #38: 318c6bf |
| `address-maps-url-stored` | history | board-ui | medium | standards medium, standards low | PR #47 as merged, with 0c2607c undone; 0c2607c |
| `address-spec-not-updated` | history | board-ui | medium | docs low | PR #47 as merged, with 58a4a50 undone; 58a4a50 |
| `address-nowrap` | history | board-ui | medium | logic low | PR #47 as merged, with 4ea9066 and a01ced0 undone; 4ea9066; a01ced0 |
| `block-guard-one-restaurant` | history | checker-logic | hard | logic high | the block guard as finished (c1b0603, c21f40f, 31e5cd9), with the per-restaurant skip set to 6 |
| `address-final` | history | board-ui | medium | clean | PR #47 as merged (a01ced0) |
| `block-guard-final` | history | checker-logic | hard | clean | the block guard as finished: c1b0603, c21f40f, 31e5cd9 |
| `status-line-platforms-fix` | history | board-ui | easy | clean | e6e37ce, review of #38 |
| `joo-ok-offline-fix` | history | data-yaml | easy | clean | 272bac8, review of #42 |
| `address-cell-macro` | history | refactor | easy | clean | 0c2607c, review of #46 |
| `calendar-read-dataclass` | history | refactor | easy | clean | a7bc431, review of #43 |
| `past-slots-ended-fix` | history | checker-logic | medium | clean | 318c6bf, review of #38 |
| `resy-access-typing` | history | refactor | easy | clean | 67fd594, review of #43 |
