#!/usr/bin/env bash
# Sets up a Claude Code cloud session (claude.ai/code or the Claude mobile app).
# Runs from .claude/settings.json's SessionStart hook; does nothing on a laptop.
set -euo pipefail
[ "${CLAUDE_CODE_REMOTE:-}" = "true" ] || exit 0
cd "${CLAUDE_PROJECT_DIR:-.}"

command -v uv >/dev/null 2>&1 || pip install --quiet uv
uv sync --locked --quiet
git config core.hooksPath .githooks
echo "Cloud session ready: uv environment synced, pre-commit hook on."
