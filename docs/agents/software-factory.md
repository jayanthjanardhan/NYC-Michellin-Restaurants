# Software factory

Agents in GitHub Actions that explore, build and review this repo's issues. Each one starts when a person puts a label on an issue or a pull request.

| Label | On | Workflow | What it does |
| --- | --- | --- | --- |
| `agent:explore` | issues | `agent-explore.yml` | Reads every open `agent:explore` issue as one batch, comments its findings on each, closes duplicates. Writes no code. |
| `agent:implement` | an issue | `agent-implement.yml` | Builds the ticket and opens a **draft** PR that closes it. |
| `agent:review` | a pull request | `agent-review.yml` | Reviews the PR against `codingstandards.md` and the issue it closes, fixes what it can, comments the rest, marks it ready. |
| `agent:implement-spec` | a spec issue | `agent-implement-spec.yml` | Cuts the spec into a queue of `spec:<n>` tickets, then builds them one by one (also every 15 minutes on a cron). |

The app is Python. Node is here only for the factory: `package.json` holds the agent scripts' tooling (`@ai-hero/sandcastle`, `tsx`), and the scripts and their prompts live in `.sandcastle/agent-workflows/`. Each workflow installs both (`npm ci`, then `uv sync --locked`) and switches on `.githooks/pre-commit`, so every commit an agent makes passes ruff and the 5-second test suite, exactly as yours do.

## One-time setup

1. **Secrets** (Settings → Secrets and variables → Actions):
   - `CLAUDE_CODE_OAUTH_TOKEN`: run `claude setup-token` and paste what it prints.
   - `FACTORY_PAT`: a fine-grained personal access token on this repository only, with **Issues, Pull requests, Contents, Workflows and Actions** set to read and write.
2. **Labels**: a workflow cannot create the label that starts it, so create them once:

   ```sh
   gh label create "agent:explore"        --color 0E8A16 --description "Hand this issue to the explorer agent"
   gh label create "agent:implement"      --color 5319E7 --description "Hand this issue to the implementer agent"
   gh label create "agent:review"         --color 1D76DB --description "Hand this pull request to the reviewer agent"
   gh label create "agent:implement-spec" --color D93F0B --description "Work this spec as a queue of tickets"
   ```

The other labels (`agent:in-progress`, `agent:blocked`, `agent:queued`, `spec:<n>`) are made by the workflows as they need them.

## Retrying

A run takes its trigger label off. When it fails it adds `agent:blocked` and comments with a link to the logs. Put the trigger label back on to retry.

To check the factory's own scripts after changing them: `npm ci && npm run factory:typecheck`.
