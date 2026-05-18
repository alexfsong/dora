import type { DatabaseSync } from "node:sqlite";
import type { LLMProvider } from "@dora/llm";

export interface OutboundCounter {
  bump(): void;
  session(): number;
  lifetime(): number;
}

export interface ServerContext {
  readonly db: DatabaseSync;
  readonly repoPath: string;
  readonly llm: LLMProvider;
  readonly counter: OutboundCounter;
  readonly version: string;
  readonly csrfToken: string;
}

export interface ServerOptions {
  readonly host?: string;
  readonly port?: number;
  readonly context: ServerContext;
  readonly logger?: boolean;
  readonly uiDir?: string;
}
