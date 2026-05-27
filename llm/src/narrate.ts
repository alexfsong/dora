import type { DatabaseSync } from "node:sqlite";
import { buildNodeNarrationPrompt, buildScopedChatPrompt, PROMPT_VERSION } from "./prompts.js";
import {
  checkCitations,
  extractCitations,
  type CitationCheckOptions,
  type CitationCheckResult,
} from "./citations.js";
import { getNarration, hashContent, putNarration, type NarrationCacheKey } from "./cache.js";
import type { LLMProvider, PromptInput, SpanInput } from "./provider.js";

export class MissingSpanError extends Error {
  readonly code = "DORA_LLM_MISSING_SPAN";
  constructor() {
    super("Narration request requires a resolved span");
  }
}

export type NarrationStatus = "verified" | "degraded";

export interface NarrationResult {
  readonly text: string;
  readonly status: NarrationStatus;
  readonly modelId: string;
  readonly promptVersion: string;
  readonly attempts: number;
  readonly citations: CitationCheckResult["citations"];
  readonly degradedReason?: string;
  readonly failures?: CitationCheckResult["failures"];
}

export interface NarrateOptions extends CitationCheckOptions {
  readonly maxTokens?: number;
  readonly cache?: {
    readonly db: DatabaseSync;
    readonly stepOrSymbolId: string;
  };
}

function ensureSpan(span: SpanInput | undefined | null): asserts span is SpanInput {
  if (!span || !span.filePath || !span.text) {
    throw new MissingSpanError();
  }
}

function degraded(span: SpanInput, modelId: string, reason: string): NarrationResult {
  const firstLine = span.text.split(/\r?\n/, 1)[0] ?? "";
  const text =
    `> ${span.filePath}:${span.startLine}-${span.endLine}\n` +
    "```\n" +
    firstLine +
    "\n```\n\n" +
    "_Could not verify a full explanation for this span._";
  return {
    text,
    status: "degraded",
    modelId,
    promptVersion: PROMPT_VERSION,
    attempts: 2,
    citations: [],
    degradedReason: reason,
  };
}

async function narrateOnce(
  provider: LLMProvider,
  prompt: { system: string; user: string; version: string },
  modelId: string,
  span: SpanInput,
  opts: NarrateOptions
): Promise<{ text: string; check: CitationCheckResult }> {
  const resp = await provider.complete({
    system: prompt.system,
    user: prompt.user,
    modelId,
    ...(opts.maxTokens !== undefined ? { maxTokens: opts.maxTokens } : {}),
  });
  const check = checkCitations(resp.text, span, opts);
  return { text: resp.text, check };
}

function buildCacheKey(
  cache: NonNullable<NarrateOptions["cache"]>,
  modelId: string,
  promptVersion: string,
  spanText: string
): NarrationCacheKey {
  return {
    stepOrSymbolId: cache.stepOrSymbolId,
    contentHash: hashContent(spanText),
    modelId,
    promptVersion,
  };
}

export async function narrate(
  provider: LLMProvider,
  input: PromptInput,
  opts: NarrateOptions = {}
): Promise<NarrationResult> {
  ensureSpan(input.span);
  const modelId = provider.defaultModelId;
  const firstPrompt = buildNodeNarrationPrompt(input);

  if (opts.cache) {
    const hit = getNarration(
      opts.cache.db,
      buildCacheKey(opts.cache, modelId, firstPrompt.version, input.span.text)
    );
    if (hit) {
      // Cache stores the full LLM text including inline citations; the
      // post-check already ran when this entry was written (the saved status
      // reflects it). Re-extract so the caller (SSE / UI / eval) still sees
      // the citation list on a cache hit.
      const cited = extractCitations(hit.narration);
      return {
        text: hit.narration,
        status: hit.status,
        modelId,
        promptVersion: firstPrompt.version,
        attempts: 0,
        citations: cited,
      };
    }
  }

  const first = await narrateOnce(provider, firstPrompt, modelId, input.span, opts);
  if (first.check.ok) {
    const result: NarrationResult = {
      text: first.text,
      status: "verified",
      modelId,
      promptVersion: firstPrompt.version,
      attempts: 1,
      citations: first.check.citations,
    };
    if (opts.cache) {
      putNarration(
        opts.cache.db,
        buildCacheKey(opts.cache, modelId, firstPrompt.version, input.span.text),
        result.text,
        result.status
      );
    }
    return result;
  }

  const retryPrompt = buildNodeNarrationPrompt({ ...input, strict: true });
  const second = await narrateOnce(provider, retryPrompt, modelId, input.span, opts);
  if (second.check.ok) {
    const result: NarrationResult = {
      text: second.text,
      status: "verified",
      modelId,
      promptVersion: retryPrompt.version,
      attempts: 2,
      citations: second.check.citations,
    };
    if (opts.cache) {
      putNarration(
        opts.cache.db,
        buildCacheKey(opts.cache, modelId, retryPrompt.version, input.span.text),
        result.text,
        result.status
      );
    }
    return result;
  }

  const reason =
    second.check.failures[0]?.reason ??
    (second.check.citations.length === 0 ? "no-citations" : "unknown");
  const fallback: NarrationResult = {
    ...degraded(input.span, modelId, reason),
    failures: second.check.failures,
  };
  if (opts.cache) {
    putNarration(
      opts.cache.db,
      buildCacheKey(opts.cache, modelId, fallback.promptVersion, input.span.text),
      fallback.text,
      fallback.status
    );
  }
  return fallback;
}

export async function chat(
  provider: LLMProvider,
  input: PromptInput,
  opts: NarrateOptions = {}
): Promise<NarrationResult> {
  ensureSpan(input.span);
  if (!input.userQuestion) {
    throw new Error("chat requires userQuestion");
  }
  const modelId = provider.defaultModelId;

  const prompt = buildScopedChatPrompt(input);
  const first = await narrateOnce(provider, prompt, modelId, input.span, opts);
  if (first.check.ok) {
    return {
      text: first.text,
      status: "verified",
      modelId,
      promptVersion: prompt.version,
      attempts: 1,
      citations: first.check.citations,
    };
  }
  const strict = buildScopedChatPrompt({ ...input, strict: true });
  const second = await narrateOnce(provider, strict, modelId, input.span, opts);
  if (second.check.ok) {
    return {
      text: second.text,
      status: "verified",
      modelId,
      promptVersion: strict.version,
      attempts: 2,
      citations: second.check.citations,
    };
  }
  const reason =
    second.check.failures[0]?.reason ??
    (second.check.citations.length === 0 ? "no-citations" : "unknown");
  return { ...degraded(input.span, modelId, reason), failures: second.check.failures };
}
