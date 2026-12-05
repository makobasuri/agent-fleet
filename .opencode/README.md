# Local model setup (host-mounted, survives sandbox recreation)

This directory is the single source of truth for the local-model integration.
Everything here lives on the host and is auto-loaded by OpenCode for any session
in this workspace or its subdirectories.

## Files

- `opencode.json` — the `llamacpp` provider: Ternary Bonsai 2.5 27B served by
  llama.cpp on the host at `host.docker.internal:8080`, context 40960, tools + vision.
- `agents/` — seven local agents on `llamacpp/bonsai-27b`:
  scribe, junior-coder, test-writer, local-reviewer, triage, extract, explainer.
  (Frontier agents in the same directory run on `alibaba-token-plan`, which is
  built into the sbx OpenCode build — nothing to configure for it.)

## Host-side prerequisites

1. llama-server running from `~/git-repos/Bonsai-demo`, listening on `0.0.0.0:8080`
   with `--jinja`, `BONSAI_CTX=40960` (the `bonsai` shell function in `~/.bashrc`).
   40960 is the stable maximum on the 8 GB GPU; 45k+ crashes under load.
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
- Effective single-shot input ≈ context minus the 8192 output reserve, minus
  ~10% compaction margin (~26–28k tokens). Beyond that OpenCode auto-compacts.

## Noise / power

- Fan spikes come from prefill. `-ub 256` in the server invoke softens them
  (drop to `-ub 128` for quieter still; slower long-prompt processing, barely
  affects generation, frees VRAM).
- Hard cap, host-side: `sudo nvidia-smi -pl <watts>` (check allowed range with
  `nvidia-smi -q -d POWER`). Resets on reboot; persist via startup script if desired.
