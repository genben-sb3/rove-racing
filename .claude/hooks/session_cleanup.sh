#!/usr/bin/env bash
# SessionEnd hook: a session tidies up after itself. If it ends inside a worktree of this repo
# whose work is committed and merged into main, the worktree and its branch are removed.
# Anything uncommitted or unmerged stays untouched.
input=$(cat)
cwd=$(printf '%s' "$input" | python3 -c 'import json,sys; print(json.load(sys.stdin).get("cwd",""))' 2>/dev/null)
[ -n "$cwd" ] && cd "$cwd" 2>/dev/null || exit 0
gitdir=$(git rev-parse --path-format=absolute --git-dir 2>/dev/null) || exit 0
common=$(git rev-parse --path-format=absolute --git-common-dir)
[ "$gitdir" = "$common" ] && exit 0                       # main checkout: nothing to remove
top=$(git rev-parse --show-toplevel); branch=$(git branch --show-current)
[ -z "$(git status --porcelain)" ] || exit 0              # uncommitted work: keep
[ -n "$branch" ] && git merge-base --is-ancestor "$branch" main 2>/dev/null || exit 0   # not merged: keep
main_dir=$(dirname "$common")
cd "$main_dir" && git worktree remove "$top" && git branch -d "$branch" >/dev/null 2>&1
git worktree prune
exit 0
