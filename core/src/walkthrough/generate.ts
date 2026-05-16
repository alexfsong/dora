import type { DatabaseSync } from "node:sqlite";
import { loadCallGraph } from "../graph/build.js";
import type { GraphEdge, NodeId } from "../graph/types.js";
import { getEntryPoints } from "../graph/query.js";
import type { EntryPointRecord } from "../graph/entry-points.js";
import { makeEdgeMetaLookup, makeImportanceLookup, makeSpanLookup } from "./db.js";
import { walkthroughId } from "./id.js";
import { resolvePinPaths } from "./pin.js";
import { traverse } from "./traverse.js";
import {
  DEFAULT_KNOBS,
  resolveKnobs,
  type ResolvedKnobs,
  type Walkthrough,
  type WalkthroughKnobs,
} from "./types.js";

export interface GenerateOptions {
  readonly knobs?: WalkthroughKnobs;
  readonly defaults?: ResolvedKnobs;
}

export interface GenerateResult {
  readonly walkthrough: Walkthrough;
  readonly unreachablePins: ReadonlyArray<NodeId>;
}

export function generateWalkthrough(
  db: DatabaseSync,
  entryPointSymbolId: NodeId,
  options: GenerateOptions = {}
): GenerateResult {
  const callGraph = loadCallGraph(db);
  const knobs = resolveKnobs(options.knobs ?? {}, options.defaults ?? DEFAULT_KNOBS);

  const importance = makeImportanceLookup(db);
  const spanOf = makeSpanLookup(db);
  const edgeMetaDb = makeEdgeMetaLookup(db);
  const edgeMeta = (e: GraphEdge) => edgeMetaDb(e.from, e.to, e.kind);

  const { forcedNodes, unreachable } = resolvePinPaths(callGraph, entryPointSymbolId, knobs.pins);

  const steps = traverse({
    callGraph,
    entryPointSymbolId,
    importance,
    spanOf,
    edgeMeta,
    knobs,
    forcedNodes,
    level: knobs.level,
  });

  return {
    walkthrough: {
      id: walkthroughId(entryPointSymbolId),
      entryPointSymbolId,
      level: knobs.level,
      steps,
      knobs,
    },
    unreachablePins: unreachable,
  };
}

export interface EntryPointWalkthrough {
  readonly entry: EntryPointRecord;
  readonly result: GenerateResult;
}

export function generateAllEntryPoints(
  db: DatabaseSync,
  options: GenerateOptions = {}
): EntryPointWalkthrough[] {
  const entries = getEntryPoints(db);
  return entries.map((entry) => ({
    entry,
    result: generateWalkthrough(db, entry.symbolId, options),
  }));
}
