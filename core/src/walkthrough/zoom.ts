import type { DatabaseSync } from "node:sqlite";
import { getCommunityOf } from "../graph/query.js";
import { pickEntrySurfaceTop } from "./community.js";
import { generateWalkthrough, type GenerateOptions, type GenerateResult } from "./generate.js";
import type { AbstractionLevel, WalkthroughStep } from "./types.js";

const ORDER: ReadonlyArray<AbstractionLevel> = ["L1", "L2", "L3", "L4"];

function nextLevel(level: AbstractionLevel): AbstractionLevel | null {
  const idx = ORDER.indexOf(level);
  if (idx < 0 || idx >= ORDER.length - 1) return null;
  return ORDER[idx + 1] ?? null;
}

export interface ZoomFailure {
  readonly reason: "already-deepest" | "no-community" | "no-entry-surface";
}

export type ZoomResult =
  | { readonly ok: true; readonly child: GenerateResult }
  | { readonly ok: false; readonly failure: ZoomFailure };

export function zoomIn(
  db: DatabaseSync,
  step: WalkthroughStep,
  options: GenerateOptions = {}
): ZoomResult {
  const next = nextLevel(step.level);
  if (next === null) return { ok: false, failure: { reason: "already-deepest" } };

  if (next === "L4") {
    // L3 step → L4 child rooted at the same symbol.
    const child = generateWalkthrough(db, step.symbolId, {
      ...options,
      knobs: { ...(options.knobs ?? {}), level: "L4" },
    });
    return { ok: true, child };
  }

  // L1 → L2 or L2 → L3: resolve community of step.symbolId, pick representative.
  const communityId = getCommunityOf(db, step.symbolId);
  if (communityId === null) return { ok: false, failure: { reason: "no-community" } };

  const top = pickEntrySurfaceTop(db, communityId);
  if (top === null) return { ok: false, failure: { reason: "no-entry-surface" } };

  const child = generateWalkthrough(db, top.symbolId, {
    ...options,
    knobs: { ...(options.knobs ?? {}), level: next },
  });
  return { ok: true, child };
}
