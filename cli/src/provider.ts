import { createClaudeCliProvider, createOllamaProvider, type LLMProvider } from "@dora/llm";
import type { DoraConfig } from "./config.js";

export class UnknownProviderError extends Error {
  constructor(id: string) {
    super(`unknown provider "${id}"`);
  }
}

export function buildProvider(cfg: DoraConfig): LLMProvider {
  switch (cfg.provider) {
    case "claude-cli":
      return createClaudeCliProvider({
        ...(cfg.modelId ? { modelId: cfg.modelId } : {}),
        ...(cfg.claudeBin ? { bin: cfg.claudeBin } : {}),
      });
    case "ollama":
      return createOllamaProvider({
        ...(cfg.modelId
          ? { modelId: cfg.modelId }
          : cfg.ollamaModel
            ? { modelId: cfg.ollamaModel }
            : {}),
        ...(cfg.ollamaBaseUrl ? { baseUrl: cfg.ollamaBaseUrl } : {}),
      });
    default: {
      const _exhaustive: never = cfg.provider;
      throw new UnknownProviderError(_exhaustive);
    }
  }
}
