import { describe, expect, test } from "vitest";
import { languageIdForFile, SERVERS } from "./registry.js";

describe("registry", () => {
  test("each language has install method + extensions", () => {
    for (const lang of ["python", "typescript", "go"] as const) {
      const s = SERVERS[lang];
      expect(s.language).toBe(lang);
      expect(s.binCandidates.length).toBeGreaterThan(0);
      expect(s.fileExtensions.length).toBeGreaterThan(0);
    }
    expect(SERVERS.python.install.kind).toBe("npm");
    expect(SERVERS.typescript.install.kind).toBe("npm");
    expect(SERVERS.go.install.kind).toBe("go-install");
  });

  test("languageIdForFile disambiguates ts/tsx/js/jsx", () => {
    expect(languageIdForFile("typescript", "/x/a.tsx")).toBe("typescriptreact");
    expect(languageIdForFile("typescript", "/x/a.jsx")).toBe("javascriptreact");
    expect(languageIdForFile("typescript", "/x/a.js")).toBe("javascript");
    expect(languageIdForFile("typescript", "/x/a.ts")).toBe("typescript");
    expect(languageIdForFile("python", "/x/a.py")).toBe("python");
    expect(languageIdForFile("go", "/x/a.go")).toBe("go");
  });
});
