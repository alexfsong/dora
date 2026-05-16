import { Query, type Node, type Tree } from "web-tree-sitter";
import type { SupportedLanguage } from "./language.js";
import { getParser, loadLanguage } from "./loader.js";
import { TAG_QUERIES } from "./tags.js";
import { spanFromNode } from "./span.js";
import { detectEntryPoints } from "./entry-points.js";
import type {
  ParseResult,
  ParsedReference,
  ParsedSymbol,
  ParseError,
  SymbolKind,
} from "./types.js";

const queryCache = new Map<SupportedLanguage, Query>();

async function getQuery(lang: SupportedLanguage): Promise<Query> {
  let q = queryCache.get(lang);
  if (!q) {
    const language = await loadLanguage(lang);
    q = new Query(language, TAG_QUERIES[lang]);
    queryCache.set(lang, q);
  }
  return q;
}

const DEFINITION_KIND: Record<string, SymbolKind> = {
  "definition.function": "function",
  "definition.class": "class",
  "definition.method": "method",
  "definition.interface": "interface",
  "definition.type": "type",
};

function collectErrors(node: Node): ParseError[] {
  const out: ParseError[] = [];
  const stack: Node[] = [node];
  while (stack.length) {
    const n = stack.pop()!;
    if (n.isError || (n.isMissing && n.type !== "comment")) {
      out.push({ span: spanFromNode(n), nodeType: n.type });
    }
    for (let i = n.childCount - 1; i >= 0; i--) {
      const c = n.child(i);
      if (c) stack.push(c);
    }
  }
  return out;
}

interface MatchGroup {
  readonly definitionNode: Node;
  readonly definitionTag: string;
  readonly nameNode: Node | null;
}

function groupMatches(matches: ReturnType<Query["matches"]>): {
  defs: MatchGroup[];
  refs: ParsedReference[];
} {
  const defs: MatchGroup[] = [];
  const refs: ParsedReference[] = [];
  for (const m of matches) {
    let defNode: Node | null = null;
    let defTag: string | null = null;
    let nameNode: Node | null = null;
    let callNode: Node | null = null;
    let calleeNode: Node | null = null;
    for (const c of m.captures) {
      if (c.name.startsWith("definition.")) {
        defNode = c.node;
        defTag = c.name;
      } else if (c.name === "name") {
        nameNode = c.node;
      } else if (c.name === "reference.call") {
        callNode = c.node;
      } else if (c.name === "callee") {
        calleeNode = c.node;
      }
    }
    if (defNode && defTag) {
      defs.push({ definitionNode: defNode, definitionTag: defTag, nameNode });
    } else if (callNode && calleeNode) {
      refs.push({ name: calleeNode.text, site: spanFromNode(callNode) });
    }
  }
  return { defs, refs };
}

function symbolFromGroup(g: MatchGroup): ParsedSymbol | null {
  const kind = DEFINITION_KIND[g.definitionTag];
  if (!kind) return null;
  const name = g.nameNode?.text ?? "<anonymous>";
  const nameSpan = g.nameNode ? spanFromNode(g.nameNode) : spanFromNode(g.definitionNode);
  return {
    kind,
    name,
    span: spanFromNode(g.definitionNode),
    nameSpan,
  };
}

export interface ParseInput {
  readonly language: SupportedLanguage;
  readonly source: string;
}

export async function parseSource(input: ParseInput): Promise<ParseResult> {
  const parser = await getParser(input.language);
  const tree: Tree = parser.parse(input.source) ?? parseEmptyOrThrow(input.source);
  const query = await getQuery(input.language);
  const matches = query.matches(tree.rootNode);
  const { defs, refs } = groupMatches(matches);
  const symbols: ParsedSymbol[] = [];
  for (const d of defs) {
    const sym = symbolFromGroup(d);
    if (sym) symbols.push(sym);
  }
  const errors = collectErrors(tree.rootNode);
  const entryPoints = detectEntryPoints(input.language, tree, input.source);
  return {
    language: input.language,
    symbols,
    references: refs,
    entryPoints,
    errors,
  };
}

function parseEmptyOrThrow(_source: string): never {
  throw new Error("tree-sitter parse returned null");
}
