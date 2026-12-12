#!/usr/bin/env bash
# SessionStart hook: tells the session whether it sits in the shared main checkout and which
# worktrees (other sessions' tasks) exist, so it starts its own (CLAUDE.md, Worktrees).
cd "${CLAUDE_PROJECT_DIR:-.}" 2>/dev/null || exit 0
gitdir=$(git rev-parse --path-format=absolute --git-dir 2>/dev/null) || exit 0
common=$(git rev-parse --path-format=absolute --git-common-dir)
if [ "$gitdir" = "$common" ]; then where="You are in the shared main checkout: before the first file change, call EnterWorktree with a short slug of the task as name."; else where="You are in worktree $(pwd) on branch $(git branch --show-current)."; fi
git worktree prune 2>/dev/null
list=$(git worktree list | sed 's/^/  /')
ctx="$where
Worktrees of this repo (other sessions may be working in them):
$list"
python3 -c 'import json,sys; print(json.dumps({"hookSpecificOutput":{"hookEventName":"SessionStart","additionalContext":sys.argv[1]}}))' "$ctx"
