## Context

Dora is greenfield. The product goal is *retained understanding* of a codebase, not autocomplete. We surveyed the adjacent landscape:

| Tool | Approach | Why insufficient for Dora |
|------|----------|---------------------------|
| Sourcegraph Cody | Code-graph index + LLM chat | Q&A surface only — no guided walkthrough, no levels-of-abstraction map. |
| Greptile | Semantic graph + LLM review | Review-oriented; opaque graph; no UI for stepping through code paths. |
| CodeSee / IcePanel | Static maps, C4 zoom | No execution-flow narrative, no AI explanation tied to lines. |
| Aider repo map | Tree-sitter tags + PageRank | Pure LLM context-packing primitive, not user-facing. Adoptable. |
| PocketFlow Tutorial-Codebase-Knowledge | LLM-generates one-shot tutorial | No interactivity, no recomputation as code drifts, accuracy is unverifiable. |
| CodeTour (VS Code) | Author-recorded JSON tours | Hand-authored, not derived from code; degrades as code changes. |
| Understand-Anything / FalkorDB CodeGraph | Knowledge graph + RAG | Graph + chat, no multi-level UI, accuracy depends on retrieval quality. |

Dora's wedge is the *combination*: deterministic graph (so we can promise correctness) + C4-style zoom UI (so a developer can navigate a real codebase the way they navigate Google Maps) + walkthroughs along *actual* call paths (so explanations are about real code flow, not LLM imagination) + LLM narration constrained to those spans (so language stays approachable).

Stakeholders: solo / small-team developers, eng managers needing onboarding aids, eventually non-engineer stakeholders (PM, design, support).

## Goals / Non-Goals

**Goals:**
- Deterministic, citable understanding: every claim Dora surfaces has a line-range citation in the repo; no free-floating "the system probably does X."
- Four navigable levels of abstraction, matching C4 (System / Module / Component / Code), each with a zoom-in transition.
- Code-path walkthroughs whose steps are *derived* from the call graph, not hand-authored, and that regenerate on `dora reindex`.
- AI narration that is graph-grounded: prompts always include the exact source span and forbid claims outside it.
- Languages in v1: Python, TypeScript/JavaScript, Go — perfect parse + symbol resolution required.
- Local-first: index + graph live on the user's disk; LLM is the only network dependency and is replaceable.

**Non-Goals:**
- Code editing or agentic refactoring (that's Cursor/Aider territory).
- Hosted multi-tenant service in v1.
- Cross-repo / monorepo-of-repos federation in v1.
- Languages outside the three above.
- Quizzes / spaced repetition (deferred to a later change).
- Mobile / web SaaS UI.

## Decisions

### D1. Hybrid AST/LSP + LLM, not LLM-first RAG
Tree-sitter parses every supported language fast and incrementally. LSP (pyright/tsserver/gopls) resolves cross-file references, types, and goto-definition. LLM produces *only* narration over spans the graph already identified.

Alternatives considered:
- Pure tree-sitter (no LSP): faster, but reference resolution across files is unreliable, especially for TS re-exports and Python dynamic imports. Rejected — breaks the "perfect understanding" bar.
- LLM-first RAG (embed chunks, retrieve, generate): would ship faster but cannot guarantee accuracy; the founding premise dies.
- Stack Graphs / Semantic by GitHub: powerful but heavy and v1 support outside their target languages is uneven. Revisit in v2.

### D2. Storage: SQLite with a typed graph schema, plus a vector column for embeddings
One file (`.dora/index.db`) per repo. Symbols, edges, files, spans, and embeddings in the same store. Avoids running a daemon. Use sqlite-vec or sqlite-vss for ANN.

Alternatives: DuckDB (great for analytics, weaker write story), Neo4j/Kuzu (heavyweight), Qdrant for vectors (separate process). All deferred until profile data forces a change.

### D3. PageRank-style importance + entry-point detection drives the map
Adopt Aider's approach: build a directed graph where edges are definition→reference, then run personalized PageRank to rank symbols. Entry points = roots of weakly-connected components with no inbound edges + heuristics (`main`, `__main__`, exported handlers, framework decorators like Flask routes, Next.js page exports, Go `func main`). Top-ranked symbols anchor each abstraction level; cluster modules using community detection (Louvain or Leiden) over the import graph.

### D4. C4 levels are computed, not authored
- L1 System: repo-level summary, external services from package manifests + import scans.
- L2 Module: communities of files clustered by import graph + filesystem hierarchy as a prior.
- L3 Component: files / classes / top-level functions inside a module.
- L4 Code: function bodies, with inline call-edge overlay.
A user zooms from L1 → L4; each level shows the top-N nodes by PageRank within its parent context.

### D5. Walkthroughs are graph traversals, not LLM plans
For a chosen entry point, walk the call graph BFS up to a depth budget, prune by PageRank below a threshold, and emit a step per call site. Each step has stable ID `entryPoint#callPathHash`, the source span, and an LLM narration cached against `(stepId, code-hash)`. Re-narration only fires when the underlying code changes.

### D5a. Multiple mental-model views, not one canonical tree
A codebase has many valid lenses. Dora exposes a selectable set so a user can pick the structure that fits their question. v1 views:
- **C4 zoom** (default): System → Module → Component → Code (per D4).
- **Entry-point list**: flat enumeration of detected entry points (routes, CLI commands, exported handlers, `main`). Each entry expands to its own walkthrough.
- **Adapter-rooted DAG**: for frameworks with N entry points (Flask/Fastify/Next.js routes, gRPC handlers, Go HTTP muxes), a virtual root representing the framework adapter, with edges to each handler. Lets the user see the dispatch surface as a graph rather than a list.
- **Call graph view**: raw directed graph of resolved call edges, filtered by PageRank threshold, with `static` vs `inferred` edge styling.
- **Module/import graph**: communities from D3 rendered as a force layout; useful for understanding coupling.

Views share the same underlying CodeIndex; switching is a UI concern, not a re-index. Additional views (data-flow, sequence) are out of scope for v1 but the view registry is the extension seam.

### D5b. Walkthrough engine knobs
Resolves three open questions left by §6 spec.

- **Importance pruning threshold**: a single global default lives in `.dora/preferences.json` (`walkthrough.minImportance`, normalized 0..1 against the max PageRank in the repo). A per-request override is accepted via API (`POST /walkthrough` body field `minImportance`) and CLI (`dora walkthrough <sym> --min-importance <n>`). Per-request value, when supplied, fully replaces the global for that call — it does not stack. Pin overrides still trump both per R4.
- **Stable step ID hash**: BLAKE3 over the UTF-8 concatenation `entryPointSymbolId || "\x1f" || callPathSymbolIds.join("\x1f")` (using ASCII unit-separator so symbol IDs can't collide via name boundaries), truncated to the first 128 bits and hex-encoded (32 chars). BLAKE3 chosen for deterministic output, no key required, single-pass, and a Node binding (`@noble/hashes/blake3` or `blake3` npm) without native build steps. Step IDs are content-addressed, so the retired-id table only needs `{id, retiredAt, reason}`.
- **Adapter virtual root pagination**: the engine emits **all** entry-point children for an adapter (no truncation — the index already knows them). The API response carries `children: [{walkthroughId, ...}]` with two extra fields, `pageSize` (default 50) and `pageToken` (opaque cursor over symbolId-sorted children). UI requests the next page lazily. Children are sorted by PageRank desc, tiebreak symbolId, for deterministic paging. This keeps the engine layer DAG-complete while letting UI render a 200-route Flask app without one wall of nodes.

### D6. Narration prompt contract
Every narration request includes: the file path, the exact span, immediate callers/callees from the graph, the parent abstraction's summary, and a *hard instruction*: "Explain only what this span does. If a claim cannot be supported by the span, say 'not visible here.'" Citations are required. Run a lightweight post-check (regex span references must exist) before showing to user; if it fails, retry once then surface a degraded explanation with a warning.

### D7. CLI + local HTTP API + browser UI, single binary feel
- `dora index <path>` — build CodeIndex.
- `dora serve` — start local API on `127.0.0.1:<port>` + open browser to UI.
- `dora walkthrough <symbol>` — print a walkthrough as markdown.
- Implementation language: **TypeScript (Node)** for parity with tree-sitter bindings, easy LSP client (vscode-languageserver-node), and a Next.js / Vite frontend in the same toolchain.
- Alternative considered: Rust core + TS frontend. Rejected for v1 — slower iteration; revisit once shape stabilizes.

### D8. LLM provider abstraction
Default Anthropic Claude (Opus/Sonnet); allow swapping via a `LLMProvider` interface (OpenAI, local Ollama). Embeddings: default to a small open model (BGE-small or all-MiniLM via fastembed) so embedding never has to leave the host.

### D9. Privacy preview
Before any network call, the narration request is shown in dry-run form on first invocation per session: "About to send 220 lines from `auth/session.ts:14-87` to Anthropic. Continue?" with a toggleable "don't ask again" per repo.

## Risks / Trade-offs

- [LSP startup time and flakiness — pyright/tsserver/gopls can be slow on cold start, especially on large repos] → Lazy-start per language; surface progress; allow tree-sitter-only fallback for the initial map with a "deeper analysis loading" badge.
- [PageRank importance can rank infrastructure (logger, config) above domain code] → Down-weight nodes whose names match a built-in stopword list and whose fan-in is dominated by leaf usages; allow user-pinned/un-pinned overrides persisted to `.dora/preferences.json`.
- [Narration drift as code changes — cached explanations go stale] → Hash the span content; invalidate cache entries whose hash changes; show "narration stale, re-run?" badge instead of silently serving old text.
- [LLM still hallucinates inside the span contract] → Post-check that every cited line range exists; require the model to quote at least one line verbatim and verify with string match; on failure, downgrade to "extracted signatures only".
- [TypeScript dynamic patterns, Python metaprogramming, Go interface dispatch — call edges will be incomplete] → Mark edges as `static` vs `inferred`; UI distinguishes them; never claim totality.
- [Scope creep into a full IDE] → Strict non-goal in this doc; route editing requests to existing tools.
- [Token cost on first-walkthrough generation for a big repo] → Generate narration lazily (on first view of a step), not eagerly at index time. Show running cost estimate in UI.

## Migration Plan

Greenfield — no migration. Project layout to create:

```
/cli              — dora CLI (Node, TS)
/core             — indexer, graph, walkthrough engine (pure TS, no I/O at module boundaries)
/server           — local HTTP API (Fastify)
/ui               — Next.js (or Vite + React) frontend
/parsers          — tree-sitter wrappers per language
/lsp              — LSP client pool
/llm              — provider abstraction + prompt templates
/test-fixtures    — sample repos in py/ts/go for golden tests
```

Rollback: delete `.dora/` in a target repo; uninstall the CLI. No global state.

## Resolved Questions

- **UI delivery**: Static bundle served by the CLI in user mode; Vite dev server enabled via `DORA_DEV=1` for contributors. Single binary feel preserved.
- **Embedding model**: Download on first run to `~/.dora/models/`, with explicit consent prompt and size shown; `--embed-model-path` flag accepts a pre-fetched bundle for offline/air-gapped use. Avoids bloating CLI install and aligns with D9 privacy ethos.
- **Multi-entry-point representation**: Not a single canonical form. The walkthrough engine emits one walkthrough per detected entry point; the UI offers multiple views over the resulting set (see D5a) so users pick the mental model that fits the question — flat list, adapter-rooted DAG, call graph, or module graph.
- **Coverage / understanding metric**: Deferred. Will return alongside the quiz capability as an *understanding* metric that combines static edge-resolution coverage with comprehension-check performance. Not in v1 scope.

## Out of Scope

- Quiz / spaced-repetition feature: deferred. No schema reservation now — when introduced, it ships as its own OpenSpec change and may modify `walkthrough-engine` + add `comprehension-checks` at that time.
- Pricing / distribution: revisit before v1 release.
