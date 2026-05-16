import { formatName } from "./index.js";

export function greet(name: string): string {
  return `Hello, ${formatName(name)}!`;
}
