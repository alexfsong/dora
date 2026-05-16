export function formatName(name: string): string {
  return name.trim().replace(/\b\w/g, (c) => c.toUpperCase());
}
