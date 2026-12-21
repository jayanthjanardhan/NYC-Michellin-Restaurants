# Review cases: where each comes from

Every Review case, with its defects (category and severity) and where it came from. The full description of each defect is in its `case.json`.

## From history (#62)

Each is a real change at its real base commit. The defects are those that the change's own review, or a later fix, found and fixed.

- **As submitted:** a PR or ticket exactly as first pushed. Its review fixes are the defects.
- **One fix undone:** the PR as merged, with one review fix taken back out, along with any test that would catch it. That gives one defect per case, so each review finding is measured on its own.
- **Clean:** a change that nothing later had to fix.

`pr43-final` and the other `pr43-*` cases all keep one known defect of the merged PR: a single failed Read can still re-baseline a restaurant that waited for the budget (#44 part 1).

| Case | Provenance | Kind | Difficulty | Defects | Source |
|---|---|---|---|---|---|
| `pr43-as-submitted` | history | request-budget | hard | logic high, logic medium, logic high, spec medium, standards low, standards low, standards low | PR #43 as first pushed (a9d2bfa); its review: d23feb1, 1af947f, 67fd594, a7bc431 |
| `address-column-as-submitted` | history | board-ui | hard | standards medium, standards low, logic low, docs low | PR #47 as first pushed (2606cdf); its review: 4ea9066, 0c2607c, 58a4a50, a01ced0 |
| `block-guard-as-submitted` | history | checker-logic | hard | logic high, logic low, standards low | c1b0603; its review: c21f40f, 31e5cd9 |
| `live-schedule-as-submitted` | history | schedule | hard | logic high, logic medium, logic medium | #34 as first written (25b30c7); review of #38: ae9adfd, 1d59096 |
| `read-log-as-submitted` | history | board-ui | medium | spec low | #31 as first written (2e5b363); review of #38: e6e37ce |
| `since-last-visit-as-submitted` | history | board-ui | hard | logic medium | #32 as first written (34bf2cd); review of #38: c21f40f |
| `board-navigation-as-submitted` | history | board-ui | hard | logic low | #33 as first written (7affca1); review of #38: c21f40f |
| `history-upkeep-as-submitted` | history | checker-logic | hard | logic medium | #35 as first written (71c32f3); review of #38: 318c6bf |
| `pr43-final` | history | request-budget | hard | logic low | PR #43 as merged (4dae3c8); #44 part 1 |
| `pr43-wait-is-outage` | history | request-budget | hard | logic high | PR #43 as merged, with d23feb1's outage fix undone; d23feb1 |
| `pr43-budget-ceiling` | history | request-budget | hard | spec medium, logic low | PR #43 as merged, with the budget check of d23feb1 undone; d23feb1 |
| `pr43-broken-first` | history | request-budget | hard | logic high, logic low | PR #43 as merged, with 1af947f's read order undone; 1af947f |
| `pr43-blocked-continues` | history | request-budget | hard | logic medium, logic low | PR #43 as merged, with 1af947f's blocked-Check stop undone; 1af947f |
| `pr43-blocked-later-dates` | history | request-budget | hard | logic low, logic low | PR #43 as merged, with half of 1af947f's blocked-Check stop undone; 1af947f |
| `pr43-success-flag` | history | request-budget | hard | standards low, logic low | PR #43 as merged, with a7bc431's success-flag removal undone; a7bc431 |
| `pr43-spec-rule4` | history | request-budget | hard | docs medium, docs low, logic low | PR #43 as merged, with d23feb1's SPEC and GLOSSARY wording undone; d23feb1 |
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

## Planted and synthetic (#63)

- **`plant-*`** (history+planted): a real change at its real base, with one defect planted.
- **`synth-*`** (synthetic): a #61 synthetic Implement case's reference solution, applied at that set's base (3857355), with one or two defects planted. The **`synth-*-clean`** cases are those solutions unchanged, so false alarms are measured on more than history.

In both, any test that would catch the planted defect is taken out of the patch.

| Case | Provenance | Kind | Difficulty | Defects | Source |
|---|---|---|---|---|---|
| `plant-adr-skip-after-2` | history+planted | checker-logic | medium | docs low | 31e5cd9, with the ADR's skip count changed to 2 |
| `plant-calendar-any` | history+planted | refactor | easy | standards low | a7bc431, with _Calendar's fields typed set[Any] |
| `plant-maps-link-name-only` | history+planted | board-ui | easy | logic medium | 0c2607c, with the macro's Maps link built from the name twice |
| `plant-mark-seen-oldest` | history+planted | board-ui | medium | logic medium | the page.py half of c21f40f, with max changed to min |
| `plant-past-slots-by-date` | history+planted | checker-logic | medium | logic low | 318c6bf, with past slots ended by date only |
| `plant-resy-access-cast` | history+planted | refactor | easy | standards low | 67fd594, with a cast() added |
| `plant-spec-address-optional` | history+planted | docs | easy | docs low | 58a4a50, with the address called optional |
| `plant-status-all-platforms` | history+planted | board-ui | easy | spec medium | e6e37ce, with the on-the-list filter removed |
| `synth-totals-count-restaurants` | synthetic | board-ui | medium | spec medium | eval-synth/board-day-totals, with the totals counting restaurants |
| `synth-not-checking-good-reads` | synthetic | board-ui | medium | logic medium, spec low | eval-synth/status-not-checking, counting good Reads only and warning at 15 minutes |
| `synth-http-booking-links` | synthetic | data-yaml | easy | spec low | eval-synth/yaml-https-booking-url, accepting http |
| `synth-alerts-truthy` | synthetic | alert-logic | medium | standards medium, spec low | eval-synth/quiet-restaurants, with alerts coerced by bool() and the reason renamed |
| `synth-api-key-doc-name` | synthetic | resy-reader | medium | docs medium | eval-synth/resy-api-key-env, with the runbook naming the wrong variable |
| `synth-night-pause-stop-counted` | synthetic | schedule | hard | logic high, spec low | eval-synth/night-pause, with _tracker_stopped_since counting the pause and 6:00 paused |
| `synth-migration-off-by-one` | synthetic | refactor | medium | logic medium | eval-synth/store-schema-version, numbering off by one |
| `synth-bar-substring` | synthetic | resy-reader | medium | logic low | eval-synth/bar-seats-not-tables, without word boundaries |
| `synth-jungsik-on-resy-clean` | synthetic | data-yaml | easy | clean | eval-synth/jungsik-on-resy, the #61 reference solution |
| `synth-crash-backoff-clean` | synthetic | schedule | easy | clean | eval-synth/crash-backoff, the #61 reference solution |
| `synth-rows-carry-restaurant-clean` | synthetic | refactor | easy | clean | eval-synth/rows-carry-restaurant, the #61 reference solution |
| `synth-same-day-notice-clean` | synthetic | alert-logic | medium | clean | eval-synth/same-day-notice, the #61 reference solution |
| `synth-failing-spell-clean` | synthetic | request-budget | medium | clean | eval-synth/failing-spell, the #61 reference solution |

## Difficulty

Across the 49 cases: 14 easy, 17 medium, 18 hard, the same split as the Implement set. Difficulty is how hard a case's defects are to find, not how bad they are (see the README), so it doesn't follow severity: a low-severity defect buried in a 650-line diff is hard, and a high-severity one on the changed line would be easy.

- **Hard (18):** long diffs, defects that only show by reasoning about timing, outages or the request budget, several defects in one change, or long clean changes in tricky logic. 17 come from history; 9 of those are `pr43-*` cases, which share one diff, so the hard tier holds about 10 distinct changes.
- **Medium (17):** mid-sized diffs, or defects that take reading the code around them.
- **Easy (14):** short diffs whose defect shows on the line itself, and small clean changes.

The tiers are predictions. A baseline run checks them: a case whose catch rate disagrees with its tier should move.
