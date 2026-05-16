import { greet } from "./greeter.js";

export function handler(req: { name: string }): { body: string } {
  return { body: greet(req.name) };
}
