---
description: Write a one-page HANDOFF.md resume brief for the current project so a fresh session can pick up the work
---

Write a handoff brief for the current project so a fresh coding agent can resume without this conversation.

Target: $ARGUMENTS — if empty, use the project directory we have been working in. Write to `HANDOFF.md` at that project's root (update it if it already exists).

First verify the actual current state (code, tests, existing README/PLAN/HANDOFF docs) — do not rely on conversation memory alone. Keep the brief to one page, in coding-agent handoff style:

- **Already built & verified** — what exists and works, with the exact check command that proves it. Mark "do not rebuild".
- **Build next, in order** — a table of steps, each with an exit check.
- **Rules** — the project's hard constraints (dependencies, security, determinism, scope limits).
- **Cautions** — unverified assumptions, secret-handling notes, external endpoints/docs to re-verify before use.
- **Done means** — the acceptance criteria.

Be factual and terse; flag anything unverified instead of guessing. After writing, report the file path and a 3-line summary.
