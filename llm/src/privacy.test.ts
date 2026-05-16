import { describe, expect, it } from "vitest";
import {
  PrivacyDeniedError,
  makeInMemoryPrefs,
  withPrivacyPreview,
  type ConfirmCallback,
  type PreviewPayload,
} from "./privacy.js";
import type { CompletionRequest, LLMProvider } from "./provider.js";

function makeBase(): { provider: LLMProvider; calls: () => number } {
  let count = 0;
  return {
    provider: {
      id: "fake",
      defaultModelId: "fake-model",
      async complete(_req: CompletionRequest) {
        count += 1;
        return { text: "ok", modelId: "fake-model" };
      },
    },
    calls: () => count,
  };
}

const baseReq: CompletionRequest = {
  system: "rules go here",
  user: "payload",
  modelId: "fake-model",
};

describe("withPrivacyPreview", () => {
  it("prompts on first call and proceeds when confirmed", async () => {
    const base = makeBase();
    let prompted = 0;
    const confirm: ConfirmCallback = async (p: PreviewPayload) => {
      prompted += 1;
      expect(p.providerId).toBe("fake");
      expect(p.approxBytes).toBeGreaterThan(0);
      return true;
    };
    const wrapped = withPrivacyPreview(base.provider, { confirm });
    await wrapped.complete(baseReq);
    await wrapped.complete(baseReq);
    expect(prompted).toBe(1);
    expect(base.calls()).toBe(2);
  });

  it("throws PrivacyDeniedError when user declines", async () => {
    const base = makeBase();
    const wrapped = withPrivacyPreview(base.provider, {
      confirm: async () => false,
    });
    await expect(wrapped.complete(baseReq)).rejects.toBeInstanceOf(PrivacyDeniedError);
    expect(base.calls()).toBe(0);
  });

  it("skips prompt when prefs suppressed", async () => {
    const base = makeBase();
    let prompted = 0;
    const prefs = makeInMemoryPrefs(true);
    const wrapped = withPrivacyPreview(base.provider, {
      confirm: async () => {
        prompted += 1;
        return true;
      },
      prefs,
    });
    await wrapped.complete(baseReq);
    await wrapped.complete(baseReq);
    expect(prompted).toBe(0);
    expect(base.calls()).toBe(2);
  });

  it("shares session state across multiple instances when passed in", async () => {
    const base = makeBase();
    let prompted = 0;
    const confirm: ConfirmCallback = async () => {
      prompted += 1;
      return true;
    };
    const session = { promptedThisSession: false };
    const a = withPrivacyPreview(base.provider, { confirm, sessionState: session });
    const b = withPrivacyPreview(base.provider, { confirm, sessionState: session });
    await a.complete(baseReq);
    await b.complete(baseReq);
    expect(prompted).toBe(1);
  });
});
