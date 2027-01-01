# Decisions

Append-only. One entry per decision someone might later question.

## 2026-12-30: Make what's there true before adding features (proposed)
- **Decision:** right call links and run-order traces come first, then better explanations, because each builds on the one before.
- **Why:** the project's claim is that its facts can be trusted. A guided read of a change would build on links that are wrong
  about a third of the time.
- **How that was measured:** Dora indexed its own code at `3cdc299`, and each link in a TypeScript file was compared with what the
  TypeScript compiler says is called. Of 646 links it could judge, 427 were right and 219 wrong; 190 of the wrong ones were
  really calls into a library. Another 65 of the 920 links in the whole index join Python and TypeScript files.
- **Alternatives considered:** the manifest layer the README names as next. It saves claims about the code, so it needs them right first.

## 2026-12-30: Trace the code, and read the docs only as claims (proposed)
- **Decision:** keep the original idea that explanations come from tracing code, not from Markdown. Docs, commits and PRs can say why
  something was done, labeled as what someone claimed.
- **Why:** on Dora itself, traces showed four things the README gets wrong or leaves out. An explanation based on the README would have
  repeated them.
- **What changes:** the unit is a whole flow, not one function. Showing the model one span and forbidding anything beyond it is what made
  the explanations restate the code.

## 2026-12-30: Leave it out rather than guess (proposed)
- **Decision:** the owner's bar is no misinformation. Links are shown only when the language's own tools confirm them. A claim that a
  separate check can't support is left out of the explanation and listed as an open question.
- **What this can and can't promise:** links and run order come from tools, so they can be tested against known answers. Explanations are
  written by a model, and no check makes those certain. The checks make a wrong claim rare, and the lines beside it let the
  reader catch it. Dora must never say otherwise.
- **What it costs:** shorter explanations, visible gaps, and more model use for the check. The prototype's "Probably..." lines would go.
- **Replaces:** the earlier target of 95% right links. One in twenty wrong is still misinformation.
- **Alternatives considered:** labeling guesses as guesses (people remember the guess, not the label).
