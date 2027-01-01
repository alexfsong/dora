# Roadmap

Humans own this file; agents propose changes in PRs. `/groom` turns roadmap items into issues.

**What it's for** (the owner, 2026-12-30): help people understand a codebase, without any chance of misinformation. Agents write code faster
than coders can take it in; Dora closes that gap, until the coder understands the codebase fully.

## Goals
1. **I understand my whole codebase**, not just the part I last looked at, and I can see what's left.
2. **I keep up as agents change it.** What changed, how it works now, and why it was done that way.
3. **It never misinforms me.** It shows what it can prove from the code. When it can't, it says "I couldn't confirm this" instead of guessing.

Everything on this page serves those three. It should work for new coders and experienced ones, and be worth opening for its own sake.

## Milestones

In order: each builds on the one before.

- [ ] **Traces you can rely on** (goal 3). Today calls are linked by name alone, and about a third of the links in Dora's own TypeScript are
  wrong. Done when a link is shown only if the language's own tools (compiler or language server) confirm it, anything else says "couldn't
  tell", and a trace follows the order the code runs, with the conditions that lead to each call. A check in CI compares links with
  known answers for Python and TypeScript, and one wrong link fails it. How many calls it couldn't tell is shown, and should shrink.
- [ ] **Explanations worth reading, with nothing made up** (goals 1, 3). Today the model sees one function at a time, so it restates the
  code, and "verified" only means the quotes are real. [A prototype did much better](research/2026-12-30-explanations.md). Done when Dora
  explains a function, a flow and the whole system, each built from the one below: what it's for, what happens and why, and what would
  surprise me. Every claim points to its lines, and a separate check, which didn't write it, tries to prove it wrong. What fails is left
  out and listed as an open question. Summaries are checked too, not only the parts they're built from. An explanation disappears when any code it relied on changes. Test: false claims planted in
  explanations are caught, and in 100 published claims checked by hand, none is wrong.
- [ ] **A path through the whole codebase** (goal 1). Today Dora explains what you click and keeps no record of it. Done when it lays
  out an order that covers every subsystem, I can stop and pick it up another day, and a map shows what I've covered and what's
  left.
- [ ] **Understood, not just read** (goals 1, 3). At the end of each part, a few questions about how the code behaves and what would break
  if it changed. Only questions whose answer the code proves are asked. Done when the map fills in from answers instead of clicks, and
  a missed question leads back to the right code.
- [ ] **Keep up with the agents** (goals 2, 3). Point Dora at a branch or pull request: what changed in reading order, what calls it, and
  the reasons the agent gave, quoted as the agent's words and checked against the code. Where the two disagree, it says so. Parts I'd
  understood that changed are marked to revisit. Done when the owner has reviewed a real agent PR this way on a phone.

## Ideas / someday
- A "this is wrong" button: the claim is pulled, and becomes a test.
- Run the code's tests and use what really happened as evidence, for calls that reading can't settle.
- My own notes on the code, which survive re-indexing and are marked when the code under them changes.
- More languages, each only once its links pass the same check.
