export const SUPPORTED_LANGUAGES = ["python", "typescript", "tsx", "javascript", "go"] as const;
export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number];

const EXT_MAP: Record<string, SupportedLanguage> = {
  ".py": "python",
  ".ts": "typescript",
  ".tsx": "tsx",
  ".js": "javascript",
  ".cjs": "javascript",
  ".mjs": "javascript",
  ".jsx": "javascript",
  ".go": "go",
};

export function detectLanguage(path: string): SupportedLanguage | null {
  const i = path.lastIndexOf(".");
  if (i < 0) return null;
  const ext = path.slice(i).toLowerCase();
  return EXT_MAP[ext] ?? null;
}
