import type { LLMProvider } from "@dora/llm";
import type { OutboundCounter } from "./types.js";

export function createOutboundCounter(initialLifetime = 0): OutboundCounter {
  let session = 0;
  let lifetime = initialLifetime;
  return {
    bump() {
      session += 1;
      lifetime += 1;
    },
    session() {
      return session;
    },
    lifetime() {
      return lifetime;
    },
  };
}

export function withCounter(provider: LLMProvider, counter: OutboundCounter): LLMProvider {
  return {
    id: provider.id,
    defaultModelId: provider.defaultModelId,
    async complete(req) {
      counter.bump();
      return provider.complete(req);
    },
    ...(provider.stream ? { stream: provider.stream.bind(provider) } : {}),
  };
}
