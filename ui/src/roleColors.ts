export const ROLE_COLORS: Record<string, { bg: string; fg: string }> = {
  plumbing: { bg: "#1f3a52", fg: "#79c0ff" },
  "command-surface": { bg: "#3a2e1f", fg: "#f0b429" },
  adapter: { bg: "#2f1f3a", fg: "#d2a8ff" },
  feature: { bg: "#1f3a2e", fg: "#7ee787" },
  data: { bg: "#3a1f2e", fg: "#ffa198" },
  "long-tail-fallback": { bg: "#21262d", fg: "#8b949e" },
};

export const ROLE_FALLBACK = { bg: "#21262d", fg: "#8b949e" };

export function roleColor(role: string | null | undefined): { bg: string; fg: string } {
  if (!role) return ROLE_FALLBACK;
  return ROLE_COLORS[role] ?? ROLE_FALLBACK;
}
