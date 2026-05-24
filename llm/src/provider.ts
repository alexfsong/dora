export interface SpanInput {
  readonly filePath: string;
  readonly startLine: number;
  readonly endLine: number;
  readonly text: string;
}

export interface NeighborRef {
  readonly filePath: string;
  readonly line: number;
  readonly name: string;
  readonly signature?: string;
  readonly docLine?: string;
  readonly kind?: string;
}

export interface WalkPosition {
  readonly idx: number;
  readonly total: number;
  readonly prevName?: string;
  readonly nextName?: string;
}

export interface PromptInput {
  readonly span: SpanInput;
  readonly callers: ReadonlyArray<NeighborRef>;
  readonly callees: ReadonlyArray<NeighborRef>;
  readonly references?: ReadonlyArray<NeighborRef>;
  readonly siblings?: ReadonlyArray<NeighborRef>;
  readonly walkPosition?: WalkPosition;
  readonly moduleSummary?: string;
  readonly docComment?: string;
  readonly strict?: boolean;
  readonly userQuestion?: string;
}

export interface CompletionRequest {
  readonly system: string;
  readonly user: string;
  readonly modelId: string;
  readonly maxTokens?: number;
}

export interface CompletionResponse {
  readonly text: string;
  readonly modelId: string;
  readonly tokensIn?: number;
  readonly tokensOut?: number;
}

export interface LLMProvider {
  readonly id: string;
  readonly defaultModelId: string;
  complete(req: CompletionRequest): Promise<CompletionResponse>;
  stream?(req: CompletionRequest): AsyncIterable<string>;
}

export class MissingProviderError extends Error {
  readonly code = "DORA_LLM_MISSING_PROVIDER";
  constructor(providerId: string) {
    super(`No LLM provider registered for id "${providerId}"`);
  }
}
