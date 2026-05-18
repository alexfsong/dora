import type { NodeId } from "../graph/types.js";

export type AbstractionLevel = "L1" | "L2" | "L3" | "L4";

export type EdgeResolution = "static" | "inferred";

export interface SpanRef {
  readonly filePath: string;
  readonly startLine: number;
  readonly startCol: number;
  readonly endLine: number;
  readonly endCol: number;
}

export interface StepEdgeMeta {
  readonly fromSymbolId: NodeId;
  readonly toSymbolId: NodeId;
  readonly kind: string;
  readonly resolution: EdgeResolution;
  readonly candidateTargets?: ReadonlyArray<NodeId>;
  readonly site?: SpanRef;
}

export interface WalkthroughStep {
  readonly id: string;
  readonly entryPointSymbolId: NodeId;
  readonly symbolId: NodeId;
  readonly pathSymbolIds: ReadonlyArray<NodeId>;
  readonly depth: number;
  readonly level: AbstractionLevel;
  readonly span: SpanRef;
  readonly edge?: StepEdgeMeta;
  readonly importance: number;
  readonly pinned: boolean;
  readonly narrationRef?: string;
}

export interface AdapterRoot {
  readonly id: string;
  readonly framework: string;
  readonly adapterSymbolId: NodeId;
  readonly children: ReadonlyArray<string>;
}

export interface WalkthroughPage {
  readonly pageSize: number;
  readonly pageToken: string | null;
  readonly nextPageToken: string | null;
}

export interface Walkthrough {
  readonly id: string;
  readonly entryPointSymbolId: NodeId;
  readonly level: AbstractionLevel;
  readonly steps: ReadonlyArray<WalkthroughStep>;
  readonly adapterRoot?: AdapterRoot;
  readonly page?: WalkthroughPage;
  readonly knobs: ResolvedKnobs;
}

export interface WalkthroughKnobs {
  readonly maxDepth?: number;
  readonly minImportance?: number;
  readonly pins?: ReadonlyArray<NodeId>;
  readonly level?: AbstractionLevel;
}

export interface ResolvedKnobs {
  readonly maxDepth: number;
  readonly minImportance: number;
  readonly pins: ReadonlyArray<NodeId>;
  readonly level: AbstractionLevel;
}

export const DEFAULT_KNOBS: ResolvedKnobs = {
  maxDepth: 8,
  minImportance: 0,
  pins: [],
  level: "L4",
};

export function resolveKnobs(
  input: WalkthroughKnobs,
  defaults: ResolvedKnobs = DEFAULT_KNOBS
): ResolvedKnobs {
  return {
    maxDepth: input.maxDepth ?? defaults.maxDepth,
    minImportance: input.minImportance ?? defaults.minImportance,
    pins: input.pins ?? defaults.pins,
    level: input.level ?? defaults.level,
  };
}
