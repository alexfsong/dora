# Privacy

Dora's design principle: **the index never leaves your machine**. The only thing that goes over the network is the narration payload sent to the LLM provider you configured, and you see exactly what's about to be sent before the first call of each session.

## What stays local

| Artifact                                                     | Location                                                    | Leaves machine?                                                             |
| ------------------------------------------------------------ | ----------------------------------------------------------- | --------------------------------------------------------------------------- |
| Source code                                                  | your repo                                                   | no                                                                          |
| Parsed AST / spans                                           | in-memory during index                                      | no                                                                          |
| `.dora/index.db` (symbols, edges, spans, embeddings, scores) | `<repo>/.dora/index.db`                                     | no                                                                          |
| Embedding model weights                                      | `~/.dora/models/<modelId>/`                                 | downloaded once from the model's host (Hugging Face by default), then local |
| Narration cache                                              | `narration_cache` table inside `index.db`                   | no                                                                          |
| Privacy preference ("don't ask again")                       | `.dora/preferences.json`                                    | no                                                                          |
| Config                                                       | `~/.config/dora/config.yaml` and `<repo>/.dora/config.yaml` | no                                                                          |

Embedding inference (default `jina-embeddings-v2-base-code` via transformers.js) runs **in-process**. No HTTP call is made to embed your source.

## What leaves your machine

Only narration / chat requests to the LLM provider you configured.

| Provider               | What it sees                                                                                                     | Auth                                                                    |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `claude-cli` (default) | one prompt per request: file path, exact span (the source slice), and immediate callers/callees from the graph   | your local `claude` CLI's OAuth session — no API key required           |
| `ollama`               | same payload, sent over HTTP to your local Ollama daemon at `OLLAMA_BASE_URL` (default `http://localhost:11434`) | none; stays on `localhost` unless you point `OLLAMA_BASE_URL` elsewhere |

`ollama` is local-only by default. `claude-cli` shells out through the official Claude CLI, which uses your Anthropic subscription's OAuth — Dora itself never holds your credentials.

The payload **never** includes:

- Your entire repo or arbitrary chunks of it.
- Files outside the current step's span.
- The embedding vectors.
- Your shell environment, paths outside the repo, or git history.

## Privacy preview

The first narration call of each session opens a confirmation prompt showing:

- The provider id and model.
- The approximate byte count of the request.
- The exact `system` and `user` strings about to be sent.

Decline and the call is aborted with `PrivacyDeniedError`. Accept and the rest of the session reuses the consent.

Per-repo "don't ask again" persists to `.dora/preferences.json` and skips the preview. Set `privacy.rememberConsent: true` in `.dora/config.yaml` to opt in by default.

Implementation: `llm/src/privacy.ts` — `withPrivacyPreview(provider, options)` wraps any `LLMProvider`. The server runs every outgoing call through it.

## Citation post-check

Every narration response is regex-scanned for `file:line-line` references; each one must point to a span that exists in the source. On mismatch we retry once, then degrade to a "signatures-only" response with a stale-narration badge in the UI. This catches "the model invented a function" before it reaches you, regardless of which provider you chose.

## How to disable network calls entirely

- Use `ollama` and keep `OLLAMA_BASE_URL` on `localhost`. No traffic leaves the machine.
- Or skip narration: `dora index` and `dora serve` work fine without an LLM. The walkthrough player just won't fetch narration; the source panel + graph still work.
- Or skip embeddings too: `dora index --no-embed`. The index will still contain symbols, edges, and scores; semantic search is the only thing you lose.

## Outbound counters

`/status` exposes a running count of outbound LLM calls and the active provider id. The UI footer surfaces them. If you ever see the count tick up without your action, file a bug — that's a contract violation.

## Telemetry

There is none. Dora ships with no analytics, no crash reporting, no auto-update check.

## Logs

Server logging is off by default. If you turn it on for debugging (`logger: true` in `createServer`), Fastify logs request URLs and statuses to stdout; **request bodies are not logged**, so narration payloads stay out of logs unless you add a hook that prints them.

## Embedding model download

First `dora index` shows: model id, approximate size, source URL, destination on disk. You can decline; pass `--embed-model-path /path/to/file.onnx` to use a pre-fetched bundle, or `--no-embed` to skip the embedding model entirely.

The download fetches model weights only — no telemetry handshake.

## Removing all state

```bash
rm -rf <repo>/.dora       # per-repo index, prefs, cache
rm -rf ~/.dora            # global model cache
rm -rf ~/.config/dora     # global config
```

That is the whole footprint.
