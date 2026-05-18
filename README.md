# Dora

Interactive codebase exploration. Index a repo, browse it as a zoomable C4 map, and step through real call paths with LLM narration grounded in actual source spans (not free-form RAG).

Status: **v0.1 preview**. Python / TypeScript / JavaScript / Go. Local-first — everything but optional LLM narration stays on your machine.

## Why

You shipped (or inherited) a codebase faster than you can read it. Existing tools either visualize structure without explanation (Sourcetrail, CodeSee), generate one-shot tutorials with no interactivity (PocketFlow), or answer questions via RAG that hallucinates (Cody, Greptile). Dora combines a deterministic graph (tree-sitter + LSP + PageRank-ranked symbols) with LLM narration constrained to that graph, so explanations are accurate by construction.

## Quickstart

Requirements: Node ≥ 24, pnpm 10, a git repo to point at. For an LLM provider: either the `claude` CLI logged into a Claude subscription, or a local Ollama at `http://localhost:11434`.

```bash
git clone <this-repo> dora && cd dora
pnpm install
pnpm -r build

# Sanity-check LSP servers, providers, and the embed model.
node cli/dist/index.js doctor

# Index a target repo (writes <repo>/.dora/index.db).
node cli/dist/index.js index /path/to/your/repo

# Start the local server + open the UI.
node cli/dist/index.js serve -C /path/to/your/repo
```

First `dora index` run prompts to download the default embedding model (`jina-embeddings-v2-base-code`, ~322 MB) into `~/.dora/models/`. Pass `--embed-model-path` to use a pre-fetched file, or `--no-embed` to skip embedding altogether.

If you want to alias the CLI:

```bash
ln -s "$PWD/cli/dist/index.js" /usr/local/bin/dora   # or somewhere on $PATH
dora doctor
```

## Commands

```
dora index [path]              build .dora/index.db
dora serve [-p port]           start server + open UI (needs an index)
dora walkthrough <symbol>      print a walkthrough as markdown
dora explain <symbol-or-path>  one-shot LLM explanation (privacy-gated)
dora doctor                    check LSP / providers / embed model
```

Common flags:

- `-C <path>` — operate against a different repo than `cwd`.
- `--index <path>` — non-default index location.
- `--quiet` — suppress progress output.
- `--no-open` (serve) — don't launch a browser.
- `--no-embed` (index) — skip embedding model entirely.

## Configuration

Three sources, merged in order (later wins):

1. Built-in defaults (`DEFAULT_CONFIG` in `cli/src/config.ts`).
2. `~/.config/dora/config.yaml`.
3. `<repo>/.dora/config.yaml`.

Minimal example:

```yaml
provider: claude-cli # or "ollama"
modelId: claude-opus-4-7 # provider-specific
embedModel: jina-base-code # or "nomic-embed-text" (via Ollama)
walkthrough:
  maxDepth: 8
  minImportance: 0
privacy:
  rememberConsent: false # set true to skip the per-session preview
server:
  port: 0 # 0 = random; pin a port for a stable origin
  openBrowser: true
```

## What lives where

| Package          | Purpose                                                                                                                   |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `cli/`           | `dora` binary, config cascade, ingestion orchestrator                                                                     |
| `core/`          | CodeIndex (SQLite + sqlite-vec) schema, graph, scoring, walkthrough engine                                                |
| `parsers/`       | tree-sitter grammars + tags.scm queries for py/ts/js/go                                                                   |
| `lsp/`           | LSP client pool (pyright, typescript-language-server, gopls)                                                              |
| `llm/`           | `LLMProvider` interface, Claude-CLI + Ollama providers, prompts, citation post-check, narration cache, embedding registry |
| `server/`        | Fastify on `127.0.0.1`, SSE narration, CSRF + origin guards                                                               |
| `ui/`            | Vite + React UI: zoomable map, walkthrough player, source panel, chat                                                     |
| `bench/`         | perf + accuracy + hallucination harnesses; `pnpm bench:check` is the CI gate                                              |
| `test-fixtures/` | tiny py/ts/go fixtures used by tests and harnesses                                                                        |
| `openspec/`      | change proposals + capability specs                                                                                       |

## Privacy

The index and embeddings stay on disk. The **only** thing that leaves your machine is the narration payload sent to the LLM provider you configured, and the first such call per session triggers a preview showing exact bytes/span before sending. See [`docs/privacy.md`](docs/privacy.md).

## Contributing

```bash
pnpm test         # vitest across the workspace
pnpm typecheck    # tsc -r noEmit
pnpm lint         # eslint
pnpm bench:check  # accuracy + hallucination + perf gates
```

OpenSpec is the source of truth for design intent. Run `npx -y @fission-ai/openspec@latest list` to see active changes, or read `openspec/changes/init-dora-foundations/` for v0.1's full proposal + tasks.

## Status / known gaps

- Static-edge resolution falls back to a same-name heuristic when LSP isn't available (`resolution = inferred` on those edges).
- 100k-LOC perf target is not validated against a real large fixture yet — current harness uses small fixtures.
- Hallucination harness uses scripted text, not a live LLM.

See [`docs/release-v0.1.md`](docs/release-v0.1.md) for the full release checklist.
