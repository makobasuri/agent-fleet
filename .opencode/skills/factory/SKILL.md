---
name: Factory Pipeline
description: Sequential pipeline runbook for multi-stage coding work on the local fleet — intake/plan, design (UX+UI), implement, deterministic gate, review, human approval. File-based state (.factory/state.json), round cap, blocking gate. Use for multi-batch features and multi-stage work; skip for one-file fixes (invoke local-coder directly). Load explicitly.
metadata:
  opencode/autoinvoke: false
---

# Factory pipeline

A deterministic runbook that separates **workflow orchestration** (this file +
`state.json`) from **worker roles** (the existing agents, unchanged). Adapted to
the single-slot local Strata server: strictly sequential, no parallel subagents,
concise artifacts, free deterministic gates before any review pass.

Design rationale: `factory/PLAN.md` (workspace root). Worked example:
`factory/EXAMPLE.md`.

## When to use / escape hatch

Use when the work is a **multi-batch feature or multi-stage job** (plan exists
or is needed, several files, a gate command exists). **Skip the factory for
one-file / one-fix tasks** — invoke `local-coder` directly. Process overhead
must not exceed task size.

## Hard rules

1. **Sequential only.** One stage at a time. Never spawn parallel subagents
   (local agents deny subagents; Strata is `--parallel 1`).
2. **`state.json` is the single source of truth.** Stage, round, status live in
   `<project>/.factory/state.json`, never in prose. The orchestrating session is
   the sole writer. Update it after every stage and every transition.
3. **Artifacts are concise:** each ≤ ~150 lines. Stage N reads only artifacts ≤ N
   (plus the diff at review) — never full transcripts.
4. **The gate is pure shell, no LLM.** Review never runs on red.
5. **Round cap:** `max_rounds: 2`. Every loop back to implement increments
   `round`; `round > max_rounds` → `status: needs_human` with a summary.
6. **Human gates are mandatory:** after intake (user approves the plan) and
   after review (user decides the merge). Never merge or push automatically.
7. **Agent rails stay.** Escalation up the chain (`local-coder → local-heavy →
   architect`), iteration brakes, no-auto-cloud — all remain in the agents' own
   prompts. The factory tracks rounds; agents track their own judgment. Never
   edit an agent prompt from this skill.
8. **Subagents:** one at a time (single-slot server), each with a self-contained
   brief (files + spec + **artifact contract** + exit checks) — subagents start
   fresh. The `factory` agent's subagent permission allows exactly the six local
   pipeline agents (architect, ux-ui, local-coder, local-heavy, test-writer,
   local-reviewer) and denies everything else — cloud spawning is impossible by
   config. DCP protects subagent reports (`protectedTools: ["subagent"]`).
9. Never print, log, or commit secrets (`.env`, keys, tokens). Match project
   git conventions; commit verified work per project; never push unless asked.
10. **Pipeline shape is invariant.** Templates only seed `state.json` — a missing
    template file never changes which stages run. Resolve templates from the
    **workspace root** (walk up from cwd until you find `factory/templates/`);
    if truly absent, create `state.json` from the State schema below and note the
    deviation in history. `ui: true` → the **design stage is mandatory**; "the
    task is well-specified" is not a reason to skip it — the design contract is
    what review checks against. Skipping design requires explicit user approval
    recorded in history.
11. **State write discipline.** The sole writer updates `state.json` **in place**
    — never re-merge the template into a live state file, and never emit duplicate
    JSON keys (duplicates silently null out earlier artifact references after
    parsing). After every write, parse it back:
    `node -e "JSON.parse(require('fs').readFileSync('.factory/state.json','utf8'))"`.
    `status` is strictly `pending|running|blocked|needs_human|done` — verdicts
    (`ship`, `green`, `complete`, `finished`) are not statuses; put them in
    `note`/`evidence`. History timestamps are real (`date -u +%Y-%m-%dT%H:%M:%SZ`),
    never rounded estimates.

## Stages

| # | Stage | Actor | Input | Output | Exit condition |
|---|-------|-------|-------|--------|----------------|
| 1 | **intake** | `architect` | goal + repo | `PLAN.md` (with batches); `state.json` created from template with `gate` + `ui` filled | user approves PLAN.md |
| 2 | **design** *(mandatory when `ui: true`)* | `ux-ui` | `PLAN.md` | `DESIGN.md` + reference markup | design ambiguities resolved; user can see the contract |
| 3 | **implement** | `local-coder`, one batch at a time | `PLAN.md` batch list (+ `DESIGN.md` if present) | `NOTES.md` (what changed / pending / decisions), commits | batch done, self-checked |
| 4 | **gate** | shell (orchestrating session runs it) | — | exit code recorded in `state.json.history` | exit 0 → rendering check (if `ui: true`) → review; non-zero → implement, `round++` |
| 5 | **review** | `local-reviewer` | diff vs `PLAN.md` + `NOTES.md` | `REVIEW.md`: findings + coverage check + verdict `ship` / `fix-first` / `needs-rework` | see loop below |
| 6 | **approval** | human | `REVIEW.md` | merge decision | user merges, or requests changes |

### Task plan location

If the project already has a root `PLAN.md` (the project spec), the factory
task plan goes to **`.factory/PLAN.md`** and references the project spec —
never overwrite the root spec. Fresh projects: root `PLAN.md` is fine.

### Gate command (set at intake)

Discovery order:

1. **`GATE_CMD` environment variable, if set** — bench harnesses and callers
   inject it; use it verbatim, it overrides project discovery.
2. The project's `package.json` scripts / `Makefile` / `HANDOFF.md`
   (e.g. trading-agent: `npm run check`).

Record verbatim in `state.json.gate`. "Project root" means the **task working
directory** — where the deliverable lives and the command's relative paths
(`.` etc.) must resolve — not necessarily the git root. If no gate can be
discovered → follow the workspace `AGENTS.md` "Stack & check conventions":
propose creating a `check` script (bounded task; acceptance is `exit 0` on the
untouched repo), record it in `state.json.gate` once it exists, then proceed;
until then `status: blocked`. Run it with `bash -c "<gate>"` from the project
root; capture exit code + tail of output in `state.json.history`.

### Rendering check (mandatory when `ui: true`)

Static checkers cannot see rendered layout — probe1 proved a gate-green,
review-SHIP page can still overflow 96px at 320px. After the gate is green and
before review, run:

```
node <workspace-root>/factory/scripts/render-check.mjs .
```

(from the project root; widths default to 320,1280). Exit 1 (overflow > 1px or
page errors) counts as **gate red** → back to implement, `round++`. Exit 2 (no
headless browser available) → record the warning in history and proceed; the
static gate still applies. Never skip this silently when a browser is available.

### Review loop (stage 5)

- Verdict **ship** + no coverage gap → stage 6 (approval).
- **Coverage gap** (changed behavior untested) → one `test-writer` pass:
  writes `TESTS.md`, never modifies source; then re-run the **gate**; then
  reviewer re-checks only the new tests. Gap persists after one pass →
  `needs_human`. (This sub-step does not increment `round`.)
- Verdict **fix-first** / **needs-rework** → back to implement, `round++`.
- `round > max_rounds` → `status: needs_human` + summary of what failed each round.

## State schema (`.factory/state.json`)

```jsonc
{
  "id": "<project>-<yyyymmdd>-<slug>",   // traceability
  "project": "<project dir name>",
  "stage": "intake|design|implement|gate|review|approval",
  "round": 0,                            // increments on every loop back to implement
  "max_rounds": 2,
  "status": "pending|running|blocked|needs_human|done",
  "gate": "<shell command>",            // set at intake
  "ui": false,                          // set at intake: any user-facing surface?
  "artifacts": {
    "plan": null, "design": null, "notes": null, "review": null, "tests": null
  },                                    // paths, filled as produced
  "history": []                         // [{at, stage, status, note}] appended on every transition
}
```

One active job per project. On completion (`status: done`), optionally move the
file to `.factory/archive/`. Add `.factory/` to the project's `.gitignore`
before the first run (trading-agent + model-bench already have it).

## Driving the pipeline

**Shape B (default): the `factory` agent.** The user invokes `factory` as the
session agent; it loads this skill and drives every stage — spawning the six
local pipeline agents (architect, ux-ui, local-coder, local-heavy, test-writer,
local-reviewer; its subagent permission allows exactly these and nothing else)
one at a time with self-contained briefs, running the gate itself, and acting as
sole writer of `state.json`. Human gates stop it.

**Shape A (fallback): manual runbook.** In a session whose agent denies
subagents: advance one stage per step — tell the user which agent to switch to,
with a self-contained brief (goal, files to read, **artifact contract** — which
files the stage must produce, e.g. implement → `NOTES.md`; exit condition,
verification command). When the stage returns, update `state.json` + `history`,
check the exit condition, then proceed — or stop at a human gate.

Either shape:

- Create `.factory/state.json` from `factory/templates/state.json` at intake
  (resolve the template from the **workspace root**, not cwd — see hard rule 10;
  fallback: the State schema above); set `id`, `project`, `gate`, `ui`.
- After any interruption (compaction, new session): **re-read `state.json` and
  the artifacts, resume the current stage — never restart from scratch.**
- At `needs_human` or `blocked`: stop, present the summary, wait for the user.