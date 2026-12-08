# Agent Skills

Each skill lives in its own folder with a `SKILL.md`:

```
.claude/skills/
  my-skill/
    SKILL.md        # frontmatter (name, description) + instructions
    scripts/        # optional helper scripts
    references/     # optional docs loaded on demand
```

Example `SKILL.md`:

```markdown
---
name: my-skill
description: Use when <trigger condition>. One line the agent reads to decide relevance.
---

# My Skill

Step-by-step instructions for the agent.
```
