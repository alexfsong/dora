# Better explanations: what a prototype showed

One flow (`narrate` in `llm/src/narrate.ts`), the same model, one run each. A demonstration, not a benchmark.

## Why today's fall flat
- The prompt allows only what's visible in one function, so anything about its helpers becomes "not visible here", and why becomes a paraphrase.
- Every paragraph must paste a quote, so most of the page is code the reader already has open.
- A walkthrough goes breadth first by importance, so its steps aren't in the order the code runs.
- The Purpose page groups functions from their names and calls. It never reads their code.
- The eval checks quotes and a few expected words. All 8 cases pass, and none measures whether the text helps.

## What the prototype did
1. **Trace:** from the starting function, follow each call to its real definition (TypeScript compiler), in run order, three levels
   deep, noting the `if`, loop or `catch` around it.
2. **Explain the whole trace as one story**, with the code of every function on it. The prompt is below.
3. **Check the evidence:** every `[file:line "words"]` was compared with the source. All 14 matched here, and all 18 in the overview.
4. **Go up a level:** short notes on three flows, plus the README, became one overview of the system.

It found things worth fixing: failed explanations are cached, so `dora explain` never tries them again (the web UI has a refresh button); "verified" means the quotes are real, not
that the explanation is right; indexing isn't incremental, though the README says so; and subsystems are folder paths, not
Louvain clusters, because no import links are ever stored.

**A summary can turn a true claim false.** The prototype said failures stick until the saved entry is replaced or removed, which is right. The
first version of this note shortened that to "they never get another try", which is wrong: refresh removes the entry. So each level of
explanation needs its own check, not only the lowest.

**Not tested:** other languages, large flows, the cost on a big repo, and whether readers understand more.

## The prompt
```text
You explain how a piece of software works to the person who owns it but didn't write it. They can read code. Your job is to give them the understanding its author has: why it exists, how it behaves when it runs, and what would surprise them.

You get a TRACE (what calls what, in the order it runs, with the conditions) and the CODE of every function on it, with line numbers. Explain the behavior of the whole trace as one story. Don't narrate functions one by one, and don't restate what a line plainly says.

Write in plain English, full sentences, short paragraphs, in this shape:
**In one breath.** What it's for and the idea behind it, 2-3 sentences.
**What happens.** Numbered steps in the order it runs. Each step says what happens to the data and why that step is there. Fold trivial helpers into the step they serve. Give the branches that change the outcome.
**Worth knowing.** Two to four things the owner would only learn by tracing it: hidden rules, consequences across functions, things that look odd or may be bugs, what breaks if a piece changes.
**Check yourself.** One question whose answer needs the whole trace, then the answer.

Evidence: after each claim put [file:line "a few exact words from that line"]. The words must be copied exactly from that line. When you infer something the code doesn't state, such as a motive, start that sentence with "Probably". Never present a guess as a fact. Under 450 words, not counting evidence.
```

## Before
> `narrate` validates the input span, reads the provider's default model id, and builds a first prompt from the input.
>
> > llm/src/narrate.ts:101-103
> ```ts
>   ensureSpan(input.span);
>   const modelId = provider.defaultModelId;
>   const firstPrompt = buildNodeNarrationPrompt(input);
> ```
>
> If `opts.cache` is set, it looks for a stored narration using a key built from the cache options, model id, first prompt's version, and span text. On a hit, it returns the stored text and status with `attempts: 0`, re-extracting the citations from that text, and never reaches the `narrateOnce` calls.
>
> > llm/src/narrate.ts:115-123
> ```ts
>       const cited = extractCitations(hit.narration);
>       return {
>         text: hit.narration,
>         status: hit.status,
>         modelId,
>         promptVersion: firstPrompt.version,
>         attempts: 0,
>         citations: cited,
>       };
> ```
>
> Otherwise it calls `narrateOnce` with the first prompt. If the check passes, it builds a `"verified"` result with `attempts: 1`, stores it when a cache is configured, and returns it. What the check validates internally is `not visible here`.
>
> > llm/src/narrate.ts:127-136
> ```ts
>   const first = await narrateOnce(provider, firstPrompt, modelId, input.span, opts);
>   if (first.check.ok) {
>     const result: NarrationResult = {
>       text: first.text,
>       status: "verified",
>       modelId,
>       promptVersion: firstPrompt.version,
>       attempts: 1,
>       citations: first.check.citations,
>     };
> ```
>
> If the first check fails, it retries once with a prompt built using `strict: true`. A passing retry is also returned as `"verified"`, with `attempts: 2`, and is cached under the retry prompt's version. The earlier lookup uses only `firstPrompt.version`; whether the two versions differ, and so whether that lookup can find a retry entry, is `not visible here`.
>
> > llm/src/narrate.ts:148-150
> ```ts
>   const retryPrompt = buildNodeNarrationPrompt({ ...input, strict: true });
>   const second = await narrateOnce(provider, retryPrompt, modelId, input.span, opts);
>   if (second.check.ok) {
> ```
>
> If both attempts fail, it takes the reason from the second check's first failure. Without one, it uses `"no-citations"` when there are no citations, or `"unknown"` otherwise. It passes that reason to `degraded` and attaches the second check's failures to the result; the text and status `degraded` produces are `not visible here`.
>
> > llm/src/narrate.ts:170-176
> ```ts
>   const reason =
>     second.check.failures[0]?.reason ??
>     (second.check.citations.length === 0 ? "no-citations" : "unknown");
>   const fallback: NarrationResult = {
>     ...degraded(input.span, modelId, reason),
>     failures: second.check.failures,
>   };
> ```
>
> The fallback is also cached when a cache is configured, under its own `promptVersion`, and then returned. Only its text and status are passed as stored values, not the `failures` list.
>
> > llm/src/narrate.ts:177-185
> ```ts
>   if (opts.cache) {
>     putNarration(
>       opts.cache.db,
>       buildCacheKey(opts.cache, modelId, fallback.promptVersion, input.span.text),
>       fallback.text,
>       fallback.status
>     );
>   }
>   return fallback;
> ```

## After
> **In one breath.** This asks a language model to explain a piece of code, but trusts the answer only if its quotes match the source file. The model gets two tries. After that you get an honest placeholder instead of an unverified explanation.
>
> **What happens.**
>
> 1. **Refuse empty input.** A span without a path or text throws immediately [llm/src/narrate.ts:41 "!span.filePath || !span.text"].
>
> 2. **Build the prompt.** It contains the code, its line range, callers and callees, plus any optional context supplied. The model is told to cite everything [llm/src/prompts.ts:81 "Cite every claim per the rules above."].
>
> 3. **Try the cache, if supplied.** The key combines the step or symbol ID, a hash of the code, the model and the prompt version. A hit returns the stored text without calling the model or rechecking quotes; only the citation list is rebuilt [llm/src/narrate.ts:115 "extractCitations(hit.narration)"].
>
> 4. **Ask, then check.** A citation is a path and line range followed by a fenced quote. Each must name the right file, stay inside the span, and match the file's text. By default, a quote found within five lines of the cited range also passes [llm/src/citations.ts:167 "c.quote, 5)"]. No citations, or one bad one, fails the whole answer [llm/src/citations.ts:173 "ok: failures.length === 0"].
>
> 5. **Retry once if needed.** The second prompt adds a strict note [llm/src/narrate.ts:148 "strict: true"], but doesn't say what went wrong. Whichever attempt passes is cached and returned as "verified".
>
> 6. **Fall back.** After two failures, you get the span's first line and a "could not verify" message [llm/src/narrate.ts:53 "Could not verify a full explanation"]. This is cached too [llm/src/narrate.ts:182 "fallback.status"].
>
> **Worth knowing.**
>
> - **Failures stick.** The cache lookup accepts degraded entries [llm/src/narrate.ts:110 "if (hit) {"]. Two unlucky answers therefore block further attempts until the key changes or the row is replaced or removed. A provider exception isn't caught here, so it caches nothing.
>
> - **"Verified" means the quotes are real, not that the explanation is right.** Nothing compares the prose with the quotes. Malformed citations are skipped rather than failed [llm/src/citations.ts:34 "continue;"], so one valid citation can carry an otherwise uncited answer.
>
> - **Cached text can go stale.** The hash covers only the code [llm/src/narrate.ts:90 "hashContent(spanText)"]. If the code moves down the file or its callers change, the same ID still returns the old line numbers and explanation.
>
> - **Cached failures look different.** A fresh fallback includes a reason and failure details; a cached one has neither, because only text and status are passed to storage [llm/src/narrate.ts:181 "fallback.text"].
>
> **Check yourself.** You improve the strict note's wording but leave the prompt version alone. Will previously degraded spans get another try?
>
> No. Both prompts share one version [llm/src/prompts.ts:85 "version: PROMPT_VERSION"], and the fallback is stored under it [llm/src/narrate.ts:58 "promptVersion: PROMPT_VERSION"]. With the other key parts unchanged, the first lookup finds the old failure and returns before the strict prompt is built. Bumping the version would trigger new attempts, but would also bypass every verified entry stored under the old one.

## The overview
> **The idea.** Dora maps a codebase, then asks a language model to explain pieces of it. The bet is that explanations are safer when the map is computed without a model and every accepted answer must quote real source.
>
> **How it fits together.**
>
> 1. **You index a repo.** The indexer wipes the old tables [ingest.ts:177 "clearRepoTables(opts.db)"], finds supported files, and stores their symbols (functions, types and so on). It is separate so that this work happens before anyone clicks.
> 2. **The linker connects calls to symbols by name.** Same-file matches win [ingest.ts:254 "local.length > 0 ? local : global"], then the first candidate [ingest.ts:256 "candidates[0]!"]. It hands a call graph to scoring.
> 3. **Scoring ranks and groups the code.** PageRank rates importance [ingest.ts:281 "pageRank(callGraph"], Louvain assigns communities [ingest.ts:295 "louvain(importGraph"], and likely entry points are saved [ingest.ts:308 "persistEntryPoints(opts.db, eps"]. The database is the handoff to everything later.
> 4. **You click a function.** The narrator receives its code, line range, callers and callees. It first checks a cache, and a hit skips both the model and the quote check [llm/src/narrate.ts:115 "extractCitations(hit.narration)"].
> 5. **On a miss, the model answers and the citation checker judges.** One bad quote, or no citations, fails the answer [llm/src/citations.ts:173 "ok: failures.length === 0"]. The checker is separate so the model doesn't grade itself.
> 6. **A failure gets one stricter retry, then a placeholder** [llm/src/narrate.ts:53 "Could not verify a full explanation"]. Either outcome is cached.
> 7. **For a walkthrough, the traverser starts at one symbol and moves outward through its calls**, taking important callees first [traverse.ts:31 "return ib - ia"]. It produces ordered steps, which Probably go to the same narrator.
>
> **The decisions that shape it.**
>
> - **Matching calls by name.** This buys simplicity, but when names collide, a call can link to the wrong function. That would distort scores and walkthroughs too.
> - **Checking quotes, not meaning.** This buys a cheap, mechanical test for invented code. However, "verified" doesn't mean the explanation is correct.
> - **Caching failures as well as successes.** This avoids repeated model calls, but two unlucky answers block further attempts [llm/src/narrate.ts:110 "if (hit) {"] until the cache key or entry changes.
>
> **Where the README and the code disagree.**
>
> - **"Incremental on re-run."** Indexing starts by clearing the repo's tables [ingest.ts:177 "clearRepoTables(opts.db)"].
> - **Subsystems are "Louvain clusters."** Louvain needs import links [build.ts:46 "[\"import\"]"], but indexing writes only call links [ingest.ts:258 "\"call\", \"inferred\""]. With none, it returns its starting groups [louvain.ts:42 "m2 === 0"], which are folder paths [louvain.ts:135 "parts.slice(0, depth)"].
> - **Rejections show "the failure reason."** Fresh ones do. Cached ones don't, because only text and status are stored [llm/src/narrate.ts:181 "fallback.text"].
> - **The model must "cite every claim."** The prompt asks for this, but the checker doesn't enforce it: malformed citations are skipped [llm/src/citations.ts:34 "continue;"], so one valid quote can carry uncited prose.
