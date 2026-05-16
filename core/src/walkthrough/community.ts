import type { DatabaseSync } from "node:sqlite";
import type { NodeId } from "../graph/types.js";

export interface CommunityMember {
  readonly symbolId: NodeId;
  readonly score: number;
}

export function getCommunityEntrySurface(
  db: DatabaseSync,
  communityId: number
): CommunityMember[] {
  const rows = db
    .prepare(
      `SELECT s.id AS symbol_id, COALESCE(p.score, 0) AS score
         FROM symbols s
         JOIN communities c ON c.symbol_id = s.id
    LEFT JOIN pagerank_scores p ON p.symbol_id = s.id
        WHERE c.community_id = ?
          AND EXISTS (
            SELECT 1 FROM edges e
            JOIN communities co ON co.symbol_id = e.from_symbol_id
            WHERE e.to_symbol_id = s.id AND co.community_id != ?
          )
        ORDER BY score DESC, symbol_id ASC`
    )
    .all(communityId, communityId) as { symbol_id: number; score: number }[];
  return rows.map((r) => ({ symbolId: r.symbol_id, score: r.score }));
}

export function getCommunityTop(db: DatabaseSync, communityId: number): CommunityMember | null {
  const row = db
    .prepare(
      `SELECT s.id AS symbol_id, COALESCE(p.score, 0) AS score
         FROM symbols s
         JOIN communities c ON c.symbol_id = s.id
    LEFT JOIN pagerank_scores p ON p.symbol_id = s.id
        WHERE c.community_id = ?
        ORDER BY score DESC, symbol_id ASC
        LIMIT 1`
    )
    .get(communityId) as { symbol_id: number; score: number } | undefined;
  if (!row) return null;
  return { symbolId: row.symbol_id, score: row.score };
}

export function pickEntrySurfaceTop(
  db: DatabaseSync,
  communityId: number
): CommunityMember | null {
  const surface = getCommunityEntrySurface(db, communityId);
  if (surface.length > 0) return surface[0] ?? null;
  return getCommunityTop(db, communityId);
}
