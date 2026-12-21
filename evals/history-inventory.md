# History inventory

What the repo's history offers the eval sets, and what each piece became. Built for #60 (Implement cases from history) and #62 (Review cases from history).

## How a history case is built

- **A feature ticket's commit:** the case's base is the commit's parent; the hidden tests are the commit's test files; `reference.patch` is the rest of its diff. The ticket is the real GitHub issue. Where its tests import names the ticket doesn't give, an "Interface (added for the eval)" section names them.
- **A fix commit with one bug:** the same, with a bug report written for the case that describes the symptom, never the fix.
- **A fix commit with several bugs:** split into one case per bug, chained. Each case's base is the code with the earlier fixes in and its own fix out, and with its own tests removed. A base that is not a real commit is a small commit tagged `eval-base/<case-id>`, so any full clone of the repo can reach it. Every such base passes the whole suite.
- **A refactor:** a hidden structural test checks the shape the ticket asks for, and the judge grades the rest against the checklist.

### When the first attempt was wrong

A feature's first push is not always right: its review, or a later fix, found defects. Where the ticket itself asked for what the fix restored, the case's ground truth is the fixed version: the hidden tests and `reference.patch` come from it, and the checklist gains an item per fix. An agent that repeats the first push's mistake then fails. That applies to three cases:

| Case | First push | Ground truth now | What it adds |
|---|---|---|---|
| `request-budget` | `a9d2bfa` | `4dae3c8`, #43 as merged | Waiting for the budget is not an outage; the budget can't be raised; a blocked Check stops; broken restaurants don't stay first in line |
| `block-guard` | `c1b0603` | `c1b0603` plus `c21f40f`'s block-guard fix | One restaurant failing on its own doesn't stop the Check, as the ticket says |
| `board-address` | `2606cdf` | `a01ced0`, #47 as merged | Long addresses handled or flagged (the ticket's open question); the address-cell test parses the page instead of matching exact markup; the checklist's missing-address item now matches the ticket (start-up stops) |

Six other first pushes had defects too (`read-log`, `since-last-visit`, `board-navigation`, `live-schedule`, `history-upkeep`, `block-guard-two-restaurants`), but in each the fix was for something the ticket never asked. Requiring it would grade on hindsight. Those defects are measured by their own fix cases instead.

## Implement cases (#60)

| Source | What it is | Case |
|---|---|---|
| `8c3029c` #27 | Resy reader against saved responses | `resy-reader` |
| `9c8a0b7` #28 | New Slots become one Alert per Check | `alert-per-check` |
| `17a5650` #29 | Alert rules | `alert-rules` |
| `238f29f` #30 | Closing slots, failed Reads, reappearing slots | `closing-slots` |
| `2e5b363` #31 | Read log, banner, status line | `read-log` |
| `34bf2cd` #32 | Since your last visit | `since-last-visit` |
| `7affca1` #33 | Board navigation, cell times, Offline Restaurants | `board-navigation` |
| `25b30c7` #34 | Live checking schedule | `live-schedule` |
| `71c32f3` #35 | History upkeep | `history-upkeep` |
| `a9d2bfa` #40/#43 | Request budget behind one Resy-access module: the hard case | `request-budget` |
| `2606cdf` #46 | Board address column | `board-address` |
| `ae9adfd` review of #38 | Long Check re-baselines the next | `long-check-rebaseline` |
| | Later dates all read in one Check | `later-times-staggered` |
| `1d59096` review of #38 | Too soon judged at the Check's start | `too-soon-by-read-time` |
| | Failed later-dates reads wait an hour | `later-times-retry` |
| `318c6bf` review of #38 | Past slots never end | `past-slots-ended` |
| `e6e37ce` review of #38 | Status line's fixed platform list | `status-line-platforms` |
| `c1b0603` Resy block, 2026-12-15 | A Check keeps calling a refusing Resy | `block-guard` |
| `c21f40f` review of #38 | Mark all seen hides an unshown Alert | `mark-seen-newest-alert` |
| | One broken restaurant stops the Check | `block-guard-two-restaurants` |
| | Book link for a restaurant off Resy | `off-resy-no-book-link` |
| `31e5cd9` review of #39 | Block guard too late inside a restaurant, too eager across two | `block-guard-skip-restaurant` |
| `d23feb1` review of #43 | Waiting for the budget treated as an outage | `budget-wait-not-outage` |
| | Budget above the decided one accepted | `budget-ceiling` |
| `1af947f` review of #43 | A blocked Check makes unreached restaurants an outage | `blocked-check-stops` |
| | Broken restaurants at the front stop every Check | `broken-restaurants-last` |
| `272bac8` review of #42 | Joo Ok's booking link can't book | `joo-ok-offline` |
| `0c2607c` review of #46 | Maps link stored twice, cell written twice | `address-cell-refactor` |
| `a7bc431` review of #43 | Tuple calendar Read, success-flag return | `calendar-read-refactor` |

### Left out, and why

| Source | Why |
|---|---|
| `2ee4f34` #26 | The walking skeleton: no prior code to change. |
| `cc2b925`, `fabf36e` #36 | The 2026 restaurant list needs web research; an offline agent can't do it. |
| `318c6bf`, retention part | Keeping a kept Alert's slots has no test of its own; it stays in the `past-slots-ended` base. |
| `4ea9066`, `a01ced0` (#47) | One-line CSS widths; only a test of the CSS text itself could check them. |
| `67fd594`, `4dae3c8` (#43) | Typing and naming refactors; two refactor cases were enough. |
| `9bf8d16`, `913fc9d` | Test-only changes. |
| `899f84f`, `58a4a50`, docs commits | Docs only; they serve the Review set's docs-drift cases instead. |
