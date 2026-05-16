import type { LspClient } from "./client.js";
import { LspError, type EdgeResolution, type LspLocation, type LspSpan } from "./types.js";

export interface SymbolRef {
  readonly id: string;
  readonly path: string;
  readonly span: LspSpan;
}

export interface SymbolLocator {
  findEnclosingSymbol(path: string, line: number, col: number): SymbolRef | null;
}

export interface ResolvedSymbolEdge {
  readonly toSymbolId: string;
  readonly resolution: EdgeResolution;
  readonly location: LspLocation;
}

export interface ResolveResult {
  readonly edges: readonly ResolvedSymbolEdge[];
  readonly degraded: boolean;
  readonly warning?: string;
}

export interface ResolveReferencesInput {
  readonly client: LspClient;
  readonly locator: SymbolLocator;
  readonly path: string;
  readonly source: string;
  readonly line: number;
  readonly col: number;
}

export async function resolveDefinitionAsEdges(
  input: ResolveReferencesInput
): Promise<ResolveResult> {
  return resolveImpl(input, (c) => c.definition(input.path, input.line, input.col));
}

export async function resolveReferencesAsEdges(
  input: ResolveReferencesInput
): Promise<ResolveResult> {
  return resolveImpl(input, (c) => c.references(input.path, input.line, input.col));
}

async function resolveImpl(
  input: ResolveReferencesInput,
  fetch: (c: LspClient) => Promise<LspLocation[]>
): Promise<ResolveResult> {
  const { client, locator, path, source } = input;
  try {
    await client.ensureOpen(path, source);
    const locs = await fetch(client);
    const edges: ResolvedSymbolEdge[] = [];
    for (const loc of locs) {
      const sym = locator.findEnclosingSymbol(loc.path, loc.span.startLine, loc.span.startCol);
      if (sym) {
        edges.push({ toSymbolId: sym.id, resolution: "static", location: loc });
      }
    }
    return { edges, degraded: false };
  } catch (err) {
    const message =
      err instanceof LspError ? `${err.code}: ${err.message}` : (err as Error).message;
    return { edges: [], degraded: true, warning: message };
  }
}
