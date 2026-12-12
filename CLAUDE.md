# Rove Racing

Open-wheel racing game: `web/` (Three.js browser + mobile version), `unreal/RoveRacing` (Unreal Engine 5.6),
shared C++ simulation core in `unreal/RoveRacing/Source/RoveSim` (headless build + tests in `sim/`).

## Worktrees

Several sessions work on this repository at the same time, so every task runs in its own worktree:

1. Before the first file change, call `EnterWorktree` with `name` = a short slug of the task (`kart-sounds`, `fix-pit-menu`). The branch gets the same name.
2. Commit on that branch after every finished step, with a message saying what the step did.
3. When the task is done, ask the user where it goes: merge into `main` (and release?), keep the branch for later, or something else. Merge only after they answer.
4. After the merge, tidy up: `ExitWorktree` with `action: "remove"` deletes the worktree and its branch. A session that ends inside a merged, clean worktree removes it itself (SessionEnd hook).

`.claude/hooks/` enforces this: edits in the main checkout and git commands that discard uncommitted work are refused.

## Agent skills

### Issue tracker

Issues live in GitHub Issues of `genben-sb3/rove-racing` (via the `gh` CLI). See `docs/agents/issue-tracker.md`.

### Triage labels

Default vocabulary: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` + `docs/adr/` at the repo root. See `docs/agents/domain.md`.
