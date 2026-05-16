import type { DatabaseSync } from "node:sqlite";
import { buildGraph, type Graph, type GraphEdge, type NodeId } from "./types.js";

export interface BuildOptions {
  readonly edgeKinds?: ReadonlyArray<string>;
}

interface EdgeRow {
  from_symbol_id: number;
  to_symbol_id: number;
  kind: string;
}

function loadEdges(db: DatabaseSync, edgeKinds?: ReadonlyArray<string>): GraphEdge[] {
  const rows =
    edgeKinds && edgeKinds.length > 0
      ? (db
          .prepare(
            `SELECT from_symbol_id, to_symbol_id, kind FROM edges WHERE kind IN (${edgeKinds
              .map(() => "?")
              .join(",")})`
          )
          .all(...edgeKinds) as unknown as EdgeRow[])
      : (db
          .prepare(`SELECT from_symbol_id, to_symbol_id, kind FROM edges`)
          .all() as unknown as EdgeRow[]);
  return rows.map((r) => ({ from: r.from_symbol_id, to: r.to_symbol_id, kind: r.kind }));
}

function loadSymbolIds(db: DatabaseSync): NodeId[] {
  const rows = db.prepare(`SELECT id FROM symbols`).all() as unknown as { id: number }[];
  return rows.map((r) => r.id);
}

export function loadSymbolGraph(db: DatabaseSync, opts: BuildOptions = {}): Graph {
  const nodes = loadSymbolIds(db);
  const edges = loadEdges(db, opts.edgeKinds);
  return buildGraph(nodes, edges);
}

export function loadCallGraph(db: DatabaseSync): Graph {
  return loadSymbolGraph(db, { edgeKinds: ["call"] });
}

export function loadImportGraph(db: DatabaseSync): Graph {
  return loadSymbolGraph(db, { edgeKinds: ["import"] });
}
