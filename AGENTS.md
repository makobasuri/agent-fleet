# Workspace rails

- Projects live in subdirectories. Each may carry its own brief docs (README, PLAN.md, HANDOFF.md, specs) — read the relevant ones before working.
- Never print, log, or commit secrets (`.env`, API keys, tokens).
- Do not assume git history. If a working directory is not a git repo, coding agents initialize one with defaults (`main` branch, stack-appropriate `.gitignore`, initial commit) before making changes.
- Workspace agents live in `.opencode/agents/`. Project-specific skills are hidden from auto-load; invoke them explicitly when needed (e.g. `@sbx-projects`, `@godot-dev`, `@business-plan`).
- Evidence before claims: never call work done, fixed, or passing without running the verification command fresh and reading its full output (exit code, failure count) in this session. "Should work now" is not a result — report actual status with evidence, including failures. Spot-check subagent success reports against the diff before trusting them.
- Root cause before fixes: reproduce the bug first, state one hypothesis, make the smallest change that tests it, then re-run the reproduction. One variable at a time — no shotgun fixes or bundled "while I'm here" changes. After 3 failed fix attempts, stop and escalate or question the approach.

<!-- The two rails above are adapted from obra/superpowers (MIT): verification-before-completion and systematic-debugging. -->
- Context management is silent: use the compress tool when conversation ranges close, but never narrate context meters, token percentages, thresholds, or pruning stats in replies.

## Stack & check conventions (workspace defaults)

- **Match the project's existing stack.** Never impose a foreign stack on an existing project (fantasy-shop = GDScript, schatzsuche = Python, model-bench = Node ESM/.mjs).
- **New Node-based work: prefer TypeScript over plain JavaScript** (ESM, `tsc --noEmit` typecheck) with `node:test` for tests. Code ships with the commands that verify it — deterministic checks first.
- **Every project gets a `check` script** combining its deterministic checks (typecheck + tests + doctor/lint where configured). The factory pipeline gate runs exactly this command. Projects missing one: create it — bounded task, acceptance is `exit 0` on the untouched repo.
- **Linters:** eslint + typescript-eslint (flat config, minimal recommended ruleset) are the default for **new** Node projects; do NOT retrofit into existing projects unless asked.
- **Never assume a check command exists** — discover it from `package.json` / `Makefile` / `HANDOFF.md`, or create it per the rules above.
