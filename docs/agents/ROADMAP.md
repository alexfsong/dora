# Roadmap

Humans own this file; agents propose changes in PRs. `/groom` turns roadmap items into issues.

**What it's for** (the owner, 2026-12-30): bridge the intelligence gap between agents and coders. An agent that wrote the code knows how
it works and why; the coder who owns it should too. The aim is to understand the codebase fully.

## Goals
1. **I understand my whole codebase**, not just the part I last looked at, and I can see what's left.
2. **I keep up as agents change it.** What changed, how it works now, and why it was done that way.
3. **Everything it says can be checked.** Facts come from the code, explanations quote it, and a guess is called a guess.
4. **It runs on my machine.** Nothing leaves it before I've seen what.

It should work for new coders and experienced ones, and be worth opening for its own sake.

## Milestones

In order: first make what's there true, because understanding built on wrong facts is worse than none.

- [ ] **It keeps its privacy promise** (goal 4). `docs/privacy.md` says the first AI call in a session shows what will be sent.
  Only `dora explain` does that: in the UI, opening the Purpose page calls Claude without asking, and the footer still says
  "outbound: 0". Done when every AI call from the UI asks first and is counted, "don't ask again" works per repo, and the
  README and `docs/privacy.md` describe only what's true.
- [ ] **The facts are facts** (goal 3). Calls are linked by name alone, so `text.slice()` links to any function called `slice`.
  On Dora's own TypeScript, about a third of the links are wrong. Done when links follow imports and the language servers,
  library calls link to nothing, links never cross between languages, tests don't count as entry points, walkthroughs show
  names instead of "symbol 189", and a check in CI measures at least 95% of links right on Python and TypeScript.
- [ ] **A path through the whole codebase** (goal 1). Today Dora explains what you click and keeps no record of it. Done when it lays
  out an order that covers every subsystem, I can stop and pick it up another day, and a map shows what I've covered and what's
  left.
- [ ] **Understood, not just read** (goal 1). At the end of each part, a few questions about how the code behaves and what would break
  if it changed, checked against the source. Done when the map fills in from answers instead of clicks, and a missed question
  leads back to the right code.
- [ ] **Keep up with the agents** (goal 2). Point Dora at a branch or pull request: what changed in reading order, what calls it, and
  the reasons the agent gave in its PR, commits and decision notes, linked to the lines they explain. Parts I'd understood that
  changed are marked to revisit. Done when the owner has reviewed a real agent PR this way on a phone.
- [ ] **Someone else can try it in one command.** Installing needs no clone or build, the Purpose page doesn't depend on a script
  outside the package, and a stranger gets through the tutorial in 10 minutes. The owner decides when to publish.

## Ideas / someday
- Notes that survive re-indexing (the "manifest layer" in the README), then sharing them between people ("Dora-forks").
- Let agents ask Dora too, so the agent and the coder work from the same map.
- Search by meaning. The embedding model is downloaded today, but nothing is stored or searched with it.
- Clusters at several zoom levels, and more signals than calls (imports, types, tests, files changed together).
- Letting the model look up more code while it explains. More languages.
