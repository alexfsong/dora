import { describe, expect, test } from "vitest";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { detectLanguage } from "./language.js";
import { parseSource } from "./parse.js";
import type { SupportedLanguage } from "./language.js";

async function parseFixture(path: string) {
  const lang = detectLanguage(path) as SupportedLanguage;
  expect(lang).not.toBeNull();
  const source = await readFile(path, "utf8");
  return parseSource({ language: lang, source });
}

describe("parseSource", () => {
  test("python fixture: app.py", async () => {
    const r = await parseFixture(resolve("test-fixtures/py/app.py"));
    expect(r.language).toBe("python");

    const fnNames = r.symbols.filter((s) => s.kind === "function").map((s) => s.name);
    expect(fnNames).toEqual(["main"]);

    const refNames = r.references.map((x) => x.name);
    expect(refNames).toContain("print");
    expect(refNames).toContain("greet");
    expect(refNames).toContain("main");

    const eps = r.entryPoints;
    expect(eps).toHaveLength(1);
    expect(eps[0]!.kind).toBe("python-main");

    expect(r.errors).toEqual([]);
  });

  test("python fixture: greeter.py + formatter.py", async () => {
    const greeter = await parseFixture(resolve("test-fixtures/py/greeter.py"));
    expect(greeter.symbols.map((s) => s.name)).toEqual(["greet"]);
    expect(greeter.entryPoints).toEqual([]);

    const formatter = await parseFixture(resolve("test-fixtures/py/formatter.py"));
    expect(formatter.symbols.map((s) => s.name)).toEqual(["format_name"]);
  });

  test("typescript fixture: app.ts has handler function and greet reference", async () => {
    const r = await parseFixture(resolve("test-fixtures/ts/app.ts"));
    expect(r.language).toBe("typescript");
    const fnNames = r.symbols.filter((s) => s.kind === "function").map((s) => s.name);
    expect(fnNames).toContain("handler");
    expect(r.references.map((x) => x.name)).toContain("greet");
    expect(r.errors).toEqual([]);
  });

  test("typescript fixture: formatter.ts", async () => {
    const r = await parseFixture(resolve("test-fixtures/ts/formatter.ts"));
    expect(r.symbols.map((s) => s.name)).toEqual(["formatName"]);
  });

  test("go fixture: main.go has func main + pick, entry point detected", async () => {
    const r = await parseFixture(resolve("test-fixtures/go/main.go"));
    expect(r.language).toBe("go");
    const fnNames = r.symbols.filter((s) => s.kind === "function").map((s) => s.name);
    expect(fnNames).toEqual(["pick", "main"]);

    const eps = r.entryPoints;
    expect(eps).toHaveLength(1);
    expect(eps[0]!.kind).toBe("go-main");
    expect(eps[0]!.symbolName).toBe("main");

    expect(r.references.map((x) => x.name)).toContain("pick");
    expect(r.errors).toEqual([]);
  });

  test("go fixture: greeter.go method declarations", async () => {
    const r = await parseFixture(resolve("test-fixtures/go/greeter.go"));
    const methodNames = r.symbols.filter((s) => s.kind === "method").map((s) => s.name);
    expect(methodNames.sort()).toEqual(["Greet", "Greet"]);

    const types = r.symbols.filter((s) => s.kind === "type" || s.kind === "interface");
    expect(types.length).toBeGreaterThanOrEqual(2);
    // The fixture has Greeter (interface) and Polite, Loud (struct types).
  });

  test("syntax error is captured, no throw", async () => {
    const r = await parseSource({
      language: "python",
      source: "def broken(\n    x = ?@\n",
    });
    expect(r.errors.length).toBeGreaterThan(0);
    expect(r.errors[0]!.span.startLine).toBe(1);
  });

  test("spans are 1-based", async () => {
    const r = await parseSource({
      language: "python",
      source: "def f():\n    return 1\n",
    });
    const fn = r.symbols.find((s) => s.kind === "function" && s.name === "f");
    expect(fn).toBeDefined();
    expect(fn!.span.startLine).toBe(1);
    expect(fn!.span.startCol).toBe(1);
    expect(fn!.nameSpan.startCol).toBe(5);
  });

  test("flask-route decorator detected as entry point", async () => {
    const r = await parseSource({
      language: "python",
      source: [
        "from flask import Flask",
        "app = Flask(__name__)",
        "",
        "@app.route('/health')",
        "def health():",
        "    return 'ok'",
        "",
      ].join("\n"),
    });
    const eps = r.entryPoints.filter((e) => e.kind === "flask-route");
    expect(eps).toHaveLength(1);
    expect(eps[0]!.symbolName).toBe("health");
    expect(eps[0]!.framework).toBe("flask");
  });

  test("python docstrings extracted as docComment", async () => {
    const r = await parseSource({
      language: "python",
      source: [
        "def foo():",
        '    """First line.',
        "",
        "    Continued.",
        '    """',
        "    return 1",
        "",
        "# leading hash comment",
        "def bar():",
        "    return 2",
        "",
        "class Baz:",
        '    """Class doc."""',
        "    def method(self):",
        '        """Method doc."""',
        "        return 3",
      ].join("\n"),
    });
    const byName = new Map(r.symbols.map((s) => [s.name, s.docComment]));
    expect(byName.get("foo")).toMatch(/^First line\.\s*\n\s*\n\s*Continued\./);
    expect(byName.get("bar")).toBe("leading hash comment");
    expect(byName.get("Baz")).toBe("Class doc.");
    expect(byName.get("method")).toBe("Method doc.");
  });

  test("typescript // and JSDoc comments extracted as docComment", async () => {
    const r = await parseSource({
      language: "typescript",
      source: [
        "// foo doc",
        "function foo() {}",
        "",
        "// bar doc",
        "export function bar() {}",
        "",
        "/** baz doc */",
        "export class Baz {}",
      ].join("\n"),
    });
    const byName = new Map(r.symbols.map((s) => [s.name, s.docComment]));
    expect(byName.get("foo")).toBe("foo doc");
    expect(byName.get("bar")).toBe("bar doc");
    expect(byName.get("Baz")).toBe("baz doc");
  });

  test("fastapi route decorator detected as entry point", async () => {
    const r = await parseSource({
      language: "python",
      source: [
        "from fastapi import APIRouter",
        "router = APIRouter()",
        "",
        "@router.get('/items')",
        "def list_items():",
        "    return []",
        "",
      ].join("\n"),
    });
    const eps = r.entryPoints.filter((e) => e.kind === "fastapi-route");
    expect(eps).toHaveLength(1);
    expect(eps[0]!.symbolName).toBe("list_items");
  });
});
