# Roadmap

Humans own this file; agents propose changes in PRs. `/groom` turns roadmap items into issues.

*First draft, 2026-12-30, from the README, the original proposal in `openspec/` and a run on real repos. The owner hasn't
edited it yet.*

## Goals
1. **I understand the code I own, even when agents wrote it.** Agents write code faster than anyone can read it. Dora is how
   the person who ships it still knows how it works.
2. **Everything it says can be checked.** Facts come from the code, explanations quote it, and a guess is called a guess.
3. **It runs on my machine.** Nothing leaves it before I've seen what.
4. **It works for new coders and experienced ones**, and is worth opening for its own sake.

## Milestones

In order: first make what's there true, then build on it.

- [ ] **It keeps its privacy promise** (goal 3). `docs/privacy.md` says the first AI call in a session shows what will be sent.
  Only `dora explain` does that: in the UI, opening the Purpose page calls Claude without asking, and the footer still says
  "outbound: 0". Done when every AI call from the UI asks first and is counted, "don't ask again" works per repo, and the
  README and `docs/privacy.md` describe only what's true.
- [ ] **The facts are facts** (goal 2). Calls are linked by name alone, so `text.slice()` links to any function called `slice`.
  On Dora's own TypeScript, about a third of the links are wrong. Done when links follow imports and the language servers,
  library calls link to nothing, links never cross between languages, tests don't count as entry points, walkthroughs show
  names instead of "symbol 189", and a check in CI measures at least 95% of links right on Python and TypeScript.
- [ ] **A guided read of a change** (goal 1). Point Dora at a branch or pull request and get what changed in reading order, what
  calls it, and why it matters, with every claim quoting the code. Readable on a phone. Done when the owner has reviewed a
  real agent PR this way.
- [ ] **Check that I've got it** (goals 1, 4). After a walkthrough, a few questions about how the code behaves, checked against
  the source. Dora remembers what I've understood and says when that code has changed since.
- [ ] **Someone else can try it in one command** (goal 4). Installing needs no clone or build, the Purpose page doesn't depend on
  a script outside the package, and a stranger gets through the tutorial in 10 minutes. The owner decides when to publish.

## Ideas / someday
- Notes that survive re-indexing (the "manifest layer" in the README), then sharing them between people ("Dora-forks").
- Search by meaning. The embedding model is downloaded today, but nothing is stored or searched with it.
- Clusters at several zoom levels, and more signals than calls (imports, types, tests, files changed together).
- Letting the model look up more code while it explains. More languages.
