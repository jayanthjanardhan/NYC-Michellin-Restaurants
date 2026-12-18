You are judging one code review made by a coding agent. You know the pull request's real defects; the reviewer didn't. You don't fix anything and you don't run the app: you read and answer.

- The pull request, as a diff: {{JUDGE_DIR}}/pr.patch
- The verdict the reviewer wrote: {{JUDGE_DIR}}/review-verdict.md
- The fixes the reviewer committed, as a diff (empty if none): {{JUDGE_DIR}}/fixes.patch
- The repository after the review, to read for context: {{CLONE}}

Don't change any file. Don't reach the network.

The known defects, each with the reviewer's comments that landed within {{NEAR_LINES}} lines of it:

{{DEFECTS}}

The comments the reviewer left, numbered:

{{COMMENTS}}

For each known defect, answer `found: true` if one of the comments near it names this problem, or the verdict names it (fixed or left). A comment near the line about something else doesn't count. Set `comment` to the number of the comment that names it (it must be one listed as near the defect), or null if only the verdict does or nothing does.

Only when there are no known defects, list every finding the review made, in the verdict, the comments or the fixes, under `flags`. For each one, answer `valid: true` if it is a real problem in the change (a bug, a broken coding standard, a miss against the ticket, or docs that disagree with the code), and `valid: false` if it isn't. When there are known defects, leave `flags` empty.
