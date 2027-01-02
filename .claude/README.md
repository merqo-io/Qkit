# .claude

## Purpose

The Claude Code agent harness for this project: hooks, project skills, the merge
gates, the harness integrity scripts and the manifest that records what
Protostar seeded.

## Contents

- `ci-gates.sh` + `gates.txt`: the merge gates CI and `lefthook.yml` run, and the list of which gates must run where.
- `dep-audit-allow.txt`: expiring advisory allow-list for `ci-gates.sh deps`.
- `gate-baseline.txt`: findings that predate a gate; only new ones fail.
- `allowed-licences.txt`, `licence-exceptions.txt`, `registry-hosts.txt`, `release-age-exclude.txt`, `change-size-exclude.txt`, `bundle-budget.txt`, `test-count.txt`: the gates' allow-lists and budgets.
- `review-checklist.txt`, `review-checklist-stack.txt`, `agents/code-reviewer.md`: the pre-merge review.
- `harness.json`: harness manifest with the Protostar version, stack and route, and `seeded_files`, a sha256 per enforcement file that `verify-harness.sh` compares against committed HEAD blobs.
- `harness-reviewed.txt`, `seeded-paths.txt`: which seeded files are kept local, and what the refresh seeded.
- `.harness-base/`: the template copies the next refresh merges against.
- `deps-gate.sh`: no longer run by any hook or workflow.
- `comment-hygiene-patterns.txt`: the change-narration pattern list read by `hooks/post-edit-comment-check.sh`, `.husky/lib/comment-hygiene.sh` and the `comment-hygiene` CI job.
- `hooks/`: the scripts `settings.json` wires up (`hooks/README.md`).
- `settings.json`: hook wiring, permission lists and the `skillOverrides` that turn off the Protostar `add`, `scaffold` and `migrate` skills.
- `verify-harness.sh`: read-only integrity check, run by the pre-push hook and by CI.
- `regen-harness.sh`: human-run only; rewrites the hashes in `harness.json` to bless an intentional harness edit.
- `skills/`: this project's slash-command skills.

## Connectivity

`settings.json` runs `protect-files.sh`, `block-no-verify.sh` and
`block-env-access.sh` before tool calls, `user-prompt-guard.cjs` on a prompt,
`post-edit-comment-check.sh` and `skill-usage-log.sh` after them, `stop-checks.sh`
on stop and `session-context.sh` on session start. Git-hook enforcement lives in
`lefthook.yml` and `.lefthook/`, outside this folder.

## Parent

[qkit](../README.md)
