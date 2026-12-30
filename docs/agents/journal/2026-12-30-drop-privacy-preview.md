# 2026-12-30: The privacy preview is gone

- The docs promised a preview before the first AI call of a session. The owner never decided that, and only `dora explain` did it. The
  preview, `--yes` and `privacy.rememberConsent` are removed, and `docs/privacy.md` now says what is really sent.
- Checking the docs turned up two false claims. "Use Ollama and no traffic leaves the machine" was wrong: the Purpose page always calls
  Claude. And the footer's "outbound" count is always 0, because `serve.ts` counts calls on one counter and shows another.
  Neither is fixed here; the first is now documented.
