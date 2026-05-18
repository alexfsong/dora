# v0.1 release checklist

Goal: a tag a small group of real users can install and try on their own repos. Not a public launch.

## Code health gates

- [ ] `pnpm install && pnpm -r build` clean from a fresh clone.
- [ ] `pnpm test` — all suites green.
- [ ] `pnpm typecheck` — green across every workspace.
- [ ] `pnpm lint` — clean.
- [ ] `pnpm format:check` — clean.
- [ ] `pnpm bench:check` — accuracy, hallucination, and perf thresholds pass.

## Dogfood

- [ ] `dora index .` on this repo runs to completion and emits a non-empty summary.
- [ ] `dora serve` boots, UI loads at the printed URL, graph renders, source panel slices correctly.
- [ ] `dora walkthrough buildProvider` produces a readable markdown walkthrough.
- [ ] `dora doctor` reports each LSP server, both LLM providers, and the embed model with accurate status.
- [ ] Run all five `examples/` flows end-to-end on a clean machine and they match the documented ballparks.
- [ ] Index one external real-world repo (≥ 10k LOC) of each supported language and visually inspect the L1/L2 maps.

## UX bars

- [ ] First-run embed-model consent prompt appears, the printed size is accurate, and `--embed-model-path` skips the download.
- [ ] First-run narration privacy preview appears, shows the actual payload, and "don't ask again" persists per repo.
- [ ] Stale-narration badge appears when source under a step is edited after the cache entry was written.
- [ ] `inferred` vs `static` edges are visually distinct in the walkthrough player.
- [ ] `dora serve` on port `0` (random) opens the browser correctly; CSRF + origin guards reject a non-loopback request (verify with `curl -H 'Origin: http://example.com'`).
- [ ] Outbound-call counter in the UI footer increments only when narration/chat fires.

## Docs

- [x] `README.md` quickstart (install → index → serve).
- [x] `docs/architecture.md` (contributor design summary).
- [x] `docs/privacy.md` (what leaves the machine, how to disable).
- [x] `examples/` gallery.
- [ ] This file checked in.
- [ ] CHANGELOG.md with `v0.1.0` entry.
- [ ] LICENSE present at repo root.

## Distribution

- [ ] CLI runs from a symlink on `$PATH` (`ln -s "$PWD/cli/dist/index.js" /usr/local/bin/dora` works).
- [ ] `pnpm pack` produces installable tarballs for each workspace, or a smoke-test of `npm install -g` from a local tarball succeeds.
- [ ] Decide whether v0.1 ships as published npm packages, a git tag + manual build, or both. (Default: git tag + manual build; npm publish deferred.)

## Known gaps (acknowledged, not blocking)

- 100k-LOC perf target not validated against a real large fixture. Current harness uses small fixtures (~11 ms cold index). Plan: vendor a large TS repo as a perf-only fixture in `bench/large-fixtures/` (gitignored, downloaded by a script).
- Go accuracy precision pinned at 0.5 because interface-impl edges are unlabelled in `bench/labels/go.json`. Plan: add expected interface-implementation edges to the label set and raise the threshold.
- Hallucination harness uses scripted text, not a live LLM. Plan: wire a recorded-replay suite (cached transcripts) plus an opt-in live-only suite.
- Static-edge resolution still falls back to same-name heuristic when LSP fails. Acceptable for v0.1; raise accuracy thresholds once LSP is on the required path.

## Release procedure

1. Bump `version` in every package.json to `0.1.0`.
2. Update CHANGELOG.md.
3. `pnpm install && pnpm -r build && pnpm test && pnpm bench:check` from a clean clone.
4. `git tag v0.1.0 && git push --tags`.
5. Open GitHub release with the CHANGELOG entry and a copy of the README quickstart.
6. Pick five external testers; collect feedback in a single tracking issue.

## After v0.1

Likely first follow-ups, in priority order:

1. Real large-fixture perf validation.
2. LSP on the required path; raise accuracy thresholds.
3. Live-LLM hallucination harness.
4. AnthropicSDKProvider for users without the Claude CLI.
5. Cross-repo navigation (defer was a v1 non-goal — revisit only after the single-repo UX is solid).
