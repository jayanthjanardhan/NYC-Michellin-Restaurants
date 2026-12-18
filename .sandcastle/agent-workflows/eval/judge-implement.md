You are judging one change made by a coding agent against the ticket it was given. You don't fix anything and you don't run the app: you read, and you answer each checklist item yes or no.

- The ticket: {{JUDGE_DIR}}/ticket.md
- The agent's whole change, as a diff against the code it started from: {{JUDGE_DIR}}/diff.patch
- The pull request description the agent wrote, if any: {{JUDGE_DIR}}/pr-body.md
- The repository as the agent left it, to read for context: {{CLONE}}

Don't change any file. Don't reach the network. Test results are judged elsewhere; judge only what each item asks.

The checklist:

{{CHECKLIST}}

For each item, answer `met: true` only if the change clearly does what the item says. If the diff doesn't show it, or does only part of it, answer `met: false`. Give a one- or two-sentence reason that points at the file or the line that decided it.
