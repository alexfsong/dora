# @dora/eval

LLM narration eval harness. Hits a running `dora serve` over SSE, scores each fixture against expected status / citations / mentions.

## Run

```bash
# server must be running, e.g.:
node cli/dist/index.js serve -C /tmp/chi --port 7777

# from repo root:
pnpm --filter @dora/eval run run               # writes runs/latest.json
pnpm --filter @dora/eval run baseline          # writes baseline.json
```

Flags: `--fixtures <path>`, `--repo <path>`, `--server <url>`, `--out <path>`, `--concurrency <n>`.

## Fixture format

`fixtures/chi-spans.jsonl` — one JSON object per line:

```json
{"id":"...","bucket":"...","stepOrSymbolId":"...","span":{"filePath":"...","startLine":N,"endLine":N,"text":"..."},"expect":{"status":"verified|degraded","mustCite":[{"path":"..."}],"mustNotCite":[{"path":"..."}],"mustMention":["..."]}}
```

`span.text` can be the sentinel `"<load-from-file>"` — runner loads the lines from `--repo`.

Buckets: `trivial | small | rich | cryptic | tricky | false-friend`.

## Baseline

`baseline.json` captures today's behavior. Re-run after changing post-check rules (N6) or context budget; diff vs baseline shows regressions and improvements.
