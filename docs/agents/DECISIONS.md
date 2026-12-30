# Decisions

Append-only. One entry per decision someone might later question.

## 2026-12-30: Make what's there true before adding features (proposed)
- **Decision:** the first two milestones fix the privacy promise and the call links. New features come after.
- **Why:** the project's claim is that its facts can be trusted. A guided read of a change would build on links that are wrong
  about a third of the time.
- **How that was measured:** Dora indexed its own code at `3cdc299`, and each link in a TypeScript file was compared with what the
  TypeScript compiler says is called. Of 646 links it could judge, 427 were right and 219 wrong; 190 of the wrong ones were
  really calls into a library. Another 65 of the 920 links in the whole index join Python and TypeScript files.
- **Alternatives considered:** the manifest layer the README names as next. It saves claims about the code, so it needs them right first.
