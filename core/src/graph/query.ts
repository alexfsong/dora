import type { DatabaseSync } from "node:sqlite";
import type { NodeId } from "./types.js";
import type { EntryPointRecord, EntryPointSource } from "./entry-points.js";

export interface PagerankRow {
  readonly symbolId: NodeId;
  readonly score: number;
}

export function getTopByPagerank(db: DatabaseSync, limit: number): PagerankRow[] {
  const rows = db
    .prepare(`SELECT symbol_id, score FROM pagerank_scores ORDER BY score DESC LIMIT ?`)
    .all(limit) as { symbol_id: number; score: number }[];
  return rows.map((r) => ({ symbolId: r.symbol_id, score: r.score }));
}

export function getPagerank(db: DatabaseSync, symbolId: NodeId): number | null {
  const row = db.prepare(`SELECT score FROM pagerank_scores WHERE symbol_id = ?`).get(symbolId) as
    | { score: number }
    | undefined;
  return row?.score ?? null;
}

export function getCommunityMembers(db: DatabaseSync, communityId: number): NodeId[] {
  const rows = db
    .prepare(`SELECT symbol_id FROM communities WHERE community_id = ?`)
    .all(communityId) as { symbol_id: number }[];
  return rows.map((r) => r.symbol_id);
}

export function getCommunityOf(db: DatabaseSync, symbolId: NodeId): number | null {
  const row = db
    .prepare(`SELECT community_id FROM communities WHERE symbol_id = ?`)
    .get(symbolId) as { community_id: number } | undefined;
  return row?.community_id ?? null;
}

export function getEntryPoints(db: DatabaseSync): EntryPointRecord[] {
  const rows = db.prepare(`SELECT symbol_id, kind, source, framework FROM entry_points`).all() as {
    symbol_id: number;
    kind: string;
    source: string;
    framework: string | null;
  }[];
  return rows.map((r) => ({
    symbolId: r.symbol_id,
    kind: r.kind,
    source: r.source as EntryPointSource,
    ...(r.framework !== null ? { framework: r.framework } : {}),
  }));
}

export interface NeighborRow {
  readonly symbolId: NodeId;
  readonly kind: string;
  readonly resolution: string;
}

export function getNeighbors(
  db: DatabaseSync,
  symbolId: NodeId,
  direction: "out" | "in" | "both"
): NeighborRow[] {
  const out: NeighborRow[] = [];
  if (direction === "out" || direction === "both") {
    const rows = db
      .prepare(`SELECT to_symbol_id, kind, resolution FROM edges WHERE from_symbol_id = ?`)
      .all(symbolId) as { to_symbol_id: number; kind: string; resolution: string }[];
    for (const r of rows)
      out.push({ symbolId: r.to_symbol_id, kind: r.kind, resolution: r.resolution });
  }
  if (direction === "in" || direction === "both") {
    const rows = db
      .prepare(`SELECT from_symbol_id, kind, resolution FROM edges WHERE to_symbol_id = ?`)
      .all(symbolId) as { from_symbol_id: number; kind: string; resolution: string }[];
    for (const r of rows)
      out.push({ symbolId: r.from_symbol_id, kind: r.kind, resolution: r.resolution });
  }
  return out;
}
