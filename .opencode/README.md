# Local model setup (host-mounted, survives sandbox recreation)

This directory is the single source of truth for the local-model integration.
Everything here lives on the host and is auto-loaded by OpenCode for any session
in this workspace or its subdirectories.

**As of 2026-12-12 the local fleet runs entirely on Strata / Qwen4-35B-A3B.**
The Bonsai (llama.cpp) provider and its bonsai-specific agents have been retired;
see [Bonsai (historical)](#bonsai-historical) for the old setup and why it changed.

## Files

- `opencode.json` — `strata` (Qwen4-35B-A3B UD-IQ4_XS) is the **workspace default
  model** and the only local provider: Strata on the host at
  `host.docker.internal:8080`, context 368640 (360K), input 364544, output 46080,
  tools + reasoning (`reasoning_content`). The `llamacpp`/Bonsai provider was
  removed. Reasoning variants `low` / `none` / `budget` are defined here and
  selected per agent via the `#variant` suffix on the model id.
- `agents/` — **eleven local agents** on `strata/qwen4-35b-a3b-ud-iq4_xs`
  (scribe, coder, test-writer, reviewer, triage, extract, explainer,
  heavy, architect, ux-ui, factory) plus **eight frontier agents** on
  `alibaba-token-plan` (qloud-heavy, qloud-coder, qloud-worker, qloud-reviewer, qloud-explorer, qloud-chat, qloud-godot,
  qloud-business-plan), which is built into the sbx OpenCode build — nothing to configure
  for it. The old `local-senior` agent was discarded; `junior-coder` was renamed
  `coder` and relaxed. **Naming:** cloud agents carry the `qloud-` prefix; local
  (Strata) agents are unprefixed.
- `dcp.jsonc` / `DCP.md` — context management (percentage-based, scales per model).
- `commands/handoff.md`, `skills/` — workflow command and project skills.

## The local fleet (Strata Qwen4-35B-A3B)

| Agent | Reasoning | Role |
|---|---|---|
| `scribe` | `#none` | Commit messages, changelogs, docstrings, PR descriptions from diffs |
| `explainer` | `#low` | Read-only code explanation / onboarding; no shell |
| `triage` | `#low` | Read-only log/error triage; groups failures, ranks severity; shell pre-approved for read-only inspection, `.md` reports writable prompt-free, web denied |
| `reviewer` | `#low` | Read-only first-pass review of a diff / small PR; shell pre-approved for read-only inspection (git + file metadata), `.md` notes/handoffs writable prompt-free, web denied |
| `coder` | bare | Bounded implementation: bug fixes, small–medium features |
| `test-writer` | bare | Unit tests for a module or small package; iterates to green |
| `extract` | bare | Data extraction/transformation; schema-first, script-first, self-validates |
| `heavy` | `#high` | Local deep-reasoning fallback (quota-out/offline/privacy); tricky debug, refactors, multi-step analysis |
| `architect` | `#high` | Strategic planner: complete plan + scaffold + bounded batches for coder; stops to request review + ask before implementation |
| `ux-ui` | bare | UX/UI design field expert: design contract (tokens/components/flows/a11y/reference markup) for coder; used when there's a UI |
| `factory` | `#high` | Factory pipeline orchestrator: drives the `@factory` skill end-to-end — spawns the six local pipeline agents one at a time, runs the deterministic gate, sole writer of `.factory/state.json`, stops at human gates; subagent permission allows only those six (no cloud) |

### The agent chain & escalation (no auto-cloud)

Capability chain (ascending): **`coder` → `heavy` → `architect`**.
Field experts (ux-ui, test-writer, reviewer, triage, explainer, extract,
scribe) consult laterally and escalate *into* the chain when out of depth.

**Agents never switch to a cloud model automatically.** Escalation means handing to
the next higher agent in the chain, whose model binding is its own (local by
default). Running any agent on a cloud model is a **manual user override** (explicit
`--model` / subagent model selection) — verified to override an agent's pinned
model/variant. If a task genuinely needs frontier judgment, the agent says so and
lets the user decide; it does not burn quota on its own.

**Architect review gate:** after producing plan + scaffold + batches, the architect
stops, requests review, and asks whether to start implementation. It never
auto-starts or auto-hands-off. This keeps the expensive frontier (when manually
invoked) to a single high-leverage planning pass, with free local execution after.

### Reasoning modes — why per-agent, and is it recommended for a local model?

Yes. For a local model the cost of reasoning is **wall-time and fan noise**, not
dollars, so trimming deliberation where quality holds is a straight win. The map
above was gated on model-bench runs (2026-12-12, 256K ctx, n=1 per variant):

- **T02 #low 100/100** (44.0 s, 747 reasoning tok) and **T02 #none 100/100**
  (41.4 s, **0** reasoning tok): all five root causes fixed generally, tests
  untouched. **T03 #low 100/100** (207.4 s): byte-perfect, self-validated.
- Notably, the gratuitous `money.js` collateral rewrite that docked the bare
  default to 98/100 (5 occurrences across models/configs) was **absent** under
  both #low and #none — less deliberation, less "improve while I'm here"
  rumination. Suggestive at n=1, not a proven causal effect.
- Read-only agents (explainer/triage/reviewer) get `#low`: enough
  deliberation to reason about code, without the latency of full effort.
  `scribe` gets `#none`: mechanical writing from a diff needs no deliberation.
- The coder agents (coder/test-writer/extract) stay **bare** — the
  extensively-proven config across two full suites. `#low` is a candidate
  upgrade for coder (faster, 100 vs 98, no collateral) pending repeats.
- `heavy` gets `#high`: a deep-reasoning **fallback** for when the cloud
  quota is out, you are offline, or privacy requires on-device work. The
  reasoning-ceiling probe (model-bench tasks 04–05) found the local model is at
  **frontier parity on hard discrete reasoning** at default effort and above —
  bare/#medium/#high all matched cloud `qwen4-max#xhigh` (100/100); only the
  capped `#low` broke down on long deliberation chains. So `#high` is the safe
  "maximum deliberation" setting, not a quality necessity (bare also aced it,
  faster). It is labeled slower (single-slot + high effort) and carries iteration
  brakes + cloud escalation. Add, don't replace: the frontier agents stay the
  default for hard work and parallel fan-out (local is single-slot).
- **Keep `#low` off hard-reasoning work.** The 2,048-token cap is fine for
  bounded/mechanical tasks (T02 #low 100/100, scribe `#none`) but truncates long
  chains: on the hard battery #low scored 30/100 and dropped the deliverable.
  Read-only code agents use `#low` for shorter-chain work; deep reasoning needs
  bare+.

Server honors the modes: `reasoning_effort:none` → 0 reasoning tokens;
`low` + `reasoning_budget_tokens` → a small budget. See
`model-bench/FINDINGS.md` ("Reasoning-mode gate" and "Reasoning-ceiling probe") for the full evidence.

### Single-slot concurrency (important)

Strata runs **single-slot** (`--parallel 1`). Concurrent local subagents
**serialize** on the one server — they do not run in parallel. So:

- Fan-out parallelism (many independent reads/searches at once) → use the
  **cloud** agents (`explore`, `general`, `qloud-explorer`), which are not slot-bound.
- Local delegation stays **sequential**; don't launch a swarm of local
  subagents expecting throughput. One local task at a time is the sweet spot.

## Host-side prerequisites

1. Strata serving on **8080**, single slot. Once saved as a preset
   (`--save-preset qwen4`), the short restart is:
   ```sh
   strata launch --preset qwen4 --no-tui --restart
   ```
   Full form (360K; add `--vram-elastic --vram-reserve-mib 1536` for browsing headroom):
   ```sh
   strata launch --model ud-iq4_xs --family qwen4-35b-a3b --context 360k \
     --vision cpu --parallel 1 --port 8080 --access local --tune quick --restart
   ```
   Read the startup log: experts must be **resident in RAM** (not SSD-streamed),
   engram on SSD. If it falls into low-RAM/SSD-streaming mode, drop to a lighter
   pack (`--model ud-iq3_xxs`, or Compact). Benchmarking lives in `model-bench/`.
2. Network policy allowing the sandbox to reach the host port:
   `sbx policy allow network localhost:8080 --sandbox <sandbox-name>`
3. Verify: `opencode models | grep strata`, then (with Strata up)
   `opencode run --model strata/qwen4-35b-a3b-ud-iq4_xs "ping"`.

## Strata operational notes

- **One server at a time.** Qwen4 (~6–7 GiB VRAM) and Bonsai (~7.4 GiB) cannot
  both fit the 8 GB card. Only Strata is configured now; if you ever run Bonsai
  again it also wants :8080, so stop Strata first.
- Context is managed by **DCP** (`dcp.jsonc`, percentage-based, scales per model)
  — not the host config's absolute `compaction.buffer`, which would break the
  cloud models. On 360K the 35%/70% thresholds land at ~129k/~258k. Note: DCP
  pruning invalidates Strata's KV prefix cache → a re-prefill, acceptable at
  Strata's ~9× Bonsai prefill speed.
- Strata's MTP sidecar is separate and on by default. (Bonsai's MTP
  `BONSAI_SPECULATIVE=1` crashed on enable on this box — historical, see below.)
- `--vram-elastic --vram-reserve-mib 1536` hands VRAM to the browser live while
  serving (`POST /v1/vram {"reserve_mib":1536}`; reclaim full speed with
  `{"reserve_mib":0}`).
- `--vision cpu` is passed at launch, but the config declares input `["text"]`
  only — local vision is **not enabled**. Enabling it is a separate
  probe-then-configure task (Bonsai had image input; Strata's vision path is
  unverified here).
- For host-side opencode (not the sandbox), use `127.0.0.1:8080` instead of
  `host.docker.internal:8080`.

## Restore after sandbox recreation

1. Start Strata on the host: `strata launch --preset qwen4 --no-tui --restart`
   (or the full form above), listening on `0.0.0.0:8080`.
2. Allow the port for the new sandbox (command above; name may differ).
3. Nothing else — this config and the agents load automatically. Verify:
   `opencode models | grep strata` then
   `opencode run --model strata/qwen4-35b-a3b-ud-iq4_xs "ping"`.

## Gotchas

- The model id is `qwen4-35b-a3b-ud-iq4_xs` (Strata's served id, confirmed at
  `/v1/models`), not a GGUF path. If you repack/rename the model, update the id
  here and in the eight local agents' `model:` lines.
- If you change the context (`--context`), update `limit.context` here to the
  `n_ctx` the server reports at `/v1/models`. Strata's recommended bracket is
  `input` = context − 4096 (364544) and `output` = 46080 — these are
  **independent caps, not additive reservations**: `input` is the max prompt,
  `output` is the per-request max generation (OpenCode sends `output − 1` as
  max_tokens). `input + output > context` is fine; the server enforces
  input + output ≤ context for any single request. Compaction triggers on
  total tokens / `limit.context` (the full window), so `output` does not shift
  the compaction threshold.
- Effective single-shot input ≈ context minus the output reserve, minus the DCP
  compaction margin. Beyond that OpenCode auto-compacts (DCP-managed).
- Benchmarking: the server reuses the KV cache for identical prompts across
  requests. For honest timing, restart the server first or prepend a unique nonce
  line — a cached run can look 2–3× faster than reality (model-bench's runner
  nonce-prefixed prompts for this reason).
- Reasoning variants are selected with a `#suffix` on the model id
  (`...#low`, `...#none`). Run from inside the workspace so this config loads;
  from elsewhere the strata provider is unavailable.

## Operational notes from benchmarking

- **Local long-horizon work is now viable bare.** Strata Qwen4 solved the
  extraction task (T03) perfectly **bare, self-validated, self-terminated** at
  both 128K and 256K, and under #low — the task Bonsai never solved bare (0/3,
  context-exhaustion + compaction crashes). The old "keep cloud escalation as
  the default for long-horizon tasks, local-with-guardrails only for
  batch-tolerant work" routing was a **Bonsai-era** constraint (65k ctx, ~39
  tok/s). With 256K and ~107 tok/s, local extract handles long-horizon precision
  directly; keep cloud escalation for subtle/design-heavy work, not merely
  because a task is long.
- **Do not loosen the iteration brakes or escalation triggers** — they are the
  safety net that makes escalation cheap.
- Roster (2026-12-07, from model-bench): `qloud-worker` (qwen3.6-flash) is the first
  cloud escalation target for bounded work — 100/100 on both hard tasks at ~1/9
  max-tier price. Evidence-backed prompt edits retained: qloud-reviewer/reviewer
  scope-discipline check (the recurring gratuitous helper rewrite), qloud-coder
  320px/JS-off/reduced-motion checks (recurring Qwen-family page blind spot —
  absent in Strata's runs, but kept as a guard).
- **Recurring discipline trait:** the gratuitous `money.js` negative-branch
  rewrite appeared in 5 bare-default runs across models/configs (both cloud
  max#xhigh, bonsai 65k pass 2, strata 128K, strata 256K) but NOT under #low/#none.
  Treat it as a stable bare-default behavioral trait; the scope-discipline rail
  in coder/reviewer exists to catch it.
- **Speed:** Strata ~107 tok/s decode vs Bonsai ~39, ~9× prefill, 256K vs 65K
  context. The 256K re-run was 30% faster overall than 128K, but not a uniform
  decode change — wall deltas track reasoning-token budgets (see FINDINGS).
- **Reasoning ceiling (tasks 04–05):** on hard discrete reasoning the local model
  is at frontier parity at default effort and above — bare/#medium/#high all
  matched cloud `qwen4-max#xhigh` (100/100); the capped `#low` broke on long
  chains (30/100 + dropped deliverable). `#high` buys no quality over bare here.
  One `#medium` run over-deliberated anomalously (30.9k reas / 313 s vs #high's
  9.2k / 107 s) — effort ≠ monotonic cost; replicate before trusting #medium for
  latency-sensitive hard work. The local/cloud gap is parallelism (single-slot)
  and unprobed agentic dimensions, not discrete-reasoning capability. See
  FINDINGS "Reasoning-ceiling probe".
- **Agent guardrails (coder / heavy probe):** quality is preserved or
  improved everywhere (no loss); the collateral rail coincided with coder
  avoiding the money.js slip on T02 (98→100). But overhead is **task-shaped**:
  bounded tasks amortize it (coder T03 was *faster* than bare via
  script-first discipline; T02 ~1.8×), while the open-ended creative task
  exploded — coder T01 ran a 49-turn Playwright self-audit, **13× slower /
  527× reasoning** (1563 s / 96.6k reas vs bare 120 s / 185) for an equally
  flawless 30/30 page. The iteration brakes never fired (nothing was *failing*;
  it was over-diligence, not a failure loop). **Routing: coder is excellent
  for bounded work; for open-ended creative builds use the bare default or relax
  the verification rails.** heavy adds ~64–73% wall on saturated tasks with
  no quality gain. See FINDINGS "Agent guardrail probe".
- **Effective context (probed 256K→512K; currently 360K, n_ctx 368640):** the user
   raised Strata's context stepwise 256K→310K→360K→512K, then reverted to 360K. A
   needle-in-haystack probe (direct API, bypasses DCP so
   the prompt is never pruned) is integrated into model-bench as **task 06**
   (`tasks/06-context/run-context.mjs`, configurable lengths + auto-skip beyond the
   window). At 310K: **NIAH 9/9** and **multi-hop 6/6** across 128K/256K/310K. At
   360K and 512K, tested at the **full edge only** (1.0 = maxInput): **NIAH 3/3**
   (depths 0.1/0.5/0.9) and **multi-hop 2/2** (pairs 0.2:0.8 / 0.45:0.55), both
   100/100 at each. **Effective context matches nominal for retrieval *and*
   two-fact reasoning across the entire usable window; no lost-in-middle.**
   **But the KV-spill cliff arrived at 512K:** prefill throughput halved
   (~686 tok/s at the 520k edge vs ~1317 at 360K); a full-edge prompt takes
   ~757 s (12.6 min) vs ~276 s at 360K — 512K of KV cache exceeds the 8 GB card
   and spills to RAM. Retrieval still passes, so 512K is *usable* but the
   edge speed cost is severe. The **full T01–T05 suite at 512K held quality**
   (30/96/100/100/100; T04/T05 match the cloud anchor) — context size is a
   memory allocation, not a capability lever, on ~40K-peak tasks. T02 dipped
   98→96 (the bare-default money.js slip persisted, 7th occurrence, plus a
   second gratuitous `updateQuantity` reorder). **Short tasks are unaffected in
   per-token speed**; wall swings track reasoning-budget variance. **Caveat:
   multi-hop is two-fact combination, not full-document synthesis**; n=1 per cell.
   Marginal practical gain ~zero for ~40K-peak workloads (360K is ~9× headroom).
   Current config: Strata's recommended 360K bracket — `limit.context` 368640 /
   `input` 364544 (= context − 4096) / `output` 46080 (independent caps; see Gotchas).
   The 512K bracket was used only for that probe; reverting to 360K needs no re-run
   (the bracket doesn't affect the bounded tasks — see FINDINGS "Full suite at 512K").
   See model-bench FINDINGS "Full suite at 512K" + "Effective-context probe".

## Noise / power

- Fan spikes come from prefill. Strata's `--tune quick` keeps batch intensity
  modest; the GPU power cap below matters more than batch size for noise.
- GPU power capped 240W → 200W via LACT on the host (persists in LACT; the
  `nvidia-smi -pl` alternative resets on reboot). Benefit: much quieter, and the
  card runs cooler instead of thermally throttling. Cost: ~19% on full prefills.
- Ctx window size itself does not affect noise — it is a memory allocation.
  Noise is driven by prompt length × batch intensity × power limit.
- (Historical Bonsai tuning: `-ub 128` was the quiet sweet spot for llama-server;
  not applicable to Strata, which uses `--tune`.)

## Bonsai (historical)

The previous local model was **Ternary Bonsai 2.5 27B** (a ternary-quantized
qwen3.8-27B derivative) served by llama.cpp from `~/git-repos/Bonsai-demo` on
:8080, context 65024, tools + vision, via the `llamacpp/bonsai-27b` provider.
Eight local agents ran on it (scribe, junior-coder, test-writer, reviewer,
triage, extract, explainer, local-senior).

**Why it was replaced:** on bounded tasks Bonsai performed at frontier level
(page 29/30, debugging 100/100), but its gap was operational — 65k context and
~39 tok/s made long-horizon work unreliable (T03 bare 0/3: context exhaustion,
compaction crashes, iteration loops). Strata Qwen4 matches or beats it on every
task (page 30/30, debugging 98–100/100, extraction 100/100 bare) with 4× the
context and ~2.7× the decode speed. See `model-bench/FINDINGS.md` and
`scoring/matrix.md` for the full comparison.

Old Bonsai launch (kept for reference only): `bonsai` alias →
llama-server `--jinja -b 128 -fa`, `BONSAI_CTX=65000 BONSAI_KV4=1
BONSAI_MMPROJ_CPU=1 BONSAI_SPECULATIVE=0`. Flash attention freed the VRAM that
q4_0 KV at 65k needs; MTP (`BONSAI_SPECULATIVE=1`) crashed on enable
(undiagnosed). The `llamacpp` provider, the bonsai agents, and `local-senior`
have all been removed from this directory.
