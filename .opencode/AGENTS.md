# Workspace rails

This file is loaded via the `instructions` config in `opencode.json` (OpenCode does not auto-discover AGENTS.md inside `.opencode/`).

- Projects live in subdirectories, each with its own brief docs (README, PLAN.md, HANDOFF.md, specs) — read the relevant ones before working. Some directories are standalone git repos; where there is no repo, initialize one (`main` branch, stack-appropriate `.gitignore`, initial commit) before making changes — don't assume history either way.
- Never print, log, or commit secrets (`.env`, API keys, tokens).
- Evidence before claims: never call work done, fixed, or passing without running the verification command fresh and reading its full output (exit code, failure count) in this session. "Should work now" is not a result — report actual status with evidence, including failures. Spot-check subagent success reports against the diff before trusting them.
- Root cause before fixes: reproduce the bug first, state one hypothesis, make the smallest change that tests it, then re-run the reproduction. One variable at a time — no shotgun fixes or bundled "while I'm here" changes. After 3 failed fix attempts, stop and escalate or question the approach.
- Context management is silent: use the compress tool when conversation ranges close, but never narrate context meters, token percentages, or pruning stats in replies.

## Stack & check conventions (workspace defaults)

- **Match the project's existing stack.** Never impose a foreign stack (fantasy-shop = GDScript, schatzsuche = Python, model-bench = Node ESM).
- **New Node-based work: prefer TypeScript over plain JavaScript** (ESM, `tsc --noEmit` typecheck) with `node:test` for tests.
- **Every project gets a `check` script** combining its deterministic checks (typecheck + tests + doctor/lint where configured). The factory pipeline gate runs exactly this command. Discover it from `package.json` / `Makefile` / `HANDOFF.md`, or create it — bounded task, acceptance is `exit 0` on the untouched repo.
- **Linters:** eslint + typescript-eslint (flat config, minimal recommended ruleset) are the default for **new** Node projects; do NOT retrofit into existing projects unless asked.
- **No inline styles** (user rule, 2026-12-20): all CSS in external stylesheets — never `style="…"` attributes or inline `<style>` blocks (CSP `style-src 'self'` blocks them); drive dynamic values via semantic HTML attributes (e.g. `<progress value max>`), CSS classes, or data attributes.

## Skills

- Workspace skills live in `.opencode/skills/` (e.g. `@factory`). Project skills live in their project repos — wired via the `skills` config in `opencode.json`.
- All are hidden from auto-load; invoke them explicitly.

## Permission & sandbox failures

- If a command fails with EPERM/EACCES/EROFS, a file or directory is unexpectedly invisible, or a network connection is refused, it may be the agent sandbox or OpenCode permission rules — not the project. Mention this to the user and point at `~/.config/opencode-sandbox/config.json` (filesystem deny/allow lists + `network.allowedDomains`) and the OpenCode permission config as the place to look.
