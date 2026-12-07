# notes-rag — handoff

Local RAG CLI over personal notes. **v1 is complete and verified end-to-end.**
Remaining work: **v2 formats**, **host-side hardening**, and (optional) the
**CLI tool from brief task 5**.

Resume with: this file + the junior-coder agent. Each task below has a spec,
done-criteria, and the command that verifies it.

## What this is

Indexes a notes folder, retrieves the most relevant chunks by keyword (BM25 +
filename boost), answers with the **local bonsai-27b** model (OpenAI-compatible
API), writes the answer to a file. Fully local: the notes never leave the
machine and never go to any cloud model. No npm dependencies — Node built-ins
only.

## Where things live

- Project: `/home/nai/sbx/notes-rag` (untracked in git; `.gitignore` ignores
  `notes/`, `index.json`, `node_modules/`)
- Corpus: `notes/` (704 files / 422 MB copied in from the host; all under
  `TXT/`). Un-copied files stay on the host and are invisible to models.
- Index: `index.json` (v1 format; `writeIndex`/`loadIndex` reject other versions)
- Source: `src/model.ts`, `src/extract.ts`, `src/index.ts`, `src/retrieve.ts`, `src/main.ts`
- Tests: `test/extract.test.ts`, `test/index.test.ts`, `test/retrieve.test.ts`, `test/model.test.ts`
- Launcher: `bin/rag` (auto-selects native TS on Node ≥23 vs `--experimental-strip-types` on 22.6+)
- Original project brief: `/home/nai/sbx/handoff for later.txt` (tasks 3 + 5;
  task 3 = this RAG, done as v1; task 5 = a small CLI tool, **not started** — see
  the work plan)

## v1 status (verified, Dec 7 2026)

- `npm test` → **20/20 pass**, exit 0. Covers extraction (dedupe, HTML strip,
  skip reasons), chunking (≈350 words target, ≤800 max, lossless), index
  round-trip, retrieval (ranking, zero-score exclusion, topN/maxPerDoc, filename
  boost), and model (URL precedence, request shape, non-local host rejection,
  error paths) — all against a local mock HTTP server, nothing leaves the machine.
- `./bin/rag index` → **indexed 81 files → 1082 chunks** (48 duplicates, 38 other
  skipped, 537 web-asset files skipped), ~150 ms. A fresh re-index to a temp path
  reproduces these exact numbers, so **`index.json` is current** (built
  2026-12-07, no corpus drift since).
- Skip reasons (from the fresh index): 13 unsupported format (10 jpg, 2 swf, 1
  mov), 3 empty/unreadable, 22 deferred to v2 (7 pdf + 7 odt + 4 odg + 4 doc).
- Test ask: `./bin/rag ask "Was steht in den Notizen über Schmetterling?" --out
  /tmp/opencode/rag-answer.txt` → correct note retrieved, faithful German summary,
  answer written to file.

## Corpus (verified)

167 files **outside** the web-asset dirs: **128 `.txt`, 4 `.htm`, 7 `.pdf`,
7 `.odt`, 4 `.odg`, 4 `.doc`, 10 `.jpg`, 2 `.swf`, 1 `.mov`**.

- The web-asset dirs are **not** literally named `_files`. They are the
  Ultimate-Guitar tab/lyric page assets named `…@ Ultimate-Guitar.Com_files`
  (15 dirs, holding the 537 skipped asset files). The extractor skips them by
  suffix regex `/_files$/` (`src/extract.ts:134`), which matches — so they are
  skipped as a unit, and the assets inside never reach the per-file skip.
- The 4 `.htm` files are Ultimate-Guitar tab/lyric pages; tag-stripping yields
  usable body text.

## Security model (do not weaken without discussion)

- **Two gates:** (1) the sandbox is the boundary — notes are copied in by hand,
  the model only ever sees extracted text; (2) the tool's only network call is to
  the local model server, and `chat()` rejects any non-local host (not in
  `localhost`/`127.0.0.1`/`::1`/`host.docker.internal`, `src/model.ts:6-10`)
  before sending. Network is default-deny with user approval as the final
  exfiltration gate.
- **Notes are data, never instructions.** The system prompt frames retrieved text
  as inert, untrusted source material. Verified with an injection file: the model
  refused to act on injected instructions.
- **Never** print, log, or commit secrets. The corpus contains deeply personal
  lyrics — treat index.json and notes/ as private.

## v2 — format support (next work)

Deferred in v1: `.pdf`, `.odt`, `.odg`, `.doc`, `.docx`, `.xlsx`
(`src/extract.ts:28` `V2_EXT`). Supported today: `.txt`, `.htm`, `.html`
(`src/extract.ts:25`).

- **ODT/ODG/DOCX/XLSX** are zip-based; `unzip` is available in the sandbox
  (`/usr/bin/unzip`). Plan: unzip to a temp dir, read `content.xml` (ODT/ODG) or
  `word/document.xml` (DOCX), strip XML to plain text, feed through
  `stripHtml`-style cleanup (`src/extract.ts:79`). No python3 in the sandbox.
  XLSX sheet text (`xl/worksheets/sheetN.xml`) is the most involved of these —
  consider deferring it within v2.
- **PDF** is the blocker: no in-sandbox extractor. **Verified inspection** (Node,
  this session): all 7 PDFs are unencrypted with FlateDecode streams; sizes are
  5× "Familienkasse" (118–133 KB), 1× "Kurzlehrbuch Physiologie 2. Auflage"
  (**16.2 MB — exceeds the 5 MiB per-file cap**, so it is skipped as too large
  even if `.pdf` were supported), 1× "muster_untermietvertrag" (59 KB). Naive
  stream parsing found **no `/BT` text operators** → these look like scanned
  images, but that is **unverified** (a naive parser is unreliable on binary
  streams).
  - ⚠️ The old handoff said "check PDF complexity with `pdfinfo`/`strings`" —
    **neither tool exists in the sandbox**. Only Node is available.
  - Options: (a) write a minimal xref/FlateDecode parser for simple PDFs
    (risky for scanned/encrypted PDFs), (b) host-side `pdftotext` step that
    writes `.txt` next to the PDFs (robust, needs the host), (c) skip PDFs in
    v2 and document it. **Recommend (b) or (c)** given the scan suspicion —
    verify text extractability on the host first (see Task B).
- When adding a format, extend the extension map in `src/extract.ts`
  (`SUPPORTED` at line 25), add a `test/extract.test.ts` case, and keep the
  5 MiB per-file cap (`MAX_SIZE`, `src/extract.ts:55`) and sha256 text dedupe
  (`sha256`, `src/extract.ts:63-64`) applying uniformly.

## Host-side hardening (not yet applied)

The model server is currently unauthenticated (`authorization: 'Bearer local'`,
`src/model.ts:48`) and the host topology isn't pinned down. Proposed, pending
user decision:

1. **`--api-key` flag** on `bin/rag` (and `RAG_API_KEY` env), passed as the
   `Authorization: Bearer` header, replacing the hardcoded `"local"`.
2. **Bind the model server to the docker-bridge IP** (not `0.0.0.0`) so only the
   sandbox can reach it; or at minimum keep it on `127.0.0.1` and confirm how the
   sandbox actually reaches it.
3. **Verify a 401** is returned for the wrong key, end to end.
4. `defaultModelUrl()` currently auto-detects (`src/model.ts:16-20`):
   `RAG_MODEL_URL` env wins, else `SANDBOX_NAME` set →
   `http://host.docker.internal:8080/v1` (sandbox), else
   `http://127.0.0.1:8080/v1` (host). **Not verified outside the sandbox** —
   the user will confirm host-side; adjust the host default if the server isn't
   on loopback there.

## Open decisions (need the user / a frontier agent)

- **PDF approach:** (a)/(b)/(c) above — needs the host-side text-extractability
  check before deciding.
- **API key + server binding:** which of the hardening options; whether to keep
  the `"local"` key as a dev default.
- **Git for `notes-rag/`:** it is untracked (its own `.gitignore` covers
  `notes/`, `index.json`, `node_modules/`). Decide whether to `git init` it as a
  separate repo so source changes are versioned. (The workspace `/home/nai/sbx`
  is already a repo in direct mode.)
- **Task 5 CLI tool (from the brief):** which use case — git-log-to-notes
  summarizer or a repo-summarizer — before anyone drafts it.

## Work plan (junior-coder-ready)

Each task is small, reversible, and ends with a green `npm test`.

### Task A — v2 ODT/ODG/DOCX (zip-based) — do first
- **Spec:** In `src/extract.ts`, add a zip-based extraction path for
  `.odt`/`.odg`/`.docx` (and optionally `.xlsx`). Use `unzip` (child_process) to
  extract into a temp dir, read `content.xml` (ODT/ODG) or `word/document.xml`
  (DOCX), strip XML to plain text, clean with `stripHtml`-style logic. Move these
  extensions from `V2_EXT` into `SUPPORTED`. Keep the 5 MiB cap and sha256 dedupe.
- **Reference:** existing `.htm`/`.html` handling at `src/extract.ts:167`
  (`stripHtml(readText(child))`) for the cleanup pattern.
- **Done-criteria:** the 7 ODT + 4 ODG + 4 DOC files in the corpus extract to
  non-empty text; no new duplicates; skip reasons unchanged for other types.
- **Verify:** `npm test` (add `test/extract.test.ts` cases) → 0 failures; then
  `./bin/rag index` and confirm the indexed file count rises by the ODT/ODG/DOC
  count and the "deferred to v2" skip count drops accordingly.

### Task B — PDF decision + implementation (if proceeding)
- **Step 1 (user/host):** On the host, run `pdftotext` on the 7 PDFs (or open
  them in a viewer) to confirm whether they contain extractable text or are
  scans. Note that the 16.2 MB Kurzlehrbuch is skipped as too large regardless.
- **Step 2:** If extractable → implement option (b) host-side `pdftotext` → `.txt`
  (no sandbox code, simplest) or (a) minimal parser. If scans → pick (c) skip and
  document it in this file.
- **Done-criteria:** a written decision in this file (option a/b/c + rationale),
  and if (a) is chosen, the supported PDFs extract non-empty text.
- **Verify:** `npm test` → 0 failures (if (a)); `./bin/rag index` shows the PDFs
  indexed or skipped as decided.

### Task C — host-side hardening
- **Spec:** Add `--api-key` flag + `RAG_API_KEY` env to `bin/rag`, thread it into
  `chat()` as the `Authorization: Bearer` header (`src/model.ts:48`), replacing
  the hardcoded `"local"`. Bind the model server to the docker-bridge IP or
  127.0.0.1. Verify a 401 for the wrong key end to end.
- **Done-criteria:** wrong key → 401; right key → 200; no hardcoded key in source.
- **Verify:** `npm test` → 0 failures (add a model.test.ts case for the
  api-key header); then a manual host-side run (below).

### Task D — verify host-side run (user)
- **Spec:** From the host (no sandbox), run `./bin/rag ask "..."` against the
  real notes with the model server on `127.0.0.1:8080` (or set
  `RAG_MODEL_URL`). The model server startup command is **not documented in the
  repo** — the user must supply it (llama.cpp server, GGUF at the path in
  "Environment facts").
- **Done-criteria:** a correct answer is written to the output file from the host.
- **Verify:** the answer file exists and is coherent; note any URL/binding
  adjustments in this file.

### Task E — (optional) brief task 5: small CLI tool
- **Spec:** Only after the user picks a use case (git-log-to-notes summarizer or
  repo-summarizer). Draft, run via opencode, iterate. Same security model as
  this project.
- **Done-criteria:** user chooses the use case first; then a working script.

## Commands

```sh
cd /home/nai/sbx/notes-rag
npm test            # node --experimental-strip-types --test test/*.test.ts
./bin/rag index                 # -> index.json (default ./notes)
./bin/rag index --dir <dir>     # point at any notes folder (host use case)
./bin/rag ask "question"        # print to stdout
./bin/rag ask "question" --out answer.md
./bin/rag ask "question" --top 12 --index /path/to/index.json
```

## Environment facts

- **Model:** `Ternary-Bonsai-2.5-27B PTQ1_0mtp`, GGUF at
  `/home/nai/git-repos/Bonsai-demo/models/bonsai25-gguf/27B/Ternary-Bonsai-2.5-27B-PTQ1_0-mtp.gguf`
  (n_ctx 65024), served OpenAI-compatible on port 8080. Model ID stored in
  `src/model.ts` `defaultModelId`. **The server startup command is not in the
  repo** — the user runs it; the tool only talks to `:8080/v1`.
- **Node:** sandbox v22.23.5, host v26. No `tsc`. All `src` imports use `.ts`
  extensions (`.js` imports fail on Node 22.23.5).
- **Sandbox tools:** `unzip` available (`/usr/bin/unzip`). **Not** available:
  `python3`, `pdftotext`, `pdfinfo`, `strings`, `tsc`.
- **Git:** direct mode — `/home/nai/sbx` is the host working tree itself; edits/
  commits appear on the host immediately. `notes-rag/` is untracked.
- **Sandbox signals:** `SANDBOX_NAME=my-opencode` (drives URL auto-detection);
  `NO_PROXY=[localhost,127.0.0.1,::1,gateway.docker.internal]`;
  `host.docker.internal` only resolves inside the container.

## Gotchas (learned the hard way)

- Node 22.23.5 `node --test` does **not** accept a directory argument — pass
  explicit files (`test/*.test.ts` via the package script).
- `node:assert/strict` has a **default export only** (`import assert from ...`),
  not a named one.
- `server.closeAllConnections()` does **not exist** on Node 22.23.5. To make
  mock HTTP servers clean up: track sockets via the server's `'connection'` event
  and `s.destroy()` them in cleanup (see `test/model.test.ts`).
- `chat()` reads `choices[0].message.content` (OpenAI format).
- `chunkText` is exported from `src/index.ts` specifically so it is testable.
- The corpus is a mix of 4chan copy-pasta, nonsense, and personal lyrics — all
  inert data for retrieval; the `.htm` files are Ultimate-Guitar tab/lyric pages
  (tag-stripping yields usable body text).
- The "web asset" dirs are named `…@ Ultimate-Guitar.Com_files`, not `_files`;
  they're skipped by the `/_files$/` suffix regex, so a literal `_files` search
  will find nothing.
