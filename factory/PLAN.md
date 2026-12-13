# Factory pipeline — PLAN

**Status:** approved-in-principle (user: "fold it in, then write the PLAN and scaffold").
Scaffold committed; implementation batches below await user go.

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

- **P1 — Shape A vs B timing.** Scaffold ships shape A (runbook). Shape B
  (`factory` orchestrator agent, local #high, `subagent: allow`) only after a
  successful shape-A pilot. Breaks if: manual driving is so tedious the user
  skips stages. Reviewer question: after the pilot, is automation worth a new
  permission + coordination risk?
- **P2 — No `job.sh` sole-writer script.** `state.json` is edited directly by
  the orchestrating session (single writer by convention). Breaks if: state
  corruption ever appears. Reviewer question: revisit after pilot.
- **P3 — Pilot target = trading-agent.** It has a documented gate
  (`npm run check`), is a git repo, and has stub modules (fetch/score/…) needing
  bounded work. Breaks if: no suitable bounded task exists when the pilot runs.
- **P4 — Subagent permission granularity.** Whether `subagent: allow` can be
  whitelisted to specific agent ids via the resource pattern (vs all-or-nothing)
  is **unverified** — check OpenCode config schema before relying on it for
  shape B.
- **P5 — Probe design (Testing the pipeline below).** n=1 cells; whether a
  pipeline probe is worth its wall time is the user's call after the pilot.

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

- **Batch 0 — scaffold (this commit).** `factory/PLAN.md`,
  `factory/templates/state.json`, `factory/EXAMPLE.md`,
  `.opencode/skills/factory/SKILL.md`, `.factory/` lines in trading-agent +
  model-bench `.gitignore`. Acceptance: state.json template parses; skill
  frontmatter matches convention; no agent file touched. Verify:
  `node -e "JSON.parse(require('fs').readFileSync('factory/templates/state.json','utf8')); console.log('ok')"`
  + user review of skill/example. **Gate G1.**
- **Batch 1 — shape-A pilot (needs user go).** Run one bounded trading-agent
  task (e.g. a stub module exit check) end-to-end through the runbook: intake →
  implement → gate → review → approval. Acceptance: `state.json` transitions
  recorded with history entries; gate actually executed with evidence (exit
  code); `REVIEW.md` has a verdict; user approves merge. Verify:
  `cat trading-agent/.factory/state.json` + `git -C trading-agent log --oneline -5`.
  **Gate G2: go/no-go on shape B + probe.**
- **Batch 2 — (optional, P1) `factory` orchestrator agent.** New
  `.opencode/agents/factory.md`: local #high, `subagent: allow` (granularity per
  P4), prompt = "load @factory, drive one stage per step, one subagent at a time
  with self-contained briefs, respect human gates". Acceptance: agent loads;
  dry-run works. Verify:
  `cd model-bench && node runner/run.mjs --task 02 --agent factory --dry-run`.
- **Batch 3 — (optional, P5) pipeline probe.** Add probe procedure to
  model-bench (conditions/tasks/metrics above), run after user approves wall
  time. Acceptance: results committed to `model-bench/results/`, FINDINGS
  section added, keep/retire/scale recommendation stated. Verify:
  `node runner/report.mjs` shows the new rows. **Gate G3: keep/retire decision.**

## Milestone gates

- **G1 (after Batch 0):** user reviews skill + example. Manual frontier review:
  not warranted (docs-only).
- **G2 (after Batch 1 pilot):** go/no-go on orchestrator agent + probe.
  Frontier review: only if the pilot shows the runbook is confusing or stages
  stall.
- **G3 (after Batch 3 probe):** keep / retire / scale the factory. Frontier
  review: user decides if probe results are ambiguous.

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