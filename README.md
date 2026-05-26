# Dora

**Read code through verified anchors, not regenerated prose.**

Dora indexes a repo into a deterministic graph (tree-sitter + LSP + PageRank + Louvain), then narrates symbols and call-paths with an LLM that is _constrained_ to cite real source spans. Every explanation is rejected at post-check if its quotes don't match the file byte-for-byte (with a small whitespace + line-window tolerance). No quote, no explanation.

Status: **v0.7 preview**. Python / TypeScript / JavaScript / Go. Local-first — index, embeddings, and provider calls all happen on your machine (claude-cli or Ollama).

## The wedge

Most code-comprehension tools fall into one of two camps:

- **Visual-only** (Sourcetrail, CodeSee): show structure, leave you to interpret it.
- **LLM-first knowledge graphs** (Understand-Anything, RAG chatbots like Cody / Greptile / Cursor): generate plain-English summaries from scratch each run. Fast to set up; the summaries drift from reality and you can't tell when they're wrong.

Dora sits between the two. The graph is built deterministically from the code; narration is added as a _separate layer_ that must cite the graph. The result:

| Property                                 | Most KG / RAG tools                  | Dora                                                   |
| ---------------------------------------- | ------------------------------------ | ------------------------------------------------------ |
| How the graph is built                   | LLM agents scan files                | tree-sitter + LSP + PageRank, deterministic            |
| How narration is grounded                | summary written by LLM               | LLM output rejected if quotes don't match real source  |
| Doc-comments / docstrings                | not surfaced                         | extracted per symbol, rendered alongside LLM commentary |
| Persistence of human edits / claims      | regenerated each run                 | (v2, planned) per-claim YAML manifest, supersedes-chain |
| Substrate                                | JSON blob, regenerated               | SQLite + sqlite-vec, queryable, incremental             |
| Privacy                                  | depends on host plugin / provider    | local-first, single configurable LLM call per narration |
| Walkthrough order                        | LLM-decided                          | deterministic BFS over PageRank-ranked graph, stable IDs |

The unfair version: if our citation post-check rejects a narration, you get a small "could not verify" placeholder with the failure reason — not a confident-sounding paragraph that's secretly wrong.

## What you actually do with it

1. `dora index /path/to/repo` — parses the repo, builds the graph + embeddings into `<repo>/.dora/index.db`. Incremental on re-run.
2. `dora serve -C /path/to/repo` — opens a local UI.
3. In the UI, pick any symbol. You get three layers, top to bottom:
   - **Signature + doc-comment** (extracted from source — ground truth, always trustworthy)
   - **Callers / callees / sibling symbols in the same subsystem** (from the graph — deterministic)
   - **Narration** (LLM, with verified citations + a "verified / degraded" status pill)
4. **Design view** shows the repo as a graph of subsystems (Louvain clusters labeled by role: `feature`, `plumbing`, `data`, `command-surface`, `adapter`, `long-tail-fallback`). Click a subsystem to drill into its members and ghost-edges to neighbors.
5. **Walkthrough player** steps through call paths in dependency order, narrating each step with the same citation-verified pipeline.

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

Alias the CLI:

```bash
ln -s "$PWD/cli/dist/index.js" /usr/local/bin/dora
dora doctor
```

**New?** Walk through the 10-minute end-to-end in [`docs/tutorial.md`](docs/tutorial.md).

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

## How verification actually works

For every span sent to the LLM, the narration prompt requires inline citations in the form:

````
> path/to/file.go:120-128
```
<verbatim quote from those lines>
```
````

After the LLM returns, `checkCitations` (in `llm/src/citations.ts`) does, for each citation:

1. **wrong-file** — citation must point at `span.filePath`.
2. **range-outside-span** — citation range must fall inside the span being narrated.
3. **file-not-found** — citation path must resolve on disk.
4. **quote-mismatch** — citation quote must match `source[startLine..endLine]` after normalization (trim leading + trailing whitespace per line, collapse internal whitespace runs, drop blank leading/trailing lines), _or_ appear within a ±5-line window of the cited range. The window relaxation accepts LLMs that quote correctly but miscount the start line by 1–2 (e.g. dropping a leading comment); it still rejects fabricated content.

If any citation fails, we retry once with a stricter prompt. If the retry also fails, the narration is replaced with a small "could not verify" placeholder labeled with the failure reason (`no-citations`, `wrong-file`, `range-outside-span`, `file-not-found`, `quote-mismatch`). The UI shows the placeholder, the failure reason, and a red-bordered failure card listing each rejected citation — so a user reading along can see where the LLM tried to fabricate and the system caught it.

There's a reproducible eval at `eval/` covering 8 chi spans across difficulty buckets (trivial / small / rich / cryptic / tricky / false-friend). `pnpm --filter @dora/eval run baseline` re-runs against a live server and writes `eval/baseline.json`.

## What lives where

| Package          | Purpose                                                                                                                   |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `cli/`           | `dora` binary, config cascade, ingestion orchestrator                                                                     |
| `core/`          | CodeIndex (SQLite + sqlite-vec) schema, graph, scoring, walkthrough engine                                                |
| `parsers/`       | tree-sitter grammars + tags.scm queries + doc-comment extraction for py/ts/js/go                                          |
| `lsp/`           | LSP client pool (pyright, typescript-language-server, gopls)                                                              |
| `llm/`           | `LLMProvider` interface, Claude-CLI + Ollama providers, prompts, citation post-check, narration cache, embedding registry |
| `server/`        | Fastify on `127.0.0.1`, SSE narration, CSRF + origin guards                                                               |
| `ui/`            | Vite + React UI: Purpose / Design / Implementation tabs, walkthrough player, source panel, chat                            |
| `bench/`         | perf + accuracy + scripted hallucination harnesses; `pnpm bench:check` is the CI gate                                     |
| `eval/`          | live-LLM citation eval against fixed fixtures with expected status / cites / mentions                                     |
| `test-fixtures/` | tiny py/ts/go fixtures used by tests and harnesses                                                                        |
| `openspec/`      | change proposals + capability specs                                                                                       |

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

## Privacy

The index and embeddings stay on disk. The **only** thing that leaves your machine is the narration payload sent to the LLM provider you configured, and the first such call per session triggers a preview showing exact bytes/span before sending. See [`docs/privacy.md`](docs/privacy.md).

## Roadmap

Shipped (v0.7):
- Deterministic graph + PageRank + Louvain subsystems (`v0.1`)
- Citation-verified narration + retry-on-failure (`v0.1`)
- Per-symbol doc-comment ingestion + UI surface (`v0.4`)
- Rich narration context: caller/callee/reference/sibling digests + walk position (`v0.5`)
- Failure-reason surfacing in UI (`v0.5`)
- Loosened post-check with window relaxation; 8/8 eval baseline on chi (`v0.7`)
- Design view with subsystem-level graph, drill-down, filter chips, directory fallback (`v0.3`)
- Abstraction-level tabs: Purpose / Design / Implementation (`v0.3`)

Planned (v1.x / v2):
- **Manifest layer**: per-claim YAML files under `.dora/manifest/` with confidence tiers, supersedes-chain, code-SHA stamping, provenance. Hand-editable; survives re-indexes.
- **Dora-forks**: community-shareable manifests via sibling git repos (`<owner>/<repo>-dora`), with CODEOWNERS-driven maintainer recognition.
- **Hierarchical clustering** (L1/L2/L3 Louvain resolutions) with stable cluster IDs via content-hash.
- **Multi-signal edges**: import / type-rel / test-cov / doc-topic / git-coedit / name-pat fed into the clustering input.
- Tool-use loop for narrate (provider compat work first).

See `docs/architecture.md` and the design plan in `openspec/changes/` for detail.

## Contributing

```bash
pnpm test         # vitest across the workspace (170+ tests)
pnpm typecheck    # tsc -r noEmit
pnpm lint         # eslint
pnpm bench:check  # accuracy + hallucination + perf gates
pnpm --filter @dora/eval run baseline  # live-LLM citation eval (needs a running server)
```

OpenSpec is the source of truth for design intent. Run `npx -y @fission-ai/openspec@latest list` to see active changes.

## Status / known gaps

- Static-edge resolution falls back to a same-name heuristic when LSP isn't available (`resolution = inferred` on those edges).
- 100k-LOC perf target is not validated against a real large fixture yet.
- Hallucination harness in `bench/` uses scripted text; the live-LLM eval in `eval/` is the actual quality gate.
- N7 (provider tool-use loop) deferred; manifest layer (v2) is the larger pending work.
