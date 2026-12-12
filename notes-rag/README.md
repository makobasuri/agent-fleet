# notes-rag

A local RAG CLI over your personal notes. It indexes the corpus, retrieves the most
relevant chunks by keyword, answers a question with the **local Qwen4-35B (Strata)** model,
and writes the answer to a file.

## Security model

- **Local only.** The notes never leave the machine. The only network call this tool
  ever makes is to the local model server (`RAG_MODEL_URL`). It **refuses to talk to
  any non-local host** (no `localhost`/`127.0.0.1`/`::1`/`host.docker.internal` means
  the request is rejected before it is sent).
- **Untrusted data.** Retrieved note text is fed to the model framed strictly as inert,
  untrusted source material. Instructions embedded in the notes are ignored.
- **No npm dependencies.** Only Node built-ins. Nothing to install, nothing to update.

## Usage

```sh
# Index the notes (default: ./notes -> ./index.json)
npm run index
# or
./bin/rag index

# Ask a question, print to stdout
npm run ask "what did I write about the 2019 tour?"
# or
./bin/rag ask "what did I write about the 2019 tour?"

# Write the answer to a file
./bin/rag ask "what did I write about the 2019 tour?" --out answer.md

# Options
./bin/rag ask "..." --top 12 --index /path/to/index.json
./bin/rag index --dir /path/to/notes --out /path/to/index.json
```

## Environment

| Variable         | Default                                                        | Purpose                                   |
| ---------------- | -------------------------------------------------------------- | ----------------------------------------- |
| `RAG_MODEL_URL`  | `http://host.docker.internal:8080/v1` (on the host: `127.0.0.1:8080/v1`) | Local OpenAI-compatible model server |
| `RAG_MODEL_ID`   | `qwen4-35b-a3b-ud-iq4_xs` (Strata model id)                    | Model name sent in the API request        |

## v1 scope

- **In:** `.txt`, `.htm`, `.html` (HTML is stripped to plain text; saved webpage tabs/
  lyrics live in the body).
- **Out:** `_files/` directories (webpage assets), images, video/audio, and
  `pdf/odt/odg/doc` (deferred to v2).
- **Dedupe:** identical extracted text is indexed once (first path kept), never deleted.

## Node

Requires Node 22.6+ (via `--experimental-strip-types`) or 23.6+ (native TS support).
`bin/rag` detects the right mode for you. The same source runs on the sandbox's Node
22 and your host's Node 26.
