## Why

AI-assisted ("vibe-coded") development is producing codebases faster than humans can read them; the developers who own them increasingly do not know how they work. Existing tools either visualize structure without explanation (Sourcetrail, CodeSee), generate one-shot tutorials without interactivity (PocketFlow Tutorial-Codebase-Knowledge, code2tutorial), or answer questions via RAG that hallucinate (Cody, Greptile, GitLoop). None give a developer a guided, multi-level *step-through of the actual code paths* with deterministic grounding. Dora's bet: combine compiler-grade static analysis (tree-sitter + LSP + a PageRank-ranked symbol graph, à la Aider's repo map) with LLM narration constrained to that graph, so explanations are accurate by construction. Primary audience: the engineer who shipped (or inherited) a codebase and needs to retain or rebuild understanding. Secondary: new hires and non-engineer stakeholders.

## What Changes

- Introduce a CLI (`dora`) that ingests a local git repo and produces a persistent **CodeIndex** (AST + symbol graph + call graph + per-symbol embeddings).
- Introduce a local web app (Dora UI) that renders the index as a **zoomable, C4-style map** with four levels: System → Module → Component (file/class) → Code (function).
- Introduce **code-path walkthroughs**: deterministic step sequences traversing entry-point → callee chains, with LLM-generated narration grounded in the actual source the step points at.
- Introduce **AI explanations on demand** at any node/edge/line, with retrieval scoped to the symbol graph (no free-form RAG).
- Defer comprehension-check / quiz feature to a future change.
- v1 language support: Python, TypeScript/JavaScript, Go. Other languages out of scope.

## Capabilities

### New Capabilities
- `code-ingestion`: Clone/scan a local repo, parse with tree-sitter, query LSP servers, persist a CodeIndex artifact.
- `code-graph`: Symbol, call, and import graphs over the CodeIndex, with PageRank-style importance scoring and entry-point detection.
- `walkthrough-engine`: Deterministic generation of multi-level code-path walkthroughs (System → Code) from the graph, with stable step IDs.
- `ai-narration`: LLM-backed explanations for nodes, edges, and walkthrough steps, constrained to retrieved graph context and emitting citations to source spans.
- `explorer-ui`: Local web UI for browsing the map, playing walkthroughs, and chatting with `ai-narration`; pairs with a thin local HTTP API.
- `cli`: `dora` command for index/serve/walkthrough operations and the entry point shipped to users.

### Modified Capabilities
<!-- none — greenfield -->

## Impact

- New repo from scratch: no existing code or APIs affected.
- External dependencies introduced: tree-sitter grammars (py/ts/js/go), language servers (pyright, tsserver, gopls), a single-file graph store (SQLite with sqlite-vec for embeddings), an embedding model downloaded on first run (overridable via `--embed-model-path`), and an LLM provider (Anthropic by default; pluggable).
- Privacy posture: index and embeddings live on the user's machine; only narration calls leave the host, and only with redacted snippets the user can preview.
- Performance budget to establish in design: initial index of a 100k-LOC repo in under ~5 min on a laptop; warm walkthrough render under 1s.
