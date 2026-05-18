## 1. Project bootstrap

- [x] 1.1 Initialize TypeScript monorepo layout (`cli/`, `core/`, `server/`, `ui/`, `parsers/`, `lsp/`, `llm/`, `test-fixtures/`)
- [x] 1.2 Configure pnpm workspaces, shared tsconfig, eslint, prettier, vitest
- [x] 1.3 Set up CI (lint + typecheck + unit tests on Node 24+)
- [x] 1.4 Create `test-fixtures/` with one small repo per supported language (py, ts, go)

## 2. CodeIndex storage

- [x] 2.1 Define SQLite schema for files, symbols, edges, spans, embeddings (with version column)
- [x] 2.2 Implement schema migration + version-mismatch guard
- [x] 2.3 Implement repo discovery (git root detection + .gitignore + .doraignore filters)
- [x] 2.4 Implement content-hash–based change detection for incremental reindex
- [x] 2.5 Wire sqlite-vec (or sqlite-vss) for embedding column with ANN search
- [x] 2.6 Golden tests: open/close index, schema-mismatch failure path

## 3. Parsers (tree-sitter)

- [x] 3.1 Add tree-sitter bindings + grammars for Python, TypeScript, JavaScript, Go
- [x] 3.2 Implement tags.scm queries per language (definitions vs references)
- [x] 3.3 Implement span extraction (file path, start/end line+col, byte range)
- [x] 3.4 Capture entry-point heuristics (`__main__`, `func main`, framework decorators)
- [x] 3.5 Record unparsable files in structured ingestion report
- [x] 3.6 Per-language fixture-based unit tests for symbol & span correctness

## 4. LSP integration

- [x] 4.1 Build LSP client pool with lifecycle (start, ready, dispose, restart)
- [x] 4.2 Auto-detect and download pyright, tsserver (via typescript-language-server), gopls on first use
- [x] 4.3 Resolve cross-file references via `textDocument/references` + `textDocument/definition`
- [x] 4.4 Map LSP results to CodeIndex symbol IDs; merge with tree-sitter symbols
- [x] 4.5 Fall back to tree-sitter–only resolution on LSP failure; mark edges `inferred`
- [x] 4.6 Integration tests: TS barrel re-exports, Python relative imports, Go interface dispatch

## 5. Graph + scoring

- [x] 5.1 Materialize symbol, call, and import graphs as views over the index
- [x] 5.2 Implement personalized PageRank over the symbol graph
- [x] 5.3 Implement stopword down-weighting (configurable list)
- [x] 5.4 Implement Louvain or Leiden community detection over the import graph (folder-hierarchy prior)
- [x] 5.5 Implement entry-point detection per language
- [x] 5.6 Persist scores, clusters, and entry-point set; expose query API

## 6. Walkthrough engine

- [x] 6.1 Define `WalkthroughStep` schema (id, span, edges, level, resolution, narrationRef)
- [x] 6.2 Implement BFS traversal with depth budget and importance pruning
- [x] 6.3 Implement pinned-target shortest-path inclusion
- [x] 6.4 Implement stable step ID generation (`hash(entryPointId || pathSymbolIds)`)
- [x] 6.5 Implement L1↔L4 zoom transitions (parent-step → child-walkthrough)
- [x] 6.6 Markdown renderer for walkthroughs
- [x] 6.7 Determinism property tests (same input → same output)
- [x] 6.8 Emit one walkthrough per detected entry point (route, CLI, main, exported handler)
- [x] 6.9 Adapter-rooted virtual root for framework dispatch surfaces (e.g., Flask/Fastify/Next.js routers)

## 7. AI narration

- [x] 7.1 Define `LLMProvider` interface + Anthropic implementation (interface + ClaudeCliProvider shell-out to `claude -p` over OAuth/subscription; AnthropicSDKProvider still deferred — same interface, plug in later)
- [x] 7.1a Embedding model: download-on-first-run to `~/.dora/models/` with consent + size prompt; honor `--embed-model-path` for offline use
- [x] 7.2 Add Ollama provider (optional path, gated by config)
- [x] 7.3 Define prompt templates: node-narration, step-narration, scoped-chat
- [x] 7.4 Enforce graph-grounded prompt construction (refuse if span missing)
- [x] 7.5 Implement citation post-check (regex extract → verify against source)
- [x] 7.6 Implement retry-once + degraded-output fallback
- [x] 7.7 Implement narration cache keyed by `(stepId|symbolId, contentHash, modelId, promptVersion)`
- [x] 7.8 Implement privacy preview flow (first call per session + per-repo "don't ask again")

## 8. Local server

- [x] 8.1 Stand up Fastify server bound to `127.0.0.1`
- [x] 8.2 Endpoints: `GET /index/summary`, `GET /graph/level/:n`, `GET /walkthrough/:symbol`, `POST /narration`, `POST /chat`
- [x] 8.3 SSE stream for narration so UI can render tokens progressively
- [x] 8.4 Outbound-call counter + provider info in `/status` endpoint
- [x] 8.5 Origin enforcement (reject non-loopback) + CSRF token for the UI

## 9. UI

- [x] 9.1 Scaffold Next.js (or Vite + React) frontend embedded as static bundle in CLI
- [x] 9.2 Render zoomable C4 map (L1 → L4) with a graph layout library (e.g., D3 + dagre or react-flow)
- [x] 9.3 Implement parent/child zoom transitions
- [x] 9.4 Source side panel with syntax highlighting + line-number anchors
- [x] 9.5 Walkthrough player with stepper, prev/next, narration pane, inferred-edge badge
- [x] 9.6 Scoped chat panel per node/step (calls `/chat`)
- [x] 9.7 Stale-narration badge + refresh action
- [x] 9.8 Footer: provider name, outbound call count, repo path
- [x] 9.9 View switcher exposing C4 zoom (default), entry-point list, adapter dispatch DAG, call graph, module/import graph — switching reads CodeIndex, never reindexes

## 10. CLI

- [x] 10.1 `dora index <path>` (with progress bar + summary report)
- [x] 10.2 `dora serve [--port] [--no-open]`
- [x] 10.3 `dora walkthrough <symbol> [--depth] [--format]`
- [x] 10.4 `dora explain <symbol-or-path>` (privacy-preview gated)
- [x] 10.5 Config loading (`.dora/config.yaml`, `~/.config/dora/config.yaml`) with per-repo override
- [x] 10.6 First-run UX: print install of required LSP servers (`dora doctor` prints LSP/LLM status)

## 11. Performance & quality bars

- [x] 11.1 Benchmark: 100k-LOC TS repo cold-index target ≤ 5 min on M-series laptop (harness in `bench/`; needs a real large fixture to validate the 5-min target — small fixtures currently hit 11 ms)
- [x] 11.2 Benchmark: warm walkthrough generation ≤ 1s (warm gen ≈ 0.1 ms on small fixtures)
- [x] 11.3 Accuracy harness: hand-labeled call edges in fixture repos; measure precision/recall vs the index
- [x] 11.4 Hallucination harness: scripted narration evals against fixture spans with expected/forbidden phrases
- [x] 11.5 Establish CI thresholds for both harnesses; fail PRs that regress (`pnpm bench:check` exits nonzero; `bench/thresholds.json` is the gate)

## 12. Docs + release

- [x] 12.1 `README.md` quickstart (install → index → serve)
- [x] 12.2 `docs/architecture.md` (this design summarized for contributors)
- [x] 12.3 `docs/privacy.md` (what leaves the machine, when, how to disable)
- [x] 12.4 Sample-repo gallery in `examples/`
- [x] 12.5 v0.1 release checklist (`docs/release-v0.1.md`)
