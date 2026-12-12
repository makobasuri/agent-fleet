# Local model setup (host-mounted, survives sandbox recreation)

This directory is the single source of truth for the local-model integration.
Everything here lives on the host and is auto-loaded by OpenCode for any session
in this workspace or its subdirectories.

## Files

- `opencode.json` — two local providers: `llamacpp` (Ternary Bonsai 2.5 27B,
  llama.cpp on the host at `host.docker.internal:8080`, context 65024, tools + vision)
  and `strata` (Qwen4-35B-A3B UD-IQ4_XS, Strata on the host at
  `host.docker.internal:8081`, context 262144 (256K), tools + reasoning). Only one server
  runs at a time (8 GB VRAM) — see [Strata / Qwen4](#strata--qwen4-second-local-model).
- `agents/` — eight local agents on `llamacpp/bonsai-27b`:
  scribe, junior-coder, test-writer, local-reviewer, triage, extract, explainer,
  local-senior (senior/architect fallback for quota-out periods: decomposes work
  into junior-coder-sized tasks with verification gates, parks subtle decisions
  as PROVISIONAL for frontier review).
  (Frontier agents in the same directory run on `alibaba-token-plan`, which is
  built into the sbx OpenCode build — nothing to configure for it.)

## Host-side prerequisites

1. llama-server running from `~/git-repos/Bonsai-demo`, listening on `0.0.0.0:8080`
   with `--jinja`, `-b 128`, `-fa`, `BONSAI_CTX=65000 BONSAI_KV4=1
   BONSAI_MMPROJ_CPU=1 BONSAI_SPECULATIVE=0` (server reports n_ctx 65024).
   Flash attention freed the VRAM that q4_0 KV at 65k needs; without `-fa`,
   even 57k OOMs. Historical note: at f16/q8_0 KV the cliff was ~56000 on the
   8 GB GPU. Operating choice (2026-12-07): no concurrent GPU-heavy apps
   (games, compositing) while the server runs — the 65k margin is
   intentionally thin. If other GPU load must appear, drop BONSAI_CTX
   (e.g. 55000) first.
2. Network policy allowing the sandbox to reach the host port:
   `sbx policy allow network localhost:8080 --sandbox <sandbox-name>`

## Strata / Qwen4 (second local model)

Added 2026-12-11. The `strata` provider serves Qwen4-35B-A3B (UD-IQ4_XS) through
Strata's OpenAI-compatible API on the host at `host.docker.internal:8081`, context
262144 (256K), tools + reasoning (`reasoning_content`). Bonsai stays on `llamacpp`
at :8080. The eight local agents still run on `llamacpp/bonsai-27b` (unchanged).

**One server at a time.** Bonsai (~7.4 GiB VRAM) and Strata Qwen4 (~6 GiB) cannot
both fit the 8 GB card. Switch by stopping one and starting the other; the opencode
model picker lists both (`llamacpp/bonsai-27b`, `strata/qwen4-35b-a3b-ud-iq4_xs`).
Distinct ports mean each provider maps to its own server — a down server gives a
clear connection-refused, not a wrong-model answer.

Host prerequisites for Strata:
1. Launch on **8081** (not 8080, to avoid colliding with Bonsai), single slot, with
   the browsing VRAM reserve:
   ```sh
   strata launch --model ud-iq4_xs --family qwen4-35b-a3b --context 256k \
     --vision cpu --parallel 1 --vram-elastic --vram-reserve-mib 1536 \
     --port 8081 --access local --tune quick
   ```
   Read the startup log: experts must be **resident in RAM** (not SSD-streamed) and
   the engram on SSD. If it falls into low-RAM/SSD-streaming mode, drop to a lighter
   pack (`--model ud-iq3_xxs`, or Compact). `--tune quick` measures settings on this
   machine; `terminal/tools/strata_bench.py` benchmarks.
2. Network policy: `sbx policy allow network localhost:8081 --sandbox my-opencode`
3. Verify: `opencode models | grep strata`, then (with Strata up)
   `opencode run --model strata/qwen4-35b-a3b-ud-iq4_xs "ping"`.

Notes:
- The Strata-generated `compaction.buffer` (60548) was deliberately **omitted** — it
  is tuned for 128K and would break Bonsai's 65K compaction. No top-level default
  `model` is set, so neither provider is forced; pick per session.
- Bonsai MTP (`BONSAI_SPECULATIVE=1`) **crashes on enable** on this box (undiagnosed)
  — keep it 0. Strata's MTP sidecar is separate and on by default.
- `--vram-elastic` hands VRAM to the browser live while serving:
  `POST /v1/vram {"reserve_mib":1536}` (reclaim full speed with `{"reserve_mib":0}`).
- For host-side opencode (not the sandbox), use `127.0.0.1:8081` instead of
  `host.docker.internal:8081`.

## Restore after sandbox recreation

1. Start the server on the host: `bonsai`
2. Allow the port for the new sandbox (command above; name may differ).
3. Nothing else — this config and the agents load automatically. Verify:
   `opencode models | grep llamacpp` then
   `opencode run --model llamacpp/bonsai-27b "ping"`
   For Qwen4 instead: start Strata on :8081 and allow `localhost:8081` (see above).

## Gotchas

- `modelID` in `opencode.json` is the full GGUF path on the host. If the model
  file moves or is renamed, update it (or start the server with `--alias` and
  simplify the config to match).
- If you change `BONSAI_CTX`, update `limit.context` here to the `n_ctx` the
  server reports at `/v1/models` (it rounds up to a 256-token boundary).
- Effective single-shot input ≈ context minus the output reserve, minus
  ~10% compaction margin. With `limit.output` 12288 (raised from 8192 on
  2026-12-06 so compaction summaries can finish — the 8192 reserve caused
  `compaction.failed` on a long benchmark run): ~46k tokens at ctx 65024
  (~37k at the old 55040). Beyond that OpenCode auto-compacts.
- Benchmarking: llama-server reuses the KV cache for identical prompts across
  requests. For honest timing, restart the server first or prepend a unique nonce
  line — a cached run can look 2–3× faster than reality.

## Operational notes from benchmarking (2026-12-06/07)

- Long-horizon data work: the `extract` agent's guardrails raised bonsai's
  T03 ceiling from "never correct bare" (0/3) to perfect solves — but
  reliability is budget-bound: at 55k guarded 1/3 perfect; at 65k (via -fa)
  zero crashes, 2/3 perfect deliverables, only 1/3 self-terminated inside
  30 min. Mechanism that works: script-first working state survives
  compaction on disk. **Routing: keep cloud escalation as the default for
  long-horizon tasks; local-with-guardrails suits batch-tolerant work with
  generous time budgets (45-60 min) or retry semantics.** Remaining lever:
  MTP decode speed (crashes on enable — undiagnosed).
- Do not loosen the iteration brakes or escalation triggers — they are the
  safety net that makes escalation cheap.
- Roster update (2026-12-07, from model-bench findings): added `worker`
  (qwen3.6-flash) as the first cloud escalation target for bounded work —
  it scored 100/100 on both hard benchmark tasks at ~1/9 max-tier price.
  Local agents (extract, junior-coder, test-writer) now escalate to `worker`
  for bounded continuation; `coder`/`heavy` stay for subtle or design-heavy
  work. Also evidence-backed prompt edits: reviewer gained a scope-discipline
  check (both max models made the same gratuitous helper rewrite), coder
  gained 320px/JS-off/reduced-motion checks (recurring Qwen-family blind
  spot), extract gained early time-budget escalation (even perfect guarded
  runs can exceed a 30-min budget).
- Failure modes to watch at 55k ctx: compaction summaries exceeding the
  output reserve (crash), and wall-clock budgets (the one perfect guarded
  run took 27.6 min of a 30-min cap).

## Noise / power (final tuned state)

- Fan spikes come from prefill. Settled on `-ub 128` (quieter than 256/512;
  ~11% slower heavy prefills, generation barely affected, frees VRAM).
- GPU power capped 240W → 200W via LACT on the host (persists in LACT; the
  `nvidia-smi -pl` alternative resets on reboot). Cost: ~19% on full prefills
  (1m44s → 2m04s on the 29k benchmark); benefit: much quieter, and the card
  runs cooler instead of thermally throttling.
- Ctx window size itself does not affect noise — it is a memory allocation.
  Noise is driven by prompt length × batch intensity × power limit.
