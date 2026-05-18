import type { DatabaseSync } from "node:sqlite";
import type { NodeId } from "../graph/types.js";
import {
  generateWalkthrough,
  type EntryPointWalkthrough,
  type GenerateOptions,
} from "./generate.js";
import { adapterRootId, walkthroughId } from "./id.js";
import { makeImportanceLookup } from "./db.js";
import type { AdapterRoot, Walkthrough, WalkthroughPage } from "./types.js";

export interface AdapterInput {
  readonly framework: string;
  readonly adapterSymbolId: NodeId;
  readonly children: ReadonlyArray<NodeId>;
}

export interface AdapterPaging {
  readonly pageSize?: number;
  readonly pageToken?: string | null;
}

export interface AdapterResult {
  readonly root: AdapterRoot;
  readonly page: WalkthroughPage;
  readonly walkthroughs: ReadonlyArray<EntryPointWalkthrough>;
}

const DEFAULT_PAGE_SIZE = 50;

function sortChildren(
  children: ReadonlyArray<NodeId>,
  importance: (id: NodeId) => number
): NodeId[] {
  return [...children].sort((a, b) => {
    const ia = importance(a);
    const ib = importance(b);
    if (ia !== ib) return ib - ia;
    return a - b;
  });
}

function decodeToken(token: string | null | undefined): number {
  if (!token) return 0;
  const n = Number.parseInt(token, 10);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

export function generateAdapterWalkthrough(
  db: DatabaseSync,
  input: AdapterInput,
  paging: AdapterPaging = {},
  options: GenerateOptions = {}
): AdapterResult {
  const importance = makeImportanceLookup(db);
  const ordered = sortChildren(input.children, importance);
  const pageSize = paging.pageSize ?? DEFAULT_PAGE_SIZE;
  const offset = decodeToken(paging.pageToken);
  const slice = ordered.slice(offset, offset + pageSize);
  const nextOffset = offset + slice.length;
  const nextPageToken = nextOffset < ordered.length ? String(nextOffset) : null;

  const childWalkthroughs = slice.map((symbolId) => {
    const result = generateWalkthrough(db, symbolId, options);
    return {
      entry: {
        symbolId,
        kind: "adapter-child",
        source: "static" as const,
        framework: input.framework,
      },
      result,
    };
  });

  const root: AdapterRoot = {
    id: adapterRootId(input.framework, input.adapterSymbolId),
    framework: input.framework,
    adapterSymbolId: input.adapterSymbolId,
    children: ordered.map((id) => walkthroughId(id)),
  };

  return {
    root,
    page: {
      pageSize,
      pageToken: paging.pageToken ?? null,
      nextPageToken,
    },
    walkthroughs: childWalkthroughs,
  };
}

export function wrapWithAdapterRoot(
  root: AdapterRoot,
  page: WalkthroughPage,
  childWalkthrough: Walkthrough
): Walkthrough {
  return { ...childWalkthrough, adapterRoot: root, page };
}
