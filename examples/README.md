# Examples

A gallery of sample repos to point `dora` at. Each is small enough that you can verify by eye what the indexer + walkthrough engine produce. Run them top-to-bottom on a fresh checkout to sanity-check the install.

All commands assume you've built the CLI:

```bash
pnpm install && pnpm -r build
alias dora="node $PWD/cli/dist/index.js"
```

## 1. Self-hosted — dora itself

The repo is its own best fixture. Real TypeScript, real cross-package imports, real entry points.

```bash
dora index .
dora doctor
dora walkthrough buildProvider
dora serve            # opens UI at the printed loopback URL
```

Expected ballpark: ~135 files, ~475 symbols, ~510 edges, ~35 entry points, depending on what's checked in. Walkthrough for `buildProvider` traverses `cli/src/provider.ts → llm/src/providers/claude-cli.ts + ollama.ts`.

## 2. Python — `test-fixtures/py/`

3 files. Exercises `if __name__ == "__main__"` entry detection and relative-import resolution.

```bash
dora index test-fixtures/py
dora walkthrough main --format markdown
```

Expected: one entry point (`app.py:main`). Walkthrough chain: `main → greet → format_greeting`.

## 3. TypeScript — `test-fixtures/ts/`

4 files. Barrel re-export chain (`a.ts → index.ts → b.ts`) — the case where tree-sitter alone can't resolve cross-file references and you actually need typescript-language-server to land `static` edges.

```bash
dora index test-fixtures/ts
dora walkthrough handler
```

The entry point is `handler` (the exported Express-style function in `app.ts`), not `main` — TS fixtures don't have a `main`.

Compare two runs: with `tsserver` reachable (`dora doctor` shows `✓ in PATH` or `✓ cached`) you get `resolution=static` edges; without it, edges fall back to `inferred` via same-name heuristic.

## 4. Go — `test-fixtures/go/`

2 files. Exercises `func main()` detection and interface dispatch — the canonical inferred-edge case (the call site goes through an interface, so static resolution alone can't name the implementing function).

```bash
dora index test-fixtures/go
dora walkthrough main
```

Expected: `main → Greeter.Greet` with the interface-dispatch edge flagged in the walkthrough player.

## 5. Bring your own repo

This is the real test. Point dora at something you maintain and see whether the walkthroughs match how you'd explain the code to a new hire.

```bash
cd ~/your/repo
dora index .
dora serve
```

If a walkthrough is wrong, the most likely causes are (in order): (a) the LSP server for that language isn't installed — check `dora doctor`; (b) the file is in `.gitignore` or `.doraignore`; (c) the call goes through dynamic dispatch / metaprogramming and lands as an `inferred` edge with no resolution.

## Reporting issues from an example

Include:

- `dora doctor` output.
- The exact `dora index` + `dora walkthrough` invocation.
- A few lines from `ingestion_reports` (`sqlite3 .dora/index.db "SELECT * FROM ingestion_reports ORDER BY started_at DESC LIMIT 1"`).
- The walkthrough markdown if it's wrong, with a note on what you expected instead.
