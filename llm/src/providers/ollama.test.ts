import { describe, expect, it } from "vitest";
import { OllamaError, createOllamaProvider } from "./ollama.js";

function fakeFetch(body: unknown, status = 200): typeof fetch {
  return (async (_input: Parameters<typeof fetch>[0], _init?: RequestInit): Promise<Response> => {
    return new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
}

describe("OllamaProvider", () => {
  it("posts chat messages and returns assistant content", async () => {
    const captured: { url?: string; body?: unknown } = {};
    const fetchFn = (async (
      input: Parameters<typeof fetch>[0],
      init?: RequestInit
    ): Promise<Response> => {
      captured.url = input.toString();
      captured.body = init?.body ? JSON.parse(init.body as string) : undefined;
      return new Response(
        JSON.stringify({
          message: { role: "assistant", content: "hello world\n" },
          eval_count: 12,
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }) as typeof fetch;
    const provider = createOllamaProvider({ fetchFn, modelId: "llama3.2" });
    const out = await provider.complete({
      system: "be terse",
      user: "say hi",
      modelId: "llama3.2",
    });
    expect(out.text).toBe("hello world");
    expect(out.modelId).toBe("llama3.2");
    expect(out.tokensOut).toBe(12);
    expect(captured.url).toBe("http://localhost:11434/api/chat");
    expect((captured.body as { messages: { role: string }[] }).messages.map((m) => m.role)).toEqual(
      ["system", "user"]
    );
    expect((captured.body as { stream: boolean }).stream).toBe(false);
  });

  it("respects custom baseUrl", async () => {
    let url = "";
    const fetchFn = (async (
      input: Parameters<typeof fetch>[0],
      _init?: RequestInit
    ): Promise<Response> => {
      url = input.toString();
      return new Response(JSON.stringify({ message: { content: "ok" } }), { status: 200 });
    }) as typeof fetch;
    const provider = createOllamaProvider({ fetchFn, baseUrl: "http://127.0.0.1:9999/" });
    await provider.complete({ system: "", user: "x", modelId: "llama3.2" });
    expect(url).toBe("http://127.0.0.1:9999/api/chat");
  });

  it("throws OllamaError on non-2xx", async () => {
    const provider = createOllamaProvider({ fetchFn: fakeFetch({ error: "boom" }, 500) });
    await expect(
      provider.complete({ system: "", user: "x", modelId: "llama3.2" })
    ).rejects.toBeInstanceOf(OllamaError);
  });

  it("throws OllamaError when body contains error field", async () => {
    const provider = createOllamaProvider({
      fetchFn: fakeFetch({ error: "model not found" }, 200),
    });
    await expect(provider.complete({ system: "", user: "x", modelId: "ghost" })).rejects.toThrow(
      /model not found/
    );
  });
});
