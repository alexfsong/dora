# dora

Dora bridges the gap between agents and coders: it helps people fully understand code they own but didn't write. It indexes a repo into a graph on the owner's machine, then an
LLM explains it, and any explanation whose quotes don't match the source is rejected. A public repo: keep private code, names and
paths out of examples, issues and PRs.

## Commands
- Setup: `scripts/agent/setup`
- Verify (build + tests + checks): `scripts/verify`

## Layout
The README's "What lives where" table covers the packages. Two things it doesn't say:
- `cli/src/ingest/ingest.ts` builds the call links, by name only. `lsp/` exists, but indexing doesn't use it yet.
- `server/src/routes/macro.ts` fills the Purpose page by running `scripts/spike-hybrid.mjs`, which calls the `claude` CLI itself,
  outside the provider, privacy and counter code.

## Conventions
- Facts and AI text stay visibly separate in the UI ("from source", "from graph", "verified").
- The same index must give the same walkthrough, byte for byte (`core/src/walkthrough/determinism.test.ts`).
- Never loosen the citation check to make more explanations pass.
- CI also runs `pnpm format:check`, which `scripts/verify` doesn't. Run both.

<!-- agent-kit:start (managed by agent-ops: `ao sync` rewrites this block; edit outside it) -->
## Working in this repo (humans and agents)

**Memory.** Read before you start, and update before you finish:
- `docs/agents/PROGRESS.md`: state, next up, gotchas.
- `docs/agents/DECISIONS.md`: why things are the way they are.
- `docs/agents/journal/`: one entry per session.
- `docs/agents/ROADMAP.md`: goals.

**Work queue.** GitHub issues plus `agent:*` labels; the protocol is in `docs/agents/README.md`. Use `scripts/agent/gh-agent` for GitHub, because `gh issue` and `gh pr` don't work in cloud sessions. Skills: `/milestone`, `/next-task`, `/spec`, `/validate`, `/groom`, `/wrap-up`. Subagents: `verifier`, `reviewer`.

**Definition of done:**
1. `scripts/verify` passes.
2. Commits are on a `claude/<topic>` branch, and the branch is pushed.
3. The PR is opened with `scripts/agent/gh-agent pr --issue <n> ...`.
4. `PROGRESS.md` and a journal entry are updated.

**Decide small things yourself** and list them in the PR. Ask first only about: money or new accounts, secrets, deleting or rewriting data, `ask_first` files (`.claude/agent-kit.json`), letting people in or publishing, or contradicting the roadmap.

Need a person? Use `scripts/agent/gh-agent block <n> "<specific question>"`.

**Never:**
- push to the default branch, force-push, or merge PRs;
- read, print or commit secrets (`.env*`, keys, wallets, tokens, credential stores);
- deploy, publish, or touch real networks or paid services;
- weaken, skip or delete tests or checks to get green;
- edit guardrail files: `.claude/settings*.json`, `.claude/hooks/`, `.claude/guard-patterns`, `scripts/agent/`, `scripts/verify`, `.github/workflows/`.

A guard hook enforces most of this. If it blocks you, don't route around it: ask.
<!-- agent-kit:end -->
