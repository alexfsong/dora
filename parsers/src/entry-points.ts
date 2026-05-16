import type { Node, Tree } from "web-tree-sitter";
import type { SupportedLanguage } from "./language.js";
import type { EntryPoint } from "./types.js";
import { spanFromNode } from "./span.js";

function walk(node: Node, visit: (n: Node) => boolean | void): void {
  const stack: Node[] = [node];
  while (stack.length) {
    const n = stack.pop()!;
    const recurse = visit(n);
    if (recurse === false) continue;
    for (let i = n.namedChildCount - 1; i >= 0; i--) {
      const c = n.namedChild(i);
      if (c) stack.push(c);
    }
  }
}

function detectPythonEntryPoints(tree: Tree): EntryPoint[] {
  const out: EntryPoint[] = [];
  walk(tree.rootNode, (n) => {
    if (n.type !== "if_statement") return;
    const cond = n.childForFieldName("condition");
    if (!cond) return;
    const text = cond.text.replace(/\s+/g, "");
    if (text === '__name__=="__main__"' || text === "__name__=='__main__'") {
      out.push({
        kind: "python-main",
        symbolName: "__main__",
        span: spanFromNode(n),
      });
      return false;
    }
  });

  // @app.route / @app.get / @app.post / FastAPI router decorators
  walk(tree.rootNode, (n) => {
    if (n.type !== "decorated_definition") return;
    const def = n.childForFieldName("definition");
    if (!def || def.type !== "function_definition") return;
    const nameNode = def.childForFieldName("name");
    if (!nameNode) return;
    for (let i = 0; i < n.namedChildCount; i++) {
      const child = n.namedChild(i);
      if (!child || child.type !== "decorator") continue;
      const decoratorText = child.text;
      const flask = /@\w+\.route\b/.test(decoratorText);
      const fastapi = /@\w+\.(get|post|put|delete|patch|head|options)\b/i.test(decoratorText);
      if (flask) {
        out.push({
          kind: "flask-route",
          framework: "flask",
          symbolName: nameNode.text,
          span: spanFromNode(def),
        });
        return;
      }
      if (fastapi) {
        out.push({
          kind: "fastapi-route",
          framework: "fastapi",
          symbolName: nameNode.text,
          span: spanFromNode(def),
        });
        return;
      }
    }
  });

  return out;
}

function detectGoEntryPoints(tree: Tree, source: string): EntryPoint[] {
  // Only mark `func main` as entry point if the file is in `package main`.
  const packageMatch = /^\s*package\s+(\w+)/m.exec(source);
  if (!packageMatch || packageMatch[1] !== "main") return [];

  const out: EntryPoint[] = [];
  walk(tree.rootNode, (n) => {
    if (n.type !== "function_declaration") return;
    const name = n.childForFieldName("name");
    if (name?.text === "main") {
      out.push({
        kind: "go-main",
        symbolName: "main",
        span: spanFromNode(n),
      });
    }
  });
  return out;
}

export function detectEntryPoints(
  lang: SupportedLanguage,
  tree: Tree,
  source: string
): EntryPoint[] {
  switch (lang) {
    case "python":
      return detectPythonEntryPoints(tree);
    case "go":
      return detectGoEntryPoints(tree, source);
    default:
      return [];
  }
}
