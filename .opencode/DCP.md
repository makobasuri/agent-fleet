# DCP & context-management setup (2026-12-07)

Notes on the Dynamic Context Pruning plugin, the superpowers-inspired rails,
and the Sleev evaluation. Everything here lives in the host-mounted workspace
and survives sandbox recreation.

## What's installed

- **DCP 3.2.2** (`@tarquinen/opencode-dcp@latest`) via `plugins` in
  `.opencode/opencode.json`. Verified loaded: `opencode plugin list` +
  server log (`role=server`, "loading plugin"). `@latest` auto-updates every
  24h; the package cache re-installs automatically after sandbox recreation.
- Chosen over superpowers (full methodology plugin) deliberately: this
  workspace hides project skills from auto-load, and the existing agent fleet
  already covers most of superpowers' workflow ideas.
- DCP status upstream: development slowed, author recommends Sleev (see
  below). DCP is maintained, not deprecated. License: AGPL-3.0.

## Tuning (`.opencode/dcp.jsonc`)

- `compress.minContextLimit: "35%"`, `maxContextLimit: "70%"` — percentage
  based so it scales per model. On strata/qwen4-35b (360K ctx): reminder nudges
  ~129k, strong nudges ~258k. The 360K window rarely needs compaction on bounded
  tasks (benchmark peak ~40k); DCP still prunes long sessions. Defaults
  (50k/100k) were tuned for the old 65k bonsai model.
- `protectedTools: ["subagent"]` in `compress` and both strategies — DCP's
  defaults protect V1's `task` name; V2 calls it `subagent`. Subagent reports
  are the controller's distilled evidence and must survive compression.
- Global `~/.config/opencode/dcp.jsonc` is auto-created (schema only, all
  defaults) and sandbox-local; the project file above takes priority and is
  the durable one.

## How it behaves

- Automatic: the model gets a `compress` tool (summaries of closed
  conversation ranges), nudge prompts as context grows, plus silent
  deduplication of repeated tool calls and purging of errored tool inputs.
  Session history on disk is never modified — pruning happens pre-send.
- Manual (optional): `/dcp` stats panel, `/dcp-compress [focus]` forced pass.
- Real DCP notifications look like `▣ DCP | -X removed, +Y summary` and fire
  only when pruning happened. Silence/move them via `pruneNotification`
  ("off"/"minimal"/"detailed") and `pruneNotificationType` ("chat"/"toast")
  in dcp.jsonc.
- Trade-off: pruning invalidates prompt-cache prefixes from the prune point
  forward. Irrelevant for request-based/uniform token pricing; on the local
  Strata server it costs a re-prefill of the pruned prefix (KV cache reuse lost),
  acceptable at Strata's ~9× bonsai prefill speed.

## The per-turn "Context: ~42% … Threshold: 70% … autocompact: 100%" line

Reported in another session after install. Investigated 2026-12-07:

- **Not emitted by DCP** — grepped installed 3.2.2 (dist + source maps),
  3.2.8-beta0, and 3.1.15 tarballs: no such string anywhere.
- **Not emitted by the sandbox OpenCode binary** (v2.4.4 sbx build) —
  "autocompact" appears only as config-schema/command text.
- **Not in any of the 42 sessions stored in this sandbox** (full sweep via
  `/api/session/{id}/message`).
- Conclusion: almost certainly **model-generated narration** — the model
  ritualizing DCP's "context-constrained environment" system prompt into a
  per-turn status line. Numbers are its own estimates (27.5k/65k ≈ 42%
  matches bonsai; 70% matches our dcp.jsonc). Caveat: host-side sessions
  aren't inspectable from the sandbox.
- Distinguishing test: line inside the assistant reply text → model
  narration; separate notification bubble → plugin/host feature (re-dig).
- Fix applied: workspace rail in `AGENTS.md` — "Context management is
  silent: … never narrate context meters, token percentages, thresholds, or
  pruning stats in replies." Fallback: tell the session to stop, or delete
  the rail.
- Do NOT disable the nudges themselves — they drive automatic pruning.

## Superpowers ideas borrowed (no install)

Two rails in workspace `AGENTS.md`, adapted from obra/superpowers (MIT):

1. **Evidence before claims** (verification-before-completion): fresh
   verification run + read output before any done/fixed/passing claim;
   spot-check subagent success reports against the diff.
2. **Root cause before fixes** (systematic-debugging): reproduce → one
   hypothesis → smallest change → re-run; stop and escalate after 3 failed
   attempts.

Plus the silent-context rail above. Not borrowed (deliberately): mandatory
brainstorming, worktree-per-feature, TDD-or-delete — the overhead the user
wanted to avoid. Uninstall = delete the bullets from AGENTS.md.

## Sleev evaluation — why not

Sleev (sleev.ai, npm `sleev`) is DCP author's successor: a local Rust proxy
gateway that transparently compresses traffic between harness and provider.
Rejected for this setup:

- **Proprietary + account-gated**: closed binaries, custom EULA, sign-in
  required; its README's GitHub repo (sleev-labs/sleev) returns 404.
  Mismatch with the privacy-first local-model fleet.
- **Network policy**: `sleev.ai:443` blocked in the sandbox (approval
  required) — sign-in can't even complete without host-side approval.
- **Credential wiring**: sbx injects provider credentials per destination
  host; re-pointing providers (incl. built-in alibaba-token-plan) at a
  localhost gateway risks breaking injection, and adds a pointless hop for
  the local llama.cpp provider.
- **Maturity**: first npm release 2026-03, 115 versions in ~8 months.
- Genuine advantages (for other setups): zero model-context overhead,
  harness-agnostic (Claude Code/Codex/OpenCode), no model cooperation
  needed. Revisit only if DCP breaks or is archived.

## Uninstall / rollback

- DCP: remove the `plugins` entry from `.opencode/opencode.json` (or prefix
  `-` to disable), delete `.opencode/dcp.jsonc`.
- Rails: delete the corresponding bullets from `AGENTS.md`.
- Nothing else was modified; no global config changes persist.