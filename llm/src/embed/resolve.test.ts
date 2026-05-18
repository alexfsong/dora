import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtemp, rm, writeFile, stat, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  resolveEmbedModel,
  EmbedConsentDeniedError,
  EmbedDownloadError,
  type DownloadFn,
} from "./resolve.js";

let home: string;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "dora-embed-"));
});

afterEach(async () => {
  await rm(home, { recursive: true, force: true });
});

const fakePayload = Buffer.from("FAKE_MODEL_BYTES");

const fakeDownload: DownloadFn = async (_url, dest, onProgress) => {
  onProgress?.({ receivedBytes: 0, totalBytes: fakePayload.length });
  await writeFile(dest, fakePayload);
  onProgress?.({ receivedBytes: fakePayload.length, totalBytes: fakePayload.length });
};

describe("resolveEmbedModel", () => {
  it("downloads to ~/.dora/models/<id> on first run after consent", async () => {
    let prompted = 0;
    const r = await resolveEmbedModel({
      modelId: "jina-base-code",
      homeDir: home,
      consent: async (req) => {
        prompted += 1;
        expect(req.modelId).toBe("jina-base-code");
        expect(req.approxBytes).toBeGreaterThan(0);
        return true;
      },
      download: fakeDownload,
    });
    expect(prompted).toBe(1);
    expect(r.source).toBe("downloaded");
    expect(r.path).toBe(join(home, ".dora", "models", "jina-base-code", "model.onnx"));
    expect((await stat(r.path)).size).toBe(fakePayload.length);
  });

  it("returns cache hit without prompting again", async () => {
    await resolveEmbedModel({
      modelId: "jina-base-code",
      homeDir: home,
      consent: async () => true,
      download: fakeDownload,
    });
    let prompted = false;
    const r = await resolveEmbedModel({
      modelId: "jina-base-code",
      homeDir: home,
      consent: async () => {
        prompted = true;
        return true;
      },
      download: async () => {
        throw new Error("should not download");
      },
    });
    expect(prompted).toBe(false);
    expect(r.source).toBe("cache");
  });

  it("throws EmbedConsentDeniedError when consent rejected", async () => {
    await expect(
      resolveEmbedModel({
        modelId: "nomic-embed-text",
        homeDir: home,
        consent: async () => false,
        download: fakeDownload,
      })
    ).rejects.toBeInstanceOf(EmbedConsentDeniedError);
  });

  it("honors --embed-model-path override without download or consent", async () => {
    const override = join(home, "custom.onnx");
    await writeFile(override, "OVERRIDE");
    const r = await resolveEmbedModel({
      modelId: "jina-base-code",
      overridePath: override,
      homeDir: home,
      consent: async () => {
        throw new Error("consent should not be asked");
      },
      download: async () => {
        throw new Error("should not download");
      },
    });
    expect(r.source).toBe("override");
    expect(r.path).toBe(override);
    expect((await readFile(r.path)).toString()).toBe("OVERRIDE");
  });

  it("throws when override path missing", async () => {
    await expect(
      resolveEmbedModel({
        modelId: "jina-base-code",
        overridePath: join(home, "nope.onnx"),
        homeDir: home,
        consent: async () => true,
      })
    ).rejects.toBeInstanceOf(EmbedDownloadError);
  });

  it("verifies sha256 when registry specifies one", async () => {
    const ok = await resolveEmbedModel({
      modelId: "jina-base-code",
      homeDir: home,
      consent: async () => true,
      download: fakeDownload,
      registry: {
        "jina-base-code": {
          id: "jina-base-code",
          dim: 768,
          approxBytes: fakePayload.length,
          fileName: "model.onnx",
          url: "http://example/model.onnx",
          sha256: "797511e53a5259d74a80f41d6294320d439a382cac5e43b66ad49ba75e1c7c97",
        },
      },
    });
    expect(ok.source).toBe("downloaded");
  });

  it("rejects sha256 mismatch and deletes file", async () => {
    await expect(
      resolveEmbedModel({
        modelId: "jina-base-code",
        homeDir: home,
        consent: async () => true,
        download: fakeDownload,
        registry: {
          "jina-base-code": {
            id: "jina-base-code",
            dim: 768,
            approxBytes: fakePayload.length,
            fileName: "model.onnx",
            url: "http://example/model.onnx",
            sha256: "deadbeef",
          },
        },
      })
    ).rejects.toBeInstanceOf(EmbedDownloadError);
  });

  it("reports progress callbacks", async () => {
    const progress: number[] = [];
    await resolveEmbedModel({
      modelId: "jina-base-code",
      homeDir: home,
      consent: async () => true,
      onProgress: (p) => progress.push(p.receivedBytes),
      download: fakeDownload,
    });
    expect(progress.at(-1)).toBe(fakePayload.length);
  });
});
