# Architecture

Contributor-facing summary of Dora's design. For full rationale see `openspec/changes/init-dora-foundations/design.md`; this doc is the short version with file pointers.

## One-paragraph version

`dora index` walks a git repo, parses every supported file with tree-sitter, optionally enriches with LSP, and writes a single `.dora/index.db` (SQLite + sqlite-vec). That database is the **CodeIndex**: files, symbols, edges, spans, embeddings, scores, communities, entry points. `dora serve` opens a Fastify server on `127.0.0.1` plus a React UI that reads the index via HTTP/SSE. **Walkthroughs** are deterministic BFS traversals of the call graph from each detected entry point; **narration** is an LLM call constrained to the exact span the step points at, with a regex citation post-check before display.

## Package map

| Package         | Owns                                                                                                                         | Depends on                         |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| `@dora/core`    | CodeIndex schema/migrations, graph build, PageRank, Louvain, entry points, walkthrough engine                                | none (pure logic + node:sqlite)    |
| `@dora/parsers` | tree-sitter grammars (py/ts/js/go), tags.scm queries, span extraction                                                        | web-tree-sitter, tree-sitter-wasms |
| `@dora/lsp`     | LSP client pool, lifecycle, auto-resolve of pyright / tsserver / gopls                                                       | vscode-languageserver              |
| `@dora/llm`     | `LLMProvider` iface, Claude-CLI + Ollama providers, prompts, citation post-check, narration cache, embed registry + resolver | node:fetch, @noble/hashes          |
| `@dora/server`  | Fastify routes, SSE, origin + CSRF guards                                                                                    | core, llm                          |
| `@dora/cli`     | `dora` binary, config cascade, ingestion orchestrator                                                                        | every other package                |
| `@dora/ui`      | Vite + React frontend; @xyflow/react map, walkthrough player, source panel, chat                                             | server (via HTTP)                  |
| `@dora/bench`   | perf + accuracy + hallucination harnesses; thresholds gate                                                                   | core, cli, llm                     |

Why the indexer lives in `cli/` not `core/`: it pulls in tree-sitter wasm + LSP install logic, and only the CLI consumes it today. If a second consumer ever needs it, lift `cli/src/ingest/` into its own workspace package — no source changes required.

## Data flow

```
                      .dora/config.yaml + ~/.config/dora/config.yaml
                                       │
                                       ▼
                            ┌────────────────────┐
git repo  ──┐               │  cli/src/config.ts │
            │               └─────────┬──────────┘
            ▼                         │
   ┌─────────────────────┐            ▼
   │ cli/src/ingest/     │   ┌───────────────────┐
   │  discover           │──▶│ @dora/parsers     │
   │  parse              │   │ tree-sitter tags  │
   │  INSERT symbols     │   └─────────┬─────────┘
   │  derive edges       │             │
   │  pagerank + louvain │   ┌─────────▼─────────┐
   │  detect entrypoints │   │ @dora/lsp pool    │ (optional, async)
   │  embed (optional)   │   └───────────────────┘
   └─────────┬───────────┘
             ▼
   ┌─────────────────────┐         ┌─────────────────────┐
   │  .dora/index.db     │◀────────│ @dora/core schema   │
   │  (SQLite + vec0)    │         │   files,symbols,    │
   └─────────┬───────────┘         │   edges,spans,vec,  │
             │                     │   scores,communities│
             ▼                     │   entry_points,     │
   ┌─────────────────────┐         │   narration_cache   │
   │ @dora/server        │         │   ingestion_reports │
   │ Fastify @127.0.0.1  │         └─────────────────────┘
   │  /index/summary     │
   │  /graph/level/:n    │◀────────  @xyflow/react map (UI)
   │  /walkthrough/:s    │◀────────  walkthrough player (UI)
   │  /narration  (SSE)  │◀───┐
   │  /chat       (SSE)  │◀───┤
   │  /source     (slice)│    │
   │  /status            │    │
   └─────────┬───────────┘    │
             │                │
             ▼                │
   ┌─────────────────────┐    │
   │ @dora/llm           │────┘
   │  ClaudeCliProvider  │ (OAuth, no API key)
   │  OllamaProvider     │ (HTTP)
   │  privacy preview    │ (per-session preview, per-repo "don't ask again")
   │  citation check     │ (regex span match, retry once, degrade)
   │  narration cache    │ (stepId|contentHash|modelId|promptVersion)
   └─────────────────────┘
```

## CodeIndex schema

`core/src/db/schema.ts` defines a versioned schema:

- `files (id, path, content_hash, language, parsed_ok)`
- `symbols (id, file_id, name, kind, span_start, span_end, is_entry)`
- `edges (src_symbol_id, dst_symbol_id, kind, resolution)` — kinds: `call|import|export`; resolution: `static|inferred`
- `spans (symbol_id, start_line, start_col, end_line, end_col, byte_start, byte_end)`
- `embeddings_vec` — sqlite-vec virtual table, `rowid` mirrors `symbol_id`. **Bind `BigInt(id)` not `Number` when inserting** (see gotcha 80).
- `scores (symbol_id, pagerank, importance)`
- `communities (symbol_id, level, community_id)`
- `entry_points (symbol_id, source)` — `source` ∈ {`main`,`framework`,`exported-handler`,…}
- `narration_cache (key, model_id, prompt_version, payload, created_at)` — key = `hash(stepId|symbolId, content_hash, modelId, promptVersion)`
- `retired_step_ids (id, retired_at, reason)` — D5b
- `ingestion_reports (run_id, started_at, finished_at, summary, unparsable_paths)`

Schema migrations in `core/src/db/migrations.ts`. Opening the DB at a wrong version is a hard error (no auto-upgrade).

## Ingestion pipeline (`cli/src/ingest/`)

1. **Discover** — git root + `.gitignore` + `.doraignore` filters.
2. **Parse** — tree-sitter per language; record unparsable files in `ingestion_reports`.
3. **Extract** — definitions via tags.scm; spans recorded.
4. **Resolve** — same-name fallback when LSP not available, otherwise LSP `textDocument/references` + `textDocument/definition`. Edges marked `static` (LSP-resolved) or `inferred` (heuristic).
5. **Score** — personalized PageRank over symbol graph, stopword down-weighting (`core/src/graph/stopwords.ts`), Louvain communities over the import graph using folder hierarchy as a prior.
6. **Entry points** — `__main__`, `func main`, framework decorators (Flask/Fastify/Next.js exports), Go HTTP handlers.
7. **Embed (optional)** — read symbol spans, call the configured embed model, write to `embeddings_vec`. Default model `jina-embeddings-v2-base-code` (322 MB ONNX, 768-dim, in-process via onnxruntime); opt-in `nomic-embed-text` (274 MB, also 768-dim) served by Ollama.

## Walkthrough engine (`core/src/walkthrough/`)

For each detected entry point:

1. BFS over the call graph up to `maxDepth` (default 8).
2. Prune nodes below `minImportance` (normalized PageRank, default 0).
3. For pinned targets, force-include via shortest-path override (D5b R4).
4. Emit one `WalkthroughStep` per call site with stable ID:

   ```
   id = blake3_128(entryPointSymbolId || "\x1f" || callPathSymbolIds.join("\x1f"))
   ```

   BLAKE3 over UTF-8 unit-separator–joined symbol IDs, truncated to 128 bits hex.

5. Each step links back to its `span` (file path, byte range, line range) and an optional `narrationRef` (cache key).
6. Adapter views (Flask/Fastify/Next.js) get a **virtual root** emitting all entry-point children; pagination is opaque cursor over PageRank-sorted symbolIds (`pageSize` default 50).

Determinism is enforced by `core/src/walkthrough/determinism.test.ts` — same CodeIndex must produce the same walkthrough byte-for-byte.

## Narration (`llm/src/`)

- `LLMProvider`: `{ id, defaultModelId, complete(req), stream?(req) }`. v1 providers: `claude-cli` (shell-out to the `claude` CLI under OAuth; **never pass `--bare`** — see gotcha 85), and `ollama` (HTTP `/api/chat`).
- `prompts.ts` — `node-narration`, `step-narration`, `scoped-chat` templates. Every prompt is graph-grounded: file path + exact span + immediate callers/callees + parent abstraction summary, plus a hard instruction "Explain only what this span does. If a claim cannot be supported by the span, say 'not visible here.'"
- `citations.ts` — post-check that every cited `file:line-line` actually exists in the source. On mismatch: retry once, then degrade to "signatures only" with a warning.
- `cache.ts` — narration cache keyed by `(stepId|symbolId, contentHash, modelId, promptVersion)`. Hashing the span content invalidates entries whose span changes; UI shows a stale badge instead of silently serving old text.
- `privacy.ts` — `withPrivacyPreview` wraps a provider with a per-session confirm callback. `makeInMemoryPrefs` provides the "don't ask again" toggle the CLI persists to `.dora/preferences.json`.
- `embed/` — embed model registry + resolver. `resolveEmbedModel` handles consent prompt + download to `~/.dora/models/`, or accepts `--embed-model-path` for offline use.

## Server (`server/src/`)

Fastify bound to `127.0.0.1`. Routes:

| Route                  | Method | Purpose                                   |
| ---------------------- | ------ | ----------------------------------------- |
| `/status`              | GET    | provider, version, outbound call count    |
| `/csrf`                | GET    | CSRF token for state-changing requests    |
| `/index/summary`       | GET    | repo path, counts, last index run         |
| `/graph/level/:n`      | GET    | level-N view (1..4)                       |
| `/walkthrough/:symbol` | GET    | full walkthrough for a symbol/entry point |
| `/narration`           | POST   | SSE stream of narration tokens            |
| `/chat`                | POST   | SSE scoped-chat per node/step             |
| `/source`              | GET    | source slice by file + range              |

Security: origin check rejects non-loopback; state-changing methods require an `X-Dora-CSRF` header matching the token from `/csrf`. Port `0` (random) accepts any loopback origin; pinned ports also pin the origin.

## UI (`ui/src/`)

Vite + React, embedded as a static bundle and served by the CLI. Key components:

- `App.tsx` — top-level layout + view switcher (C4 zoom default, entry-point list, adapter DAG, call graph, module/import graph).
- `GraphView.tsx` — @xyflow/react canvas; dagre layout via `layout.ts`.
- `WalkthroughPlayer.tsx` — stepper, prev/next, inferred-edge badge, stale-narration refresh.
- `SourcePanel.tsx` — syntax-highlighted source slice with line anchors.
- `ChatPanel.tsx` — scoped chat hitting `/chat`.
- `api.ts` — tiny fetch wrapper that attaches the CSRF token.
- `views/` — per-view configuration (which graph level, which filters).

For dev: `pnpm -F @dora/ui dev` runs the Vite dev server; `DORA_DEV=1 dora serve` will look for it. For users: `pnpm -F @dora/ui build` outputs `ui/dist/`, which `serve.ts` auto-detects.

## Benchmarks (`bench/`)

`pnpm bench:check` is the CI gate. Three harnesses:

- **Accuracy** — `bench/labels/{py,ts,go}.json` hand-labelled call edges; reports precision/recall/F1 against the ingested index. Threshold: ≥ 0.5 each (low because of inferred-edge fallback; raise once LSP is required).
- **Performance** — cold index + warm walkthrough timings per fixture. Thresholds in `bench/thresholds.json`. **Caveat**: fixtures are tiny; the 100k-LOC ≤ 5 min target is not yet validated.
- **Hallucination** — scripted span vs. scripted narration text with expected/forbidden phrases. **Caveat**: not yet wired to a live LLM; recorded-replay is the planned next step.

## Configuration cascade (`cli/src/config.ts`)

Defaults → `~/.config/dora/config.yaml` → `<repo>/.dora/config.yaml` → CLI flags. The `merge` helper deep-merges three nested groups (`server`, `walkthrough`, `privacy`) and shallow-merges everything else.

## Gotchas worth pre-loading

- **node:sqlite + vec0 rowid requires BigInt.** Passing a JS `Number` for the rowid silently fails. Bind `BigInt(id)`.
- **node:sqlite typing.** `stmt.get(x)` / `stmt.all(x)` return `Record<string, SQLOutputValue>`; cast via `unknown` (`as unknown as MyRow`) — TypeScript rejects the direct cast.
- **`claude --bare` disables OAuth.** Never pass `--bare` in `ClaudeCliProvider`. The correct shell-out is `--print --no-session-persistence --output-format text --system-prompt <s> --model <id>`.
- **web-tree-sitter 0.25 ESM + tree-sitter-wasms ABI lock-in.** `@dora/parsers` pins specific versions; do not bump independently.
- **OpenSpec scenario headers.** Spec files use `### Requirement:` (3 hashes) and `#### Scenario:` (4 hashes). Three hashes on a scenario header fails silently — validator passes but archive logic drops it.
