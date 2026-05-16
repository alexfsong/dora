import { describe, expect, test } from "vitest";
import { diffHashes, sha256OfBuffer } from "./hash.js";

describe("hash", () => {
  test("sha256OfBuffer is stable", () => {
    expect(sha256OfBuffer("hello")).toBe(
      "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824"
    );
  });

  test("diffHashes classifies added/changed/removed/unchanged", () => {
    const prev = new Map([
      ["a.ts", "h1"],
      ["b.ts", "h2"],
      ["c.ts", "h3"],
    ]);
    const curr = new Map([
      ["a.ts", "h1"], // unchanged
      ["b.ts", "h2-new"], // changed
      ["d.ts", "h4"], // added
      // c.ts removed
    ]);
    const d = diffHashes(curr, prev);
    expect(d.unchanged).toEqual(["a.ts"]);
    expect(d.changed).toEqual(["b.ts"]);
    expect(d.added).toEqual(["d.ts"]);
    expect(d.removed).toEqual(["c.ts"]);
  });
});
