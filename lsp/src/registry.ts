import type { LspLanguage } from "./types.js";

export type InstallMethod =
  | { readonly kind: "npm"; readonly pkg: string; readonly bin: string }
  | { readonly kind: "go-install"; readonly module: string; readonly bin: string };

export interface ServerSpec {
  readonly language: LspLanguage;
  readonly binCandidates: readonly string[];
  readonly args: readonly string[];
  readonly install: InstallMethod;
  readonly languageIds: readonly string[];
  readonly fileExtensions: readonly string[];
}

export const SERVERS: Record<LspLanguage, ServerSpec> = {
  python: {
    language: "python",
    binCandidates: ["pyright-langserver"],
    args: ["--stdio"],
    install: { kind: "npm", pkg: "pyright", bin: "pyright-langserver" },
    languageIds: ["python"],
    fileExtensions: [".py"],
  },
  typescript: {
    language: "typescript",
    binCandidates: ["typescript-language-server"],
    args: ["--stdio"],
    install: {
      kind: "npm",
      pkg: "typescript-language-server",
      bin: "typescript-language-server",
    },
    languageIds: ["typescript", "typescriptreact", "javascript", "javascriptreact"],
    fileExtensions: [".ts", ".tsx", ".js", ".jsx", ".mts", ".cts"],
  },
  go: {
    language: "go",
    binCandidates: ["gopls"],
    args: [],
    install: { kind: "go-install", module: "golang.org/x/tools/gopls@latest", bin: "gopls" },
    languageIds: ["go"],
    fileExtensions: [".go"],
  },
};

export function languageIdForFile(lang: LspLanguage, path: string): string {
  if (lang === "typescript") {
    if (path.endsWith(".tsx")) return "typescriptreact";
    if (path.endsWith(".jsx")) return "javascriptreact";
    if (path.endsWith(".js") || path.endsWith(".cjs") || path.endsWith(".mjs")) return "javascript";
    return "typescript";
  }
  return SERVERS[lang].languageIds[0]!;
}
