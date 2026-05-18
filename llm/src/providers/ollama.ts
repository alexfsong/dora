import type { CompletionRequest, CompletionResponse, LLMProvider } from "../provider.js";

export interface OllamaOptions {
  readonly baseUrl?: string;
  readonly modelId?: string;
  readonly fetchFn?: typeof fetch;
  readonly timeoutMs?: number;
}

const DEFAULT_BASE = "http://localhost:11434";
const DEFAULT_MODEL = "llama3.2";

interface OllamaChatResponse {
  readonly message?: { readonly role: string; readonly content: string };
  readonly prompt_eval_count?: number;
  readonly eval_count?: number;
  readonly error?: string;
}

export class OllamaError extends Error {
  readonly code = "DORA_LLM_OLLAMA";
  constructor(
    message: string,
    public readonly status: number,
    public readonly body?: string
  ) {
    super(message);
  }
}

export function createOllamaProvider(options: OllamaOptions = {}): LLMProvider {
  const baseUrl = (options.baseUrl ?? DEFAULT_BASE).replace(/\/$/, "");
  const modelId = options.modelId ?? DEFAULT_MODEL;
  const fetchFn = options.fetchFn ?? fetch;

  return {
    id: "ollama",
    defaultModelId: modelId,
    async complete(req: CompletionRequest): Promise<CompletionResponse> {
      const body = {
        model: req.modelId,
        stream: false,
        messages: [
          { role: "system", content: req.system },
          { role: "user", content: req.user },
        ],
        ...(req.maxTokens ? { options: { num_predict: req.maxTokens } } : {}),
      };
      const controller = options.timeoutMs ? new AbortController() : undefined;
      const timer =
        controller && options.timeoutMs
          ? setTimeout(() => controller.abort(), options.timeoutMs)
          : undefined;
      try {
        const resp = await fetchFn(`${baseUrl}/api/chat`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
          ...(controller ? { signal: controller.signal } : {}),
        });
        if (!resp.ok) {
          const text = await resp.text();
          throw new OllamaError(
            `Ollama HTTP ${resp.status}: ${text.slice(0, 200)}`,
            resp.status,
            text
          );
        }
        const data = (await resp.json()) as OllamaChatResponse;
        if (data.error) {
          throw new OllamaError(`Ollama error: ${data.error}`, resp.status, data.error);
        }
        const text = (data.message?.content ?? "").trimEnd();
        const result: CompletionResponse = {
          text,
          modelId: req.modelId,
          ...(data.prompt_eval_count !== undefined ? { tokensIn: data.prompt_eval_count } : {}),
          ...(data.eval_count !== undefined ? { tokensOut: data.eval_count } : {}),
        };
        return result;
      } finally {
        if (timer) clearTimeout(timer);
      }
    },
  };
}
