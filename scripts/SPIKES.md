# Spike notes — macro-subsystem discovery

Settled algorithm: **`spike-hybrid.mjs` (hybrid v3)**.

Validated across three repos before promoting to backend. The four baseline spikes (`spike-folder`, `spike-acdc`, `spike-topics`, `spike-llm`) are kept here as the evidence trail — each represents one family of approaches we evaluated.

---

## The problem

Reader opens dora on a repo. Question: "where do I start, what does this thing do, what are its parts?"

Today dora ships PageRank + Louvain communities + entry points, but a flat list of 22 communities is not a macro overview. Need to discover a small set of **named, role-typed subsystems** with recognizable architecture words ("router-core", "middleware-chain", "pr-issue-commands") regardless of repo size, language, or layout style.

## What we tried (four families)

| Spike              | Family                                                                                           | Strength                                                                                   | Weakness                                                                                                    |
| ------------------ | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| `spike-folder.mjs` | Pure deterministic — folder structure as architecture                                            | Cheapest, transparent, near-perfect when folders ARE the architecture (chi 5.4% cross-cut) | Scales with directory depth — bimodal: great on flat repos, mediocre on deep monorepos (dora 39% cross-cut) |
| `spike-acdc.mjs`   | Pattern-based (Tzerpos & Holt 2000) — detect Support Library / Dominator / Source File subgraphs | Captures real architectural roles                                                          | Names subsystems after impl symbols (`dominator:Mount`); scales linearly (cli/cli → 504 subs)               |
| `spike-topics.mjs` | Lexical — TF-IDF over identifier tokens                                                          | Surfaces concern vocabulary (chi: `mux`/`tree`/`compress`, gh: `pr`/`repo`/`run`)          | 60-80% cross-cut — lexical fights call graph; useful as enrichment, not partition                           |
| `spike-llm.mjs`    | LLM partition with verification                                                                  | Recognizable names, sub-linear in repo size (7-8 subs regardless)                          | Top-K by PR misses CLI command surface; only labels 1-30% of symbols                                        |

Each spike has the same output shape (subsystems → coverage → cross-coupling → meta) so they diff side-by-side. Outputs land under `<repo>/.dora/spike-*.md`.

## The hybrid (v3) — `spike-hybrid.mjs`

Combines what each baseline did well:

1. **Diverse sample (cap 300)** — top-80 PR global + top-2/file + top-3/dir + top-50 entry points. Forces both plumbing AND command-surface symbols into LLM input. Closes pure-LLM's CLI blind spot.
2. **Role-typed LLM prompt** — each subsystem must declare `plumbing | command-surface | adapter | feature | data`. Target 10-16 subsystems, ≥70% coverage. Claude-cli JSON response.
3. **Multi-format resolver** — handles four LLM output formats seen in practice: bare name, `file::name`, `file:name`, `` `name` (kind) @ path ``. Strips backticks/quotes/parens. **0 hallucinations across three repos** with this resolver.
4. **Placement passes** for symbols the LLM didn't claim, in order:
   - Dir-dominator (deep-tree repos: a sub with ≥2 members in dir, ≥50% share)
   - File-dominator (flat-root repos: any sub with ≥1 member in same file)
   - Basename token overlap with sub name (file has no LLM members but its basename matches)
   - Else: dir-fallback subsystem (`dir:<path>`)
5. **Token-overlap fold** — orphan dir-fallback subsystems whose path tokens overlap an LLM sub name get folded in (e.g. `pkg/cmd/extension` → `extension-feature`).
6. **Topic enrichment** — each subsystem gets a 3-token TF-IDF profile from members' identifier vocabulary.

## Three-repo evidence

| Repo                            | symbols | LLM subs | dir-fallback | LLM placement | Hallucinations |
| ------------------------------- | ------- | -------- | ------------ | ------------- | -------------- |
| chi (Go lib, flat)              | 213     | 14       | 0            | ~100%         | 0              |
| gin (Go lib, flat-root)         | 627     | 16       | 0            | ~100%         | 0              |
| cli/cli (Go CLI, deep monorepo) | 4359    | 16       | 15           | ~83%          | 0              |

**Subsystem count is sub-linear in repo size** (14 → 16 → 16 for 20× scale). That's the property a macro overview needs.

**Naming quality is consistent across repos:**

- chi: `middleware-chain`, `router-core`, `radix-tree`, `request-context`, `compression`, `recovery`, `request-id`, `auth`, ...
- gin: `binding`, `render`, `engine-core`, `request-context`, `json-codec`, `form-mapping`, `validator`, ...
- cli/cli: `pr-issue-commands`, `codespaces-adapter`, `skills-feature`, `attestation-feature`, `http-api-client`, `git-client`, `prompter`, `iostreams-and-text`, ...

All recognizable to a maintainer.

## Usage

```bash
# 4 baselines (no LLM call)
node scripts/spike-folder.mjs /path/to/repo
node scripts/spike-acdc.mjs /path/to/repo
node scripts/spike-topics.mjs /path/to/repo

# Pure LLM (one claude-cli call, top-60 by PR)
node scripts/spike-llm.mjs /path/to/repo

# Hybrid v3 — settled algorithm (one claude-cli call, ~300 sampled symbols)
node scripts/spike-hybrid.mjs /path/to/repo

# Replay verification without re-spending tokens
node scripts/spike-llm.mjs /path/to/repo --resp=/path/to/repo/.dora/spike-llm.raw.json
node scripts/spike-hybrid.mjs /path/to/repo --resp=/path/to/repo/.dora/spike-hybrid.raw.json
```

Exclusions: set `SPIKE_EXCLUDE` env var. Default: `_examples/,_test.go` (Go-flavoured). For TS: `.test.ts,.spec.ts,/dist/,node_modules`.

## Known caveats

- Coverage % in the script output double-counts when a placement pass re-claims an already-LLM-placed symbol. Real placement is correct (`assigned` map matches row count). Cosmetic; fix on port.
- 16% of cli/cli's symbols remain in dir-fallback subsystems (gh's `gist`, `label`, `status`, `copilot`, `release/download`, etc.). These are genuine standalone command areas — a 2nd LLM pass over the dir-fallback set would name them.
- Not yet tested on Python or TypeScript monorepos. Resolver may need extra formats; placement may need stem-matching for plurals (e.g. `pkg/extensions` ↔ subsystem `extension-feature`).
- LLM output is non-deterministic — partitions can shift slightly between runs. Stable subsystem identity needs content-hash IDs (see the layered comprehension plan in `~/.claude/plans/`).

## Promotion plan

Port `spike-hybrid.mjs` to TS as `core/src/cluster/macro.ts` + `server/src/routes/macro.ts` + UI consumer in `OverviewView`. Cosmetic display fix + 2nd-pass for residual dir-fallback. OpenSpec change to follow once promoted.
