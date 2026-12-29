# Dora tutorial — 10-minute walkthrough

Goal: index a real repo, open the UI, and step through the three layers (Purpose → Design → Implementation) so you can see how dora's verified narration differs from a regular code chatbot.

## 0. Prerequisites

- Node ≥ 24, pnpm 10
- A git repo you want to read (we'll use [`go-chi/chi`](https://github.com/go-chi/chi) for this tutorial — small, well-structured, ~7k LOC of Go)
- An LLM provider: the `claude` CLI logged into a subscription, or a local Ollama at `http://localhost:11434`

```bash
git clone https://github.com/Lum1104/dora dora && cd dora
pnpm install
pnpm -r build
node cli/dist/index.js doctor
```

`doctor` should show your LSP servers (or hints to install them), your LLM provider, and the embedding model. Address any ✗ before continuing.

## 1. Index a repo

```bash
git clone https://github.com/go-chi/chi.git /tmp/chi
node cli/dist/index.js index /tmp/chi --no-embed
```

`--no-embed` skips the ~322 MB embedding model download for the tutorial. Drop the flag once you want semantic search.

The output ends with something like:

```
✓ indexed 21 files, 444 symbols, 612 edges, 5 entry points
```

The index is written to `/tmp/chi/.dora/index.db`.

## 2. Start the UI

```bash
node cli/dist/index.js serve -C /tmp/chi --port 7777
```

This binds to `127.0.0.1:7777` and opens your default browser. The page is served from the static UI bundle baked into `cli/dist/`.

## 3. Read top-down: Purpose → Design → Implementation

Dora's UI has three top-level tabs, ordered from coarse to fine. Read in this order:

### Purpose

What the repo IS. Identity, README summary, top-level entry points. Best place to start when you've never opened the codebase before.

### Design

Subsystems as a graph. Each node is a Louvain cluster of related symbols, color-coded by **role**:

- `feature` (orange)
- `plumbing` (gray)
- `data` (blue)
- `command-surface` (green) — entry points
- `adapter` (purple)
- `long-tail-fallback` (faded)

Click a subsystem to see its members in the right pane. Double-click to drill into the subsystem's internal graph + ghost-edges showing what it imports from / is called by.

Use **filter chips** (top of the pane) to narrow by role, subsystem, directory, or symbol kind.

### Implementation

Individual symbols, sorted by PageRank. Use the density slider to control how many show. Click any symbol to open its card.

## 4. Read a symbol card

Click a symbol with a non-trivial body (e.g. `NewRouter`, `Mount`, `WriteHeader`). The card shows:

```
NewRouter   function   subsystem: routing   rank #3   3 ln · in 108 · out 1

SIGNATURE · FROM SOURCE
┌──────────────────────────────────┐
│ func NewRouter() *Mux {          │
│   return NewMux()                │
│ }                                │
└──────────────────────────────────┘

DOC COMMENT · FROM SOURCE
▍ NewRouter returns a new Mux object that implements the Router interface.

EDGES · FROM GRAPH
┌──────────────┐  ┌──────────────────────┐
│ Calls (1)    │  │ Called by (108)      │
│ NewMux       │  │ TestRouter_*         │
│              │  │ TestMux_*            │
│              │  │ ...                  │
└──────────────┘  └──────────────────────┘
```

The `· FROM SOURCE` / `· FROM GRAPH` labels are intentional. They're telling you: **everything in this card is deterministic**. The signature is extracted verbatim from the file. The doc-comment is extracted verbatim from the source. The caller/callee lists come from static analysis. Nothing here came from an LLM. If you re-index without an LLM, this card is identical.

## 5. Play a walkthrough — see verification at work

Pick a symbol with callers (`Mux.Handle`, `tree.InsertRoute`, etc.) and click **walkthrough**. A right pane opens with steps in dependency order.

Each step has a **narrate** button. Click it. You'll see:

1. The LLM streams a plain-English explanation of the step's span.
2. The status pill at the top of the step turns into one of:
   - `✓ verified · N cites · claude-opus-4-7 · v3 · 1×` (green) — every citation in the explanation matched the source file.
   - `△ degraded · 0 cites · ... · 2×` (amber) — citations failed the post-check.

If degraded, a **red-bordered failure card** appears below the status pill:

```
citation post-check rejected this narration
primary reason: quote-mismatch

• quote-mismatch at tree.go:166-178
• quote-mismatch at tree.go:181-189
```

The narration body is replaced with a small "_Could not verify a full explanation for this span._" placeholder. **You never see a confident-sounding paragraph that the system couldn't verify.** That's the whole point.

This is the difference between dora and an LLM-first knowledge-graph tool: a wrong narration becomes a visible failure, not an invisible hallucination.

## 6. Ask scoped questions with chat

Each step has a **chat** button. Type a question — answers go through the same citation pipeline, scoped to the current step's span. If the LLM can't ground its answer, you get the same degraded placeholder + failure card.

## 7. Inspect failures + iterate

When a span degrades repeatedly:

- Check the `failures` list: which citation failed and why (`no-citations`, `wrong-file`, `range-outside-span`, `file-not-found`, `quote-mismatch`).
- Refresh: click **refresh** to bypass the cache and re-run.
- Open the eval: `pnpm --filter @dora/eval run baseline` runs a fixed set of fixtures through the same pipeline so you can measure pass rate.

## 8. What's next

- Try a TypeScript or Python repo. Doc-comment extraction works on `//`, `/** */`, and Python docstrings (`"""..."""`).
- Read [`docs/architecture.md`](architecture.md) for the indexing pipeline.
- Read [`docs/privacy.md`](privacy.md) for what does and does not leave your machine.
- Help test the manifest layer (planned v2) — see the Roadmap section in the main README.

## Troubleshooting

| Symptom                                              | Fix                                                                                           |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `EADDRINUSE` on `serve`                              | Another dora is bound to that port; `lsof -nP -iTCP:7777` to find it, then `kill <pid>`.      |
| Every narration shows `△ degraded · file-not-found`  | Server isn't passing `resolvePath`; rebuild (`pnpm --filter @dora/server build`) and restart. |
| `pyright` / `typescript-language-server` × in doctor | `npm i -g pyright typescript-language-server`.                                                |
| First narration is slow                              | claude-cli cold-starts the OAuth session; second call is much faster.                         |
| Embedding model download hangs                       | Pre-fetch `jina-embeddings-v2-base-code.onnx` and pass `--embed-model-path`.                  |
