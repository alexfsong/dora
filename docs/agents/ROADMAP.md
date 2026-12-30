# Roadmap

Humans own this file; agents propose changes in PRs. `/groom` turns roadmap items into issues.

**What it's for** (the owner, 2026-12-30): bridge the intelligence gap between agents and coders. An agent that wrote the code knows how
it works and why; the coder who owns it should too. The aim is to understand the codebase fully.

## Goals
1. **I understand my whole codebase**, not just the part I last looked at, and I can see what's left.
2. **I keep up as agents change it.** What changed, how it works now, and why it was done that way.
3. **Everything it says can be checked.** Facts come from the code, explanations quote it, and a guess is called a guess.
4. **It runs on my machine**, and its docs describe only what it really does.

It should work for new coders and experienced ones, and be worth opening for its own sake.

## Milestones

In order: first make what's there true, because understanding built on wrong facts is worse than none.

- [ ] **Traces that follow the code** (goal 3). Today calls are linked by name alone, and about a third of the links in Dora's own
  TypeScript are wrong. A walkthrough lists functions by importance, not in the order they run. Done when links follow imports and
  the language servers, library calls link to nothing, a trace shows calls in the order they run with the conditions that lead to
  them, and a check in CI measures at least 95% of links right on Python and TypeScript.
- [ ] **Explanations worth reading** (goals 1, 3). Today the model sees one function and must not say anything beyond it, so it
  restates the code. [A prototype did much better](research/2026-12-30-explanations.md). Done when Dora explains at three
  levels, each built from the one below: a function, a flow, the whole system. Each says what it's for, what happens and why, and
  what would surprise the owner, with short links to lines instead of pasted code. A second pass checks that each line supports its
  claim, and Dora points out where the docs and the code disagree. Judged by whether a reader can then answer questions about the
  code, not by whether the quotes match.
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
- **Decide what to promise about privacy.** An early design doc promised to preview every AI call. The owner never decided that, and only
  `dora explain` does it. Suggested: drop the preview, and say plainly that explanations send code to the model you chose.
- Notes that survive re-indexing (the "manifest layer" in the README), then sharing them between people ("Dora-forks").
- Let agents ask Dora too, so the agent and the coder work from the same map.
- Search by meaning. The embedding model is downloaded today, but nothing is stored or searched with it.
- Clusters at several zoom levels, and more signals than calls (imports, types, tests, files changed together).
- Letting the model look up more code while it explains. More languages.
