# Factory pipeline — PLAN

**Status:** batches 0–2 **done** (2026-12-13): scaffold, shape-A pilot
(completed SHIP round 0), `factory` orchestrator agent (loads + ping-verified +
runner dry-run verified). Batch 3 (optional probe) pending user call on wall
time. Pilot job archived at `trading-agent/.factory/archive/`.

## Goal

Give the local agent fleet a lightweight, deterministic **pipeline runbook** for
multi-stage coding work: plan → design → implement → gate → review → human approval,
with file-based state, a round cap, and a blocking deterministic gate — adapted to
the **single-slot local Strata server** (sequential only) and the existing agent
fleet **without modifying any agent prompt**.

## Scope / non-goals

- **IN:** `factory` skill (runbook), per-project `.factory/state.json` convention,
  artifact naming, gate/round semantics, pilot plan, optional probe design.
- **OUT (deliberate):**
  - No changes to any agent prompt. The escalation/iteration rails are
    benchmark-verified safety nets (`.opencode/README.md`: "Do not loosen the
    iteration brakes or escalation triggers"). The factory *references* agents;
    it never rewrites them.
  - No cloud agents in the pipeline. `worker`/`coder`/`heavy`/`reviewer` stay
    manual-override escalation targets only.
  - No parallelism. Local agents deny subagents; Strata is `--parallel 1`.
    Stages are strictly sequential.
  - No `job.sh` helper script (P2 below). No auto-merge. No secrets handling
    beyond existing rails.
  - No new model-bench *task*; the value question is answered by a *probe*
    reusing existing tasks (see "Testing the pipeline").

## Verified repo facts (checked 2026-12-13)

- Fleet: 10 local agents on `strata/qwen4-35b-a3b-ud-iq4_xs` (360K ctx,
  single-slot), 8 cloud agents on `alibaba-token-plan`. Local agents that matter
  here: `architect` (#high), `ux-ui`, `local-coder`, `test-writer`,
  `local-reviewer` (#low, read-only). All local agents: `subagent: deny`.
- Chain: `local-coder → local-heavy → architect`; no auto-cloud; architect has a
  mandatory stop/review gate.
- Skills live in `.opencode/skills/<name>/SKILL.md`, frontmatter
  `name` / `description` / `metadata.opencode/autoinvoke: false` (explicitly
  invoked, hidden from auto-load).
- Check commands are **per-project**: trading-agent `npm run check`
  (typecheck+test+doctor, documented as M0 exit gate), fantasy-shop
  `godot --headless res://tests/SmokeTest.tscn`, notes-rag `npm test`,
  schatzsuche `druck/generate_all.py`. Git repos: trading-agent, model-bench
  (workspace repo ignores project dirs).
- `model-bench/runner/run.mjs` spawns `opencode run --model X [--agent Y]
  --format json --auto '<prompt>'` with cwd=run dir, records wall+tokens in
  `run-meta.json`, `--agent` already used for agent-guardrail probes. Task kits
  01–07 have automated checkers + rubrics.
- `local-coder` TDD is a *preference* ("where it fits", skipped for
  exploratory/UI/creative work) — tests cannot be assumed after implement.
- `local-reviewer` checklist item 4 already checks test coverage.

## Decisions

- **D1 — Naming.** Runtime state: `<project>/.factory/state.json` (lowercase
  JSON, machine state). Artifacts: UPPERCASE .md matching workspace convention
  (`PLAN.md`, `DESIGN.md`, `NOTES.md`, `REVIEW.md`, `TESTS.md`). Design docs +
  templates for the workflow itself live in workspace-root `factory/`.
- **D2 — Pipeline stages.** intake → design (conditional) → implement → gate →
  review (with conditional test sub-step) → approval. Stage table in SKILL.md.
- **D3 — `PLAN.md` is the spec.** Reuse architect's existing output contract
  (PLAN.md + batches + milestone gates). No parallel `spec.md`.
- **D4 — Design stage covers UX + UI.** Runs whenever the change has any
  user-facing surface (visual UI *or* flows/IA/accessibility). `ux-ui` owns both
  halves and resolves design ambiguities itself. Trigger: `ui: true` flag set
  by architect at intake.
- **D5 — test-writer is a conditional rework sub-step, not a stage.** Default:
  no test pass (local-coder TDD + gate's existing suite). Triggers: (a)
  `REVIEW.md` flags a coverage gap, (b) a PLAN.md batch explicitly includes
  tests. test-writer writes `TESTS.md`, never touches source, then gate re-runs
  and review re-checks only the new tests. A persistent gap after one pass →
  `needs_human`.
- **D6 — Deterministic gate.** The project's check command, recorded in
  `state.json.gate` at intake (discovered from package.json / Makefile /
  HANDOFF.md; if none found → `blocked`, ask user). Run as pure shell by the
  orchestrating session — no LLM. Red → back to implement, round++. Green →
  review.
- **D7 — Round cap.** `max_rounds: 2`. Every loop back to implement (gate red,
  review fix-first/needs-rework) increments `round`. `round > max_rounds` →
  `status: needs_human` with a summary. Never a silent failure, never infinite.
- **D8 — Human gates.** Two: after intake (user approves PLAN.md — architect's
  existing stop rule) and after review (user decides merge). The pipeline never
  merges or pushes on its own.
- **D9 — Orchestration shape A first (runbook).** The skill is loaded into a
  session that advances one stage per step: it invokes the stage agent as a
  subagent *if the session's agent permits it*, otherwise it tells the user
  which agent to switch to. State lives in `state.json`, so any session can
  resume (DCP-compaction-proof). A dedicated `factory` orchestrator agent
  (shape B) is a **later, optional batch** (see batches), only if manual driving
  proves tedious — it needs a new `subagent: allow` permission and puts
  coordination on the local model's least-proven category.
- **D10 — Concise artifacts.** Each artifact ≤ ~150 lines. Stage N reads only
  artifacts ≤ N (plus the diff at review), never full transcripts. Keeps
  single-slot prefill cost (wall time + fan noise) down.
- **D11 — Escape hatch.** One-file / one-fix tasks: skip the factory, invoke
  `local-coder` directly. The skill says so explicitly; process overhead must
  not exceed task size.
- **D12 — Subagent discipline (when shape B or subagent-permitted sessions
  exist).** One subagent at a time; each gets a self-contained brief (files +
  spec + exit checks) because subagents start fresh; DCP already protects
  subagent reports (`protectedTools: ["subagent"]`). The "delegate when context
  is below half full" idea is implemented as a **judgment rule** ("delegate
  heavy reading / multi-stage work"), not a fill-percentage trigger — agents
  cannot reliably see their own fill % (see `.opencode/DCP.md`: the "Context:
  ~42%" line was model narration, not a real signal). There is no shared context
  pool in OpenCode/Strata: each session gets its own fresh window, and while a
  subagent runs the parent is idle waiting, so the subagent effectively gets the
  whole server slot.
- **D13 — Stack & check conventions live in workspace `AGENTS.md`** (loaded in
  every session, all agents, all work — not just factory runs, and not
  duplicated into the 10 agent prompts). Content: match existing stacks; new
  Node work prefers TypeScript (`tsc --noEmit`) + `node:test`; every project
  gets a `check` script (the factory gate command); eslint + typescript-eslint
  (flat config, minimal ruleset) default for **new** Node projects only, no
  retrofit; never assume a check command exists. The skill's gate section
  points at it when no check script exists (propose creating one, bounded
  task, acceptance `exit 0` on untouched repo). User-approved 2026-12-13;
  notes-rag deliberately left untouched.

## PROVISIONAL decisions (need review)

- **P1 — Shape A vs B timing. RESOLVED 2026-12-13:** user ran the shape-A pilot
  ("workflow is pretty terrible, from a users perspective. this should be
  automated") → **shape B is GO**; `.opencode/agents/factory.md` implemented
  (Batch 2). Shape A remains the documented fallback.
- **P2 — No `job.sh` sole-writer script.** `state.json` is edited directly by
  the orchestrating session (single writer by convention). Breaks if: state
  corruption ever appears. *Pilot evidence: state.json worked cleanly across a
  full job (intake→done).*
- **P3 — Pilot target = trading-agent. RESOLVED:** pilot ran to completion
  (job `trading-agent-20261213-thesis-csv`, SHIP round 0 of 2, archived). The
  "stub modules" assumption was stale — Phase 1 is complete; task re-picked at
  intake (thesis CSV export).
- **P4 — Subagent permission granularity. RESOLVED:** verified against the
  OpenCode V2 permissions docs — the `subagent` resource **is the target agent
  ID**; ordered rules, last match wins. The `factory` agent allows exactly the
  six local pipeline agents and denies `*` first, so cloud agents are
  un-spawnable by config, not just convention.
- **P5 — Probe design (Testing the pipeline below).** n=1 cells; whether a
  pipeline probe is worth its wall time is the user's call after the pilot.
  *Pilot note: the pilot task was too easy to stress the pipeline (gate never
  blocked, review shipped first-pass) — a probe needs harder, multi-batch
  tasks where round-1 failure is plausible, or it only measures overhead.*

## Testing the pipeline (model-bench)

**Question:** does the pipeline bring more value than a bare heavy/build agent —
and when?

**Feasible: yes, as a probe (not a new task), with caveats.**

- The runner already spawns full agent sessions (`opencode run --agent <name>`)
  and records wall+tokens; the agent-guardrail probes (local-coder vs bare,
  local-heavy vs bare) used exactly this. A pipeline probe follows the same
  pattern: **conditions** = `bare` vs `local-coder` vs `factory` (shape B, after
  P1 resolves — shape A is manual and not runner-automatable); **tasks** = reuse
  02-debugging (bounded) and 01-landing-page (open-ended/UI); **metrics** =
  outcome score (existing checkers/rubrics), wall time, reasoning tokens
  (`run-meta.json`), plus pipeline-specific: rework rounds, whether broken code
  reached review (gate blocks), peak context.
- Prompt kits must explicitly invoke the skill ("run through @factory") since
  project skills are hidden from auto-load.
- **Honest caveats:** n=1 per cell (decode noise); the pipeline's value may show
  as *variance reduction* (fewer bad outcomes) which n=1 cannot see; prediction
  is task-shape-dependent — pipeline should win on bounded work (gate prevents
  rework, rounds cap spirals) and may add overhead on open-ended creative work
  (cf. local-coder's 13× over-diligence blowup on T01). If the probe shows
  overhead without quality gain on bounded tasks, the honest conclusion is
  "factory for multi-batch features only" — that is a valid result, not a failure.
- **Verdict:** warrants a documented probe procedure + scorecard columns in
  model-bench, not a new benchmark task. Sequence it after the shape-A pilot
  and only if shape B exists to automate condition 3.

## Batches (ordered, for local-coder)

- **Batch 0 — scaffold (DONE, `ac70500` + `d8a0d8a` + `7220140`).** `factory/PLAN.md`,
  `factory/templates/state.json`, `factory/EXAMPLE.md`,
  `.opencode/skills/factory/SKILL.md`, `.factory/` lines in trading-agent +
  model-bench `.gitignore`. Two skill fixes emerged from the pilot: task-plan
  location rule, artifact-contract-in-brief rule.
- **Batch 1 — shape-A pilot (DONE, job closed).** Trading-agent thesis-CSV task:
  intake → implement (`9bed138`, 4 files, no collateral) → gate GREEN round 0
  (109/109 tests) → review SHIP (2 minor non-blocking notes, logged as
  follow-ups `60fb6c6`) → approval (CSV committed `ab51b47`). Pilot findings:
  ① stale task assumption caught at intake; ② plan-location gap → skill fix;
  ③ artifact-contract gap → skill fix. State archived at
  `trading-agent/.factory/archive/`.
- **Batch 2 — `factory` orchestrator agent (DONE, this commit).**
  `.opencode/agents/factory.md`: local #high; subagent allowlist = six local
  pipeline agents, `*` denied; prompt = drive one stage per step, sole writer of
  `state.json`, self-contained briefs with artifact contracts, runs the gate
  itself, mandatory human gates, escalation routing per the chain, no cloud.
  Skill driving section restructured (shape B default, shape A fallback).
- **Batch 3 — (optional, P5) pipeline probe. KIT BUILT 2026-12-14; REFRAMED +
  EXTENDED 2026-12-14 after empirical review; FULL MATRIX RUN 2026-12-14
  (user-approved, probe1, reps 1, 6 cells, all exit 0 / checker-clean).**
  `model-bench/tasks/08-factory-probe/`: README with the logged
  explanation (user quote, hypotheses H1–H3, metrics, procedure, budget,
  interpretation guidance), `PROMPT.md` (T01 objective + condition-neutral
  project check), `run-probe.mjs` (sequential cell runner + metrics collector).
  Review findings (empirical, 2026-12-14): ① headless factory on a one-file task
  takes the D11 escape hatch → routes to local-coder, no `.factory/` state
  (observed live, ~2 min); ② if it doesn't hatch, mandatory human gates stall it
  at intake (no page → rubric 0); ③ parent-session token counters exclude
  subagent work (verified via `session_v2.parent_id`); ④ the runner's explicit
  `--model` overrides agent pins (factory ran base, not `#high`). Fixes applied:
  08 reframed as **factory-as-router** (escape hatch / intake stall are
  first-class results); runner now sums the **session tree** for tokens
  (`tokensSelf` + `sessionTreeSize` kept); ledger carries all four token
  families; wrapper generalized (`--task 08|09`); full task names accepted by
  the runner (latent wrapper→runner bug caught by smoke). **New: probe 09**
  (`tasks/09-multifile-probe/`) — same Emberfall scope split into three files
  with condition-neutral **pre-granted approvals** (bench mode, logged caveat),
  so the pipeline engages headlessly; smallest form of P5's "multi-batch task"
  recommendation. **SMOKE VERIFIED 2026-12-14:** 09 bare 286 s / factory 626 s,
  both checker-clean; factory ran the full pipeline headlessly (round 0, status
  done, 5 sessions, gate exit 0 from run dir, review SHIP, pre-approval honored
  at both gates); token tree-sum DB-cross-checked. Quirks logged in FINDINGS
  (batch consolidation, state artifacts duplicate-key bug, minute-rounded
  history timestamps). **PROBE1 RESULTS 2026-12-14:** 08 router path confirmed
  (factory 176 s ≈ local-coder 172 s, 5× input-token tax, rubric 29/27/28 —
  parity); 09 pipeline engaged in lightweight mode (templates lookup is
  cwd-relative → architect/ux-ui skipped; 455 s, round 1, rubric 23 vs bare 28 /
  local-coder 25 — H1 refuted on 09); all 09 pages overflow at 320px (1/21/96px)
  and neither gate nor code review caught it → rendering-check recommendation.
  H2 confirmed for tokens, mixed for wall; H3 unproven (pipeline shape
  non-deterministic across runs). Full analysis + scorecards + CDP audit
  artifacts in model-bench FINDINGS.md and results/*/probe1-*.
  Acceptance: results committed to `model-bench/results/`,
  FINDINGS section added, keep/retire/scale recommendation stated. Verify:
  `node runner/report.mjs` shows the new rows. **Gate G3: keep/retire decision.**

## Milestone gates

- **G1 (after Batch 0):** user reviews skill + example. Manual frontier review:
  not warranted (docs-only).
- **G2 (after Batch 1 pilot):** go/no-go on orchestrator agent + probe.
  Frontier review: only if the pilot shows the runbook is confusing or stages
  stall.
- **G3 (after Batch 3 probe):** keep / retire / scale the factory. Frontier
  review: user decides if probe results are ambiguous. **Recommendation
  2026-12-14 (probe1): KEEP for multi-batch/hard tasks (insurance design
  purpose; review loop + round cap functioned), do NOT scale yet, retire as
  small-task default (router path fine, token-only tax). No quality/stability
  advantage demonstrated on T01-scale tasks; pipeline shape non-deterministic.
  Skill fixes **applied 2026-12-14**: template workspace-root resolution +
  pipeline-shape invariance (hard rule 10), mandatory design stage for `ui:true`,
  state write discipline (hard rule 11), GATE_CMD gate discovery, status enum,
  and `factory/scripts/render-check.mjs` in UI gates (verified against probe1
  pages: catches the +96px/+15px overflows, exit 2 without a browser).
  **Verified by probe2 (2026-12-14):** 09 factory ran the full designed pipeline
  for the first time (design stage, clean state.json, render-check 0 at gate,
  SHIP) and scored 28/30 vs probe1's 23 — its +96px overflow and weak-design
  weaknesses both gone. Residual nit: template resolution should also try the
  skill's own base directory (probe2 fell back to the inline schema and logged
  it, per design).
  User decides.**

## Risks + rollback

- **Risk: process overhead on small tasks.** Mitigation: D11 escape hatch.
- **Risk: orchestrator coordination on local model is unproven.** Mitigation:
  shape A first (human in the loop at every transition); shape B optional.
- **Risk: probe burns wall time for an unclear answer.** Mitigation: probe is
  optional (P5), user-approved, n=1 with honest variance caveat.
- **Risk: state file drift/corruption.** Mitigation: single writer by convention;
  history array makes drift visible; P2 revisit if needed.
- **Rollback:** everything is additive. `git revert` the scaffold commit;
  delete `.opencode/skills/factory/` and `factory/`; remove the two `.factory/`
  gitignore lines. No agent, config, or provider file is modified.