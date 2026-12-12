#!/usr/bin/env python3
"""PreToolUse hook (Edit | Write | NotebookEdit): file edits happen in a worktree, never in the
main checkout of this repository (see CLAUDE.md "Worktrees")."""
import json, os, subprocess, sys

data = json.load(sys.stdin)
path = (data.get("tool_input") or {}).get("file_path") or (data.get("tool_input") or {}).get("notebook_path") or ""
if not path:
    sys.exit(0)
d = os.path.dirname(os.path.abspath(path))
while d and not os.path.isdir(d):
    d = os.path.dirname(d)

def git(*args):
    r = subprocess.run(["git", "-C", d, *args], capture_output=True, text=True, timeout=10)
    return r.stdout.strip() if r.returncode == 0 else None

top = git("rev-parse", "--show-toplevel")
main = os.path.abspath(os.environ.get("CLAUDE_PROJECT_DIR") or "")
if not top or os.path.abspath(top) != main:
    sys.exit(0)   # outside this repo, or already inside a worktree (its toplevel differs)
gitdir = git("rev-parse", "--path-format=absolute", "--git-dir")
common = git("rev-parse", "--path-format=absolute", "--git-common-dir")
if gitdir and common and gitdir != common:
    sys.exit(0)
reason = ("This is the shared main checkout. Start the task in its own worktree first: call EnterWorktree "
          "with name = a short slug of the task (e.g. `kart-sounds`), then edit there (CLAUDE.md, Worktrees).")
print(json.dumps({"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": "deny", "permissionDecisionReason": reason}}))
