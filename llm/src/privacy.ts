import type { CompletionRequest, CompletionResponse, LLMProvider } from "./provider.js";

export class PrivacyDeniedError extends Error {
  readonly code = "DORA_LLM_PRIVACY_DENIED";
  constructor(public readonly providerId: string) {
    super(`User declined to send payload to provider "${providerId}"`);
  }
}

export interface PreviewPayload {
  readonly providerId: string;
  readonly modelId: string;
  readonly approxBytes: number;
  readonly system: string;
  readonly user: string;
}

export type ConfirmCallback = (payload: PreviewPayload) => Promise<boolean>;

export interface PrivacyPrefs {
  isSuppressed(): boolean;
  setSuppressed?(value: boolean): void;
}

export interface PrivacyOptions {
  readonly confirm: ConfirmCallback;
  readonly prefs?: PrivacyPrefs;
  readonly sessionState?: { promptedThisSession: boolean };
}

function approxBytes(req: CompletionRequest): number {
  return Buffer.byteLength(req.system, "utf8") + Buffer.byteLength(req.user, "utf8");
}

export function withPrivacyPreview(
  provider: LLMProvider,
  options: PrivacyOptions
): LLMProvider {
  const session = options.sessionState ?? { promptedThisSession: false };
  return {
    id: provider.id,
    defaultModelId: provider.defaultModelId,
    async complete(req: CompletionRequest): Promise<CompletionResponse> {
      const suppressed = options.prefs?.isSuppressed() ?? false;
      if (!suppressed && !session.promptedThisSession) {
        const ok = await options.confirm({
          providerId: provider.id,
          modelId: req.modelId,
          approxBytes: approxBytes(req),
          system: req.system,
          user: req.user,
        });
        if (!ok) throw new PrivacyDeniedError(provider.id);
        session.promptedThisSession = true;
      }
      return provider.complete(req);
    },
    ...(provider.stream ? { stream: provider.stream.bind(provider) } : {}),
  };
}

export function makeInMemoryPrefs(initial = false): PrivacyPrefs & { value: boolean } {
  let v = initial;
  return {
    get value() {
      return v;
    },
    set value(next: boolean) {
      v = next;
    },
    isSuppressed: () => v,
    setSuppressed: (next: boolean) => {
      v = next;
    },
  };
}
