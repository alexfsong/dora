import { describe, it, expect } from "vitest";
import { stepId, walkthroughId, adapterRootId } from "./id.js";

describe("stepId", () => {
  it("is deterministic for same input", () => {
    const a = stepId(1, [1, 2, 3]);
    const b = stepId(1, [1, 2, 3]);
    expect(a).toBe(b);
  });

  it("is 32 hex chars (128 bits)", () => {
    const id = stepId(1, [1, 2, 3]);
    expect(id).toMatch(/^[0-9a-f]{32}$/);
  });

  it("differs when entry point differs", () => {
    expect(stepId(1, [1, 2, 3])).not.toBe(stepId(2, [2, 2, 3]));
  });

  it("differs when path differs", () => {
    expect(stepId(1, [1, 2, 3])).not.toBe(stepId(1, [1, 2, 4]));
  });

  it("uses unit separator so name boundaries don't collide", () => {
    // Without separator, [12, 3] and [1, 23] would hash to same string.
    const a = stepId(1, [12, 3]);
    const b = stepId(1, [1, 23]);
    expect(a).not.toBe(b);
  });

  it("path order matters", () => {
    expect(stepId(1, [1, 2, 3])).not.toBe(stepId(1, [1, 3, 2]));
  });
});

describe("walkthroughId", () => {
  it("is deterministic per entry point", () => {
    expect(walkthroughId(42)).toBe(walkthroughId(42));
  });

  it("differs across entry points", () => {
    expect(walkthroughId(1)).not.toBe(walkthroughId(2));
  });
});

describe("adapterRootId", () => {
  it("encodes framework + symbol id", () => {
    expect(adapterRootId("flask", 7)).toBe("adapter:flask:7");
  });
});
