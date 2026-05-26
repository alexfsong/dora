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

function stripCommentSyntax(s: string): string {
  // Block comments: /* ... */ (single or multi-line)
  let t = s.trim();
  if (t.startsWith("/*")) {
    t = t.slice(2);
    if (t.endsWith("*/")) t = t.slice(0, -2);
    return t
      .split(/\r?\n/)
      .map((line) => line.replace(/^\s*\*\s?/, "").trimEnd())
      .join("\n")
      .trim();
  }
  // Line comments: //, #, ;; strip leading marker per line.
  return t
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(\/\/+|#+|;+)\s?/, "").trimEnd())
    .join("\n")
    .trim();
}

const WRAPPER_NODE_TYPES = new Set([
  // Python
  "decorated_definition",
  // TS / JS — `export function foo()`, `export default class X`, etc.
  "export_statement",
  "export_default_declaration",
  "export_named_declaration",
  // TS — `export const foo = ...` lowers to a lexical_declaration child
  // inside an export_statement; the inner declarator wraps in declaration nodes
  // worth treating as the "real" thing whose previous sibling holds the doc.
]);

function effectiveDefRoot(defNode: Node): Node {
  // Walk up through wrappers so we can look at the comment that precedes the
  // whole definition (e.g. `// doc\nexport function foo() {}` — the comment is
  // the previousSibling of `export_statement`, not of `function_declaration`).
  let n: Node = defNode;
  while (n.parent && WRAPPER_NODE_TYPES.has(n.parent.type)) n = n.parent;
  return n;
}

function stripPyStringQuotes(s: string): string {
  let t = s.trim();
  // Strip optional u/r/b prefixes.
  t = t.replace(/^[uUrRbB]{0,2}/, "");
  // Triple quotes
  for (const q of ['"""', "'''"]) {
    if (t.startsWith(q) && t.endsWith(q) && t.length >= q.length * 2) {
      return t.slice(q.length, -q.length).trim();
    }
  }
  for (const q of ['"', "'"]) {
    if (t.startsWith(q) && t.endsWith(q) && t.length >= 2) {
      return t.slice(1, -1).trim();
    }
  }
  return t;
}

function extractPythonDocstring(defNode: Node): string | undefined {
  // Python convention: docstring is the first statement inside the function/class
  // body, a bare string literal. tree-sitter-python structure:
  //   function_definition / class_definition
  //     ...
  //     block
  //       expression_statement
  //         string
  //           string_content "..."
  for (let i = 0; i < defNode.childCount; i++) {
    const child = defNode.child(i);
    if (!child || child.type !== "block") continue;
    const firstStmt = child.firstNamedChild;
    if (!firstStmt || firstStmt.type !== "expression_statement") return undefined;
    const stringNode = firstStmt.firstNamedChild;
    if (!stringNode || stringNode.type !== "string") return undefined;
    const stripped = stripPyStringQuotes(stringNode.text);
    return stripped.length > 0 ? stripped : undefined;
  }
  return undefined;
}

function extractDocComment(defNode: Node): string | undefined {
  const root = effectiveDefRoot(defNode);
  let sib = root.previousSibling;
  const parts: string[] = [];
  while (sib && sib.type === "comment") {
    parts.unshift(stripCommentSyntax(sib.text));
    sib = sib.previousSibling;
  }
  if (parts.length > 0) {
    const joined = parts.join("\n").trim();
    if (joined.length > 0) return joined;
  }
  // Python docstring fallback: bare string as first stmt in body.
  if (defNode.type === "function_definition" || defNode.type === "class_definition") {
    return extractPythonDocstring(defNode);
  }
  return undefined;
}

function symbolFromGroup(g: MatchGroup): ParsedSymbol | null {
  const kind = DEFINITION_KIND[g.definitionTag];
  if (!kind) return null;
  const name = g.nameNode?.text ?? "<anonymous>";
  const nameSpan = g.nameNode ? spanFromNode(g.nameNode) : spanFromNode(g.definitionNode);
  const doc = extractDocComment(g.definitionNode);
  return {
    kind,
    name,
    span: spanFromNode(g.definitionNode),
    nameSpan,
    ...(doc ? { docComment: doc } : {}),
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
