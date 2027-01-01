# Changelog

All notable changes to Dora are documented here. Format loosely follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Removed

- **Privacy preview.** `dora explain` no longer asks before it sends code to the model, and `--yes` and `privacy.rememberConsent` are gone. An old `privacy:` block in a config file is ignored. The web UI never had the preview, although the docs said so; `docs/privacy.md` now describes what is really sent.

## [1.0.1] — 2026-05-26

### Added

- **Back / forward nav** in header (`←` / `→` buttons, disabled at boundary, idx/len in tooltip). Keyboard: `⌘[` / `⌥[` back, `⌘]` / `⌥]` forward. Tracks `(view, selectedId, selectedSubsystemName, drillSubsystem)`. Filter chips + step idx intentionally not tracked (sticky settings, not navigation).

### Fixed

- **xyflow dark-mode**: package ships light-mode defaults (`#fff` bgs, `#1a192b` borders) which read as "light gray on white" on top of the dark canvas. `styles.css` now overrides the `--xy-*` CSS vars (edge label, minimap, attribution, Controls buttons, background dots, default node bg/border) to the dark palette.
- **Cache hit dropped citations**: `narrate()` returned `citations: []` on cache hit, so SSE / UI / eval never saw the citation list for previously-narrated spans. Now `extractCitations(hit.narration)` re-derives them from the cached text — the post-check that originally accepted them stored the status, so the list is safe to surface.

## [1.0.0] — 2026-05-25

First stable release. Rolls up the work between 0.1.0 and 0.8.2 into a cut intended for external users.

### The wedge

Dora differs from LLM-first code-comprehension tools (Understand-Anything, Cody, Greptile, Cursor's @-mentions, etc.) by **constraining LLM narration to cite real source spans and rejecting the output when those citations don't match the file**. A wrong narration becomes a visible "could not verify" placeholder with a failure reason — not a confident-sounding paragraph that's secretly wrong. See README for the comparison table.

### Added vs. 0.1.0

- **Citation-verified narration with retry + degraded fallback**, post-check `quoteMatch` modes (`line-trim` default, `exact` opt-in), ±5-line window relaxation for LLMs that miscount the start line.
- **Per-symbol doc-comment extraction** across Go, TypeScript/JavaScript (`//`, `/** */`, `/* */`, walks through `export_statement` / `export_default_declaration` / `export_named_declaration` wrappers), and Python (docstrings as first stmt in body, with `r/u/b` prefixes + triple/single quotes).
- **Rich narration prompt context**: caller / callee / referenced-symbol / sibling-symbol digests with signature + doc-comment first line + kind; walk position (step idx of total + prior / next names); module summary derived from `macro.json` + `repo-identity.json`.
- **`@dora/eval` workspace** — live-LLM citation eval against fixed chi fixtures; `pnpm --filter @dora/eval run baseline` writes `eval/baseline.json`. 8/8 verified on chi as of this release.
- **UI**: Purpose / Design / Implementation tabs (replacing the old PR-based L1-L4); subsystem-level graph with role-colored borders, drill-down + ghost-edges, member-list aside; filter chips (role / sub / dir / kind) for Implementation; directory fallback when macro clustering is unavailable.
- **SymbolCard wedge labels**: `SIGNATURE · FROM SOURCE`, `DOC COMMENT · FROM SOURCE`, `EDGES · FROM GRAPH` make explicit what's deterministic vs. LLM-derived.
- **Walkthrough verified pill**: green `✓ verified` / amber `△ degraded` chip with cite count + model + prompt version; red-bordered failure card lists each rejected citation.
- **Tutorial** at `docs/tutorial.md` — 10-minute end-to-end on chi.

### Fixed

- **`server/src/routes/narration.ts`** never passed `resolvePath` to `checkCitations`, so all citations failed as `file-not-found` and every narration silently degraded. Now passes a `(p) => resolve(repoPath, p)` resolver.
- **TS `export function foo()` lost its `// doc` comment** because `previousSibling` of `function_declaration` was the `export` keyword, not the comment. Wrapper-walking now bumps up to `export_statement` first.

### Known deferred

- **N7** — provider tool-use loop for narrate. Needs Ollama/claude-cli abstraction over `tools` field.
- **Manifest layer (v2)** — per-claim YAML files under `.dora/manifest/`, stable cluster IDs, supersedes-chain, dora-forks. Design captured in `~/.claude/plans/1-let-s-dig-deeper-idempotent-rain.md`; not in this release.
- **Empty embeddings table** — vec index is provisioned but not populated until ONNX is fully wired.
- **No back/forward navigation history in UI App shell.**
- **All static edges resolve `inferred`** (gopls fallback to name-match); known v0.1 limitation.

## [0.7.0] — 2026-05-25

### Added

- **Citation post-check `quoteMatch` modes** — `line-trim` (default) trims leading + trailing whitespace per line, collapses internal whitespace, drops blank leading/trailing lines, and accepts the quote if it appears within a ±5-line window around the cited range (catches LLM dropping a leading comment line). `exact` keeps the old byte-for-byte behavior.
- **`@dora/eval` workspace** — live-LLM citation eval against 8 chi fixtures across difficulty buckets (trivial / small / rich / cryptic / tricky / false-friend). `pnpm --filter @dora/eval run baseline` writes `eval/baseline.json`; `eval/src/debug.ts` dumps raw LLM output + disk-vs-quote diff for a single fixture.

### Fixed

- **`server/src/routes/narration.ts`** never passed `resolvePath` to `checkCitations`, so every narration's citations were resolved against the server's `cwd` instead of the indexed repo's root. All citations were silently failing as `file-not-found` and the UI was degrading every span. Now passes a `(p) => resolve(repoPath, p)` resolver + `readFileText` that returns `null` on miss. Re-baseline went from 0/8 → 6/8; window relaxation (above) took it to 8/8.

## [0.5.0] — 2026-05-24

### Added (N2 / N3 / N4 / N5 / N8 — rich narration context + failure surface)

- **`server/src/lib/digest.ts`** — fetches caller / callee / referenced-symbol / sibling-symbol digests with signature + doc-comment first line + kind, fed into the narration prompt.
- **Identifier-driven reference resolution** — extracts non-keyword identifiers from the span text and looks them up against `symbols.name`, ranked by PageRank, to populate a "Symbols referenced in SPAN" block.
- **Subsystem-sibling block** — top-4 same-subsystem symbols (by PageRank) included as context.
- **Walk position** — narration prompt now includes `step idx of total`, prior step name, next step name.
- **`PromptInput.references` + `siblings` + `walkPosition` + `docComment`** wired through `buildNodeNarrationPrompt` and `buildScopedChatPrompt`.
- **Failure surface** — SSE `postcheck` event now emits `{status, degradedReason?, failures?: [{reason, path, startLine, endLine}]}`; SSE `done` event mirrors `degradedReason`. UI walkthrough player renders a red-bordered failure card listing each rejected citation.

## [0.4.0] — 2026-05-22

### Added (N1 — per-symbol doc-comment extraction)

- **`schema_v3`** — `symbols.doc_comment TEXT` column. Migration handles the `ALTER TABLE` idempotently.
- **`parsers/src/parse.ts`** `extractDocComment(defNode)` walks `effectiveDefRoot(defNode).previousSibling`, collects consecutive `comment` nodes, strips per-language markers (`//`, `#`, `;`, `/* */`). Handles Python `decorated_definition`.
- **Ingest** populates `doc_comment` for every parsed symbol.
- **SymbolCard UI** renders extracted doc-comment as a green-bordered blockquote between signature and call columns.

## [0.3.0 / 0.3.1] — 2026-05-21

### Added

- **Abstraction-level rename**: PR-based levels (L1/L2/L3/L4) demoted to a density slider inside Implementation; top-level tabs now Purpose / Design / Implementation. Modules tab dropped as redundant.
- **Design view (G-A)**: subsystem-level graph with role-colored borders, member-list aside, ghost-edge navigation.
- **Drill-down (G-B)**: double-click subsystem to zoom into members + ghost neighbors; breadcrumb to zoom back.
- **Filter chips (G-C)**: role / subsystem / directory / kind chips for Implementation view; AND across categories.
- **Directory fallback (G-E)**: if macro clustering is unavailable, Design view falls back to top-level directory graph.

## [0.2.x] — 2026-05-20

### Added (Walkthrough series W1–W6)

- Rich step titles, walkthrough spine view with next-step preview, call-site quote in step header.
- Spine auto-focus into graph view; resizable C4 + walkthrough panels.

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
