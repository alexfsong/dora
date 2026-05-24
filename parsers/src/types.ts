import type { SupportedLanguage } from "./language.js";

export interface Span {
  readonly startLine: number;
  readonly startCol: number;
  readonly endLine: number;
  readonly endCol: number;
  readonly byteStart: number;
  readonly byteEnd: number;
}

export type SymbolKind = "function" | "class" | "method" | "interface" | "type" | "module";

export interface ParsedSymbol {
  readonly kind: SymbolKind;
  readonly name: string;
  readonly span: Span;
  readonly nameSpan: Span;
  readonly docComment?: string;
}

export interface ParsedReference {
  readonly name: string;
  readonly site: Span;
}

export type EntryPointKind =
  | "python-main"
  | "go-main"
  | "flask-route"
  | "fastapi-route"
  | "express-route"
  | "nextjs-route"
  | "exported-handler";

export interface EntryPoint {
  readonly kind: EntryPointKind;
  readonly framework?: string;
  readonly symbolName: string;
  readonly span: Span;
}

export interface ParseError {
  readonly span: Span;
  readonly nodeType: string;
}

export interface ParseResult {
  readonly language: SupportedLanguage;
  readonly symbols: readonly ParsedSymbol[];
  readonly references: readonly ParsedReference[];
  readonly entryPoints: readonly EntryPoint[];
  readonly errors: readonly ParseError[];
}
