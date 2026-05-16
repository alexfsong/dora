import { Parser, Language } from "web-tree-sitter";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { createRequire } from "node:module";
import type { SupportedLanguage } from "./language.js";

const WASM_FILES: Record<SupportedLanguage, string> = {
  python: "tree-sitter-python.wasm",
  typescript: "tree-sitter-typescript.wasm",
  tsx: "tree-sitter-tsx.wasm",
  javascript: "tree-sitter-javascript.wasm",
  go: "tree-sitter-go.wasm",
};

let parserInit: Promise<void> | null = null;
const langCache = new Map<SupportedLanguage, Promise<Language>>();

function wasmsDir(): string {
  const req = createRequire(import.meta.url);
  return dirname(fileURLToPath(new URL(req.resolve("tree-sitter-wasms/package.json"), "file:")));
}

function wasmPath(lang: SupportedLanguage): string {
  return resolve(wasmsDir(), "out", WASM_FILES[lang]);
}

export async function ensureParserInitialized(): Promise<void> {
  if (!parserInit) parserInit = Parser.init();
  await parserInit;
}

export async function loadLanguage(lang: SupportedLanguage): Promise<Language> {
  await ensureParserInitialized();
  let cached = langCache.get(lang);
  if (!cached) {
    cached = (async () => {
      const bytes = await readFile(wasmPath(lang));
      return Language.load(bytes);
    })();
    langCache.set(lang, cached);
  }
  return cached;
}

export async function getParser(lang: SupportedLanguage): Promise<Parser> {
  const language = await loadLanguage(lang);
  const parser = new Parser();
  parser.setLanguage(language);
  return parser;
}
