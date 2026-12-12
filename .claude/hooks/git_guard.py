#!/usr/bin/env python3
"""PreToolUse hook (Bash): blocks git commands that throw away uncommitted work.

Several sessions share this repository. Uncommitted changes may belong to another
session and git cannot bring them back, so these commands are refused while the
working tree is dirty: reset --hard, clean -f, checkout -- / checkout ., restore
(working tree), stash (push), switch/checkout --force, worktree remove --force.
"""
import json, re, subprocess, sys

data = json.load(sys.stdin)
cmd = (data.get("tool_input") or {}).get("command", "")
cwd = data.get("cwd") or "."

GIT = r"\bgit\b(?:\s+-[cC]\s+\S+)*\s+"
SEG = r"[^;&|\n]*"   # rest of the same simple command
PATTERNS = [
    (GIT + r"reset\b" + SEG + r"--hard", "git reset --hard"),
    (GIT + r"clean\b" + SEG + r"\s-[a-zA-Z]*f", "git clean -f"),
    (GIT + r"checkout\b" + SEG + r"\s--(\s|$)", "git checkout -- <paths>"),
    (GIT + r"checkout\s+\.(\s|$)", "git checkout ."),
    (GIT + r"checkout\b" + SEG + r"\s(-f|--force)\b", "git checkout --force"),
    (GIT + r"restore\b(?!" + SEG + r"--staged)", "git restore"),
    (GIT + r"stash(?!\s+(list|show|pop|apply|branch|drop|clear)\b)", "git stash"),
    (GIT + r"switch\b" + SEG + r"\s(-f|--force|--discard-changes)\b", "git switch --discard-changes"),
    (GIT + r"worktree\s+remove\b" + SEG + r"\s(-f|--force)\b", "git worktree remove --force"),
]
hit = next((name for pat, name in PATTERNS if re.search(pat, cmd)), None)
if not hit:
    sys.exit(0)

try:
    dirty = subprocess.run(["git", "-C", cwd, "status", "--porcelain"], capture_output=True, text=True, timeout=10).stdout.strip()
except Exception:
    dirty = "?"
if not dirty:
    sys.exit(0)

reason = (
    f"Blocked `{hit}`: the working tree has uncommitted changes, possibly from another session, "
    "and git cannot restore them. Commit your own files first (`git add <your files> && git commit`), "
    "drop a local commit with `git reset --soft` or `git revert`, or touch only the files you changed. "
    "If discarding really is wanted, ask the user to run the command themselves.\n" + dirty[:800]
)
print(json.dumps({"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": "deny", "permissionDecisionReason": reason}}))
