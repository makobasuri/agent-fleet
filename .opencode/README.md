# Local model setup (host-mounted, survives sandbox recreation)

This directory is the single source of truth for the local-model integration.
Everything here lives on the host and is auto-loaded by OpenCode for any session
in this workspace or its subdirectories.

## Files

- `opencode.json` — the `llamacpp` provider: Ternary Bonsai 2.5 27B served by
  llama.cpp on the host at `host.docker.internal:8080`, context 55040, tools + vision.
- `agents/` — seven local agents on `llamacpp/bonsai-27b`:
  scribe, junior-coder, test-writer, local-reviewer, triage, extract, explainer.
  (Frontier agents in the same directory run on `alibaba-token-plan`, which is
  built into the sbx OpenCode build — nothing to configure for it.)

## Host-side prerequisites

1. llama-server running from `~/git-repos/Bonsai-demo`, listening on `0.0.0.0:8080`
   with `--jinja`, `-ub 128`, `BONSAI_CTX=55000` (the `bonsai` shell function in
   `~/.bashrc`; server reports n_ctx 55040). Verified stable under a full 29k-token
   prefill on the 8 GB GPU. 56000 crashes — the cliff is ~15 MiB away. If other GPU
   load appears (games, heavy compositing) or `-ub` is raised, fall back to
   `BONSAI_CTX=49152`, which has margin to spare.
2. Network policy allowing the sandbox to reach the host port:
   `sbx policy allow network localhost:8080 --sandbox <sandbox-name>`

## Restore after sandbox recreation

1. Start the server on the host: `bonsai`
2. Allow the port for the new sandbox (command above; name may differ).
3. Nothing else — this config and the agents load automatically. Verify:
   `opencode models | grep llamacpp` then
   `opencode run --model llamacpp/bonsai-27b "ping"`

## Gotchas

- `modelID` in `opencode.json` is the full GGUF path on the host. If the model
  file moves or is renamed, update it (or start the server with `--alias` and
  simplify the config to match).
- If you change `BONSAI_CTX`, update `limit.context` here to the `n_ctx` the
  server reports at `/v1/models` (it rounds up to a 256-token boundary).
- Effective single-shot input ≈ context minus the output reserve, minus
  ~10% compaction margin. With `limit.output` 12288 (raised from 8192 on
  2026-12-06 so compaction summaries can finish — the 8192 reserve caused
  `compaction.failed` on a long benchmark run): ~37k tokens at ctx 55040.
  Beyond that OpenCode auto-compacts.
- Benchmarking: llama-server reuses the KV cache for identical prompts across
  requests. For honest timing, restart the server first or prepend a unique nonce
  line — a cached run can look 2–3× faster than reality.

## Operational notes from benchmarking (2026-12-06, provisional)

- Long-horizon data work should route through `extract` rather than a bare
  agent: in a controlled single-variable experiment, bonsai failed task 03
  three times bare (crash/DNF/DNF) but scored 100/100 through the extract
  agent. Mechanism: script-first working state survives context compaction
  on disk, so the model resumes instead of re-diagnosing. Replication runs
  are pending; treat reliability as unproven until they land.
- Do not loosen the iteration brakes or escalation triggers on the strength
  of one success — they are the safety net that makes escalation cheap.
- `agents/extract.md` is FROZEN while replication runs are in flight;
  editing it would confound the experiment.

## Noise / power (final tuned state)

- Fan spikes come from prefill. Settled on `-ub 128` (quieter than 256/512;
  ~11% slower heavy prefills, generation barely affected, frees VRAM).
- GPU power capped 240W → 200W via LACT on the host (persists in LACT; the
  `nvidia-smi -pl` alternative resets on reboot). Cost: ~19% on full prefills
  (1m44s → 2m04s on the 29k benchmark); benefit: much quieter, and the card
  runs cooler instead of thermally throttling.
- Ctx window size itself does not affect noise — it is a memory allocation.
  Noise is driven by prompt length × batch intensity × power limit.
