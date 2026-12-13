# Factory pipeline — worked example (dry-run trace)

A hypothetical bounded trading-agent task traced end-to-end, showing every
`state.json` transition. **Nothing here has been executed** — it is the pattern
executors copy. Task: *"M3 score module: add CSV export of the scored theses."*

---

## Stage 1 — intake (`architect`)

Session loads `@factory`, creates `trading-agent/.factory/state.json` from the
template, then invokes `architect` with the goal. Architect produces `PLAN.md`
(existing contract: goal, decisions, batches, exit checks) and fills the state:

```jsonc
{
  "id": "trading-agent-20261213-score-csv",
  "project": "trading-agent",
  "stage": "intake",
  "round": 0, "max_rounds": 2, "status": "running",
  "gate": "npm run check",          // discovered from package.json scripts
  "ui": false,                       // no user-facing surface → design skipped
  "artifacts": { "plan": "PLAN.md", "design": null, "notes": null, "review": null, "tests": null },
  "history": [
    { "at": "2026-12-13T10:00Z", "stage": "intake", "status": "running", "note": "job created; gate=npm run check; ui=false" },
    { "at": "2026-12-13T10:20Z", "stage": "intake", "status": "needs_human", "note": "PLAN.md ready; awaiting user approval" }
  ]
}
```

**HUMAN GATE 1 — stop.** Present PLAN.md summary + PROVISIONAL decisions. User:
"approved, proceed." → `status: running`, `stage: design`.

## Stage 2 — design: SKIPPED (`ui: false`)

No user-facing surface → `stage: implement`, history note: `"design skipped (ui=false)"`.

## Stage 3 — implement (`local-coder`, batch 1 of 2)

Brief passed to local-coder: *PLAN.md batch 1 + `src/score/` as reference +
exit check*. local-coder implements, writes `NOTES.md` (what changed, what's
pending, decisions), commits.

```jsonc
"stage": "implement", "status": "running",
"artifacts": { ..., "notes": "NOTES.md" },
"history": [ ..., { "at": "...T10:45Z", "stage": "implement", "status": "running", "note": "batch 1/2 done: CSV serializer + wiring; 1 test added (TDD)" } ]
```

Batch 2 → same pattern, another history note. Exit: both batches done →
`stage: gate`.

## Stage 4 — gate (pure shell, no LLM)

Orchestrating session runs `bash -c "npm run check"` in `trading-agent/`.

- **Round 0 result: RED** (typecheck error in the new module). → `stage:
  implement`, `round: 1`, history: `"gate RED: tsc error src/score/csv.ts:42"`.
  Back to local-coder with the gate output as the brief (smallest change).
- **Round 1 result: GREEN** (exit 0). → history: `"gate GREEN exit 0 (typecheck
  + 6/6 tests + doctor)"`, `stage: review`.

Note what the gate just prevented: a review pass on broken code — the single
biggest saving of this pipeline.

## Stage 5 — review (`local-reviewer`, read-only)

Brief: diff vs HEAD~2 + `PLAN.md` + `NOTES.md`. Reviewer writes `REVIEW.md`:

- Findings in severity order (say: one **minor** — unused import).
- Coverage check: new serializer has a test, CLI path uncovered → **coverage
  gap**.
- Verdict: `fix-first` (minor only, but coverage gap triggers the test sub-step).

**Coverage sub-step (no round increment):** one `test-writer` pass →
`TESTS.md` (tests for the CLI path; source untouched) → gate re-run → GREEN →
reviewer re-checks only the new tests → coverage OK → verdict `ship`.

```jsonc
"stage": "approval", "status": "needs_human", "round": 1,
"artifacts": { ..., "review": "REVIEW.md", "tests": "TESTS.md" },
"history": [ ...,
  { "note": "review: fix-first; coverage gap → test-writer pass (TESTS.md)" },
  { "note": "gate re-run GREEN; re-review: coverage OK; verdict ship" },
  { "stage": "approval", "status": "needs_human", "note": "awaiting user merge decision" } ]
```

**HUMAN GATE 2 — stop.** Present: diff summary, REVIEW.md verdict, round count.
User merges (or requests changes → back to implement, `round: 2` ceiling still
applies).

## Completion

User merges → `status: done`, final history note, optionally move state file to
`.factory/archive/`.

---

### What made this cheap (the point of the pattern)

- Review ran **once** on green code (gate blocked the red round).
- test-writer ran **once**, only because review found a real gap — not as a
  mandatory stage.
- Every stage read ≤ its predecessor's artifacts + the diff — never transcripts.
- Round counter made the budget visible: 1 of 2 used; a third red gate would
  have ended in `needs_human`, not a spiral.