# hooks

## Purpose

The scripts `.claude/settings.json` wires to Claude Code lifecycle events —
the actual guardrail logic (secret/CI protection, commit hygiene, type
feedback, prompt-injection screening, skill-usage logging) behind the
harness.

## Contents

- `block-no-verify.sh`: PreToolUse(Bash): blocks `--no-verify`/`-n` on `git commit`, `LEFTHOOK=0`/`LEFTHOOK_SKIP`/`LEFTHOOK_EXCLUDE`, `HUSKY=0`, `GIT_CONFIG_*` and `core.hooksPath=` bypasses, direct commits to `main`, force-push to a protected branch, `git checkout/restore` on guard files and recursive-force `rm` on source directories. Windows drive-letter paths and quoted paths with spaces are normalised first, so worktree commits on feature branches pass.
- `block-no-verify.test.sh`: regression tests for that hook (`bash .claude/hooks/block-no-verify.test.sh`).
- `block-env-access.sh`: PreToolUse(Bash): blocks a command that names an env or secret file.
- `protect-files.sh`: PreToolUse(Read\|Edit\|Write): denies secret and credential access except blank environment templates; asks before writes to governance, harness, git-hook, `.codex/` hook, gate, config and CI files.
- `post-edit-comment-check.sh`: PostToolUse(Edit\|Write): feedback on change-narration and oversized comment blocks; never blocks.
- `skill-usage-log.sh`: PostToolUse(Skill): appends the skill name to `.claude/skill-usage.log`.
- `stop-checks.sh`: Stop: runs the checks on uncommitted work and exits 2 to force a fix.
- `session-context.sh`: SessionStart: prints the always-on invariants.
- `user-prompt-guard.cjs`: UserPromptSubmit: injection phrases produce advisory context; credential-shaped input and an unreadable prompt are blocked.
- `lib-stdin.sh`, `lib-json.sh`: bounded stdin reading and JSON parsing shared by the hooks.
- `verify.sh`: manual `pnpm build && pnpm check && pnpm test` gate; not wired to any event.

## Connectivity

`.claude/settings.json` binds each script to a lifecycle event. `exit 2` blocks,
a `permissionDecision: "ask"` payload asks a human, `additionalContext` gives
feedback and plain `exit 0` allows. `post-edit-comment-check.sh` shares its
pattern list with `.husky/lib/comment-hygiene.sh` and the `comment-hygiene` CI
job. `.claude/verify-harness.sh` checks these files against `harness.json` on
pre-push and in CI.

## Parent

[.claude](../README.md)
