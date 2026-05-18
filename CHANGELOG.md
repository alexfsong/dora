# Changelog

All notable changes to Dora are documented here. Format loosely follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); this is a preview release so the format will tighten over time.

## [0.1.0] — 2026-05-18

First tagged preview. Not a public launch; intended for a small group of testers to try on their own repos.

### Added

- **CLI** — `dora index`, `dora serve`, `dora walkthrough`, `dora explain`, `dora doctor`. Config cascade: built-in defaults → `~/.config/dora/config.yaml` → `<repo>/.dora/config.yaml`.
- **CodeIndex** (SQLite + sqlite-vec) — files, symbols, edges, spans, embeddings, scores, communities, entry points, narration cache, ingestion reports. Versioned schema with no auto-upgrade.
- **Parsers** — tree-sitter for Python, TypeScript/JavaScript, Go; `tags.scm` queries; span extraction; unparsable-file reporting.
- **LSP integration** — pool with auto-resolve for pyright, typescript-language-server, gopls. Cross-file reference resolution (`textDocument/references` + `textDocument/definition`); tree-sitter same-name fallback when LSP unavailable (edges marked `inferred`).
- **Graph + scoring** — personalized PageRank, stopword down-weighting, Louvain communities over the import graph (folder-hierarchy prior), entry-point detection (`__main__`, `func main`, framework decorators, exported HTTP handlers).
- **Walkthrough engine** — deterministic BFS traversal with depth budget and importance pruning; pinned-target shortest-path inclusion; BLAKE3-128 stable step IDs; markdown renderer; adapter-rooted virtual root with paginated children.
- **AI narration** — `LLMProvider` interface; `ClaudeCliProvider` (subscription OAuth via the `claude` CLI — **never** `--bare`); `OllamaProvider`. Graph-grounded prompts; regex citation post-check with retry-once + degraded fallback; narration cache keyed by `(stepId|symbolId, contentHash, modelId, promptVersion)`; per-session privacy preview with per-repo "don't ask again".
- **Embedding** — default `jina-embeddings-v2-base-code` (322 MB ONNX, 768-dim, in-process via transformers.js); opt-in `nomic-embed-text` via Ollama; `--embed-model-path` for offline / air-gapped installs; `--no-embed` to skip entirely.
- **Server** — Fastify on `127.0.0.1`; routes: `/status`, `/csrf`, `/index/summary`, `/graph/level/:n`, `/walkthrough/:symbol`, `/narration` (SSE), `/chat` (SSE), `/source`. Origin check (loopback only) + CSRF token on state-changing methods.
- **UI** — Vite + React, embedded as a static bundle and served by the CLI. Views: C4 zoom (default), entry-point list, adapter dispatch DAG, call graph, module/import graph. Walkthrough player with inferred-edge badge and stale-narration refresh.
- **Bench** — accuracy (per-fixture precision/recall/F1 with thresholds), performance (cold-index + warm-walkthrough), hallucination (scripted span vs. expected/forbidden phrases). `pnpm bench:check` is the CI gate.
- **Docs** — `README.md`, `docs/architecture.md`, `docs/privacy.md`, `examples/`, `docs/release-v0.1.md`. MIT license.

### Fixed (pre-0.1, during dogfood)

- Citation post-check rejected every narration when `claude-opus-4-7` wrapped the whole citation block in a markdown blockquote (`>` prefix on the fence and body lines, not just the header). `extractCitations` now strips one leading `> ` per body line before the byte-for-byte source compare. Regression test in `llm/src/citations.test.ts`.

### Known gaps

Accepted for v0.1; tracked in `docs/release-v0.1.md`.

- 100k-LOC perf target not validated against a real large fixture — current harness fixtures cold-index in ~10ms each.
- Go accuracy precision pinned at 0.5 because interface-impl edges aren't in `bench/labels/go.json`.
- Hallucination harness uses scripted text, not a live LLM.
- Static-edge resolution falls back to same-name heuristic when LSP isn't reachable.
- `/walkthrough/:symbol` HTTP route requires an integer symbol id; the CLI resolves names, the UI uses ids from graph clicks. Curl-by-name users get a 400.
