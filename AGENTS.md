# Workspace rails

- Projects live in subdirectories. Each may carry its own brief docs (README, PLAN.md, HANDOFF.md, specs) — read the relevant ones before working.
- Never print, log, or commit secrets (`.env`, API keys, tokens).
- Do not assume git history. If a working directory is not a git repo, coding agents initialize one with defaults (`main` branch, stack-appropriate `.gitignore`, initial commit) before making changes.
- Workspace agents live in `.opencode/agents/`. Project-specific skills are hidden from auto-load; invoke them explicitly when needed (e.g. `@sbx-projects`, `@godot-dev`, `@business-plan`).
