import type { NarrationOutcome } from "./types.js";

interface SseFrame {
  event: string;
  data: unknown;
}

function parseSseStream(body: string): SseFrame[] {
  const frames: SseFrame[] = [];
  for (const block of body.split(/\n\n/)) {
    const lines = block.split(/\n/).filter(Boolean);
    if (lines.length === 0) continue;
    let event = "message";
    let dataLine = "";
    for (const ln of lines) {
      if (ln.startsWith("event: ")) event = ln.slice(7).trim();
      else if (ln.startsWith("data: ")) dataLine = ln.slice(6);
    }
    if (!dataLine) continue;
    try {
      frames.push({ event, data: JSON.parse(dataLine) });
    } catch {
      // skip
    }
  }
  return frames;
}

export async function fetchCsrf(serverUrl: string): Promise<string> {
  const r = await fetch(`${serverUrl.replace(/\/$/, "")}/csrf`);
  if (!r.ok) throw new Error(`csrf fetch failed: HTTP ${r.status}`);
  const j = (await r.json()) as { token: string };
  return j.token;
}

export async function postNarration(
  serverUrl: string,
  csrfToken: string,
  body: {
    stepOrSymbolId: string;
    span: { filePath: string; startLine: number; endLine: number; text: string };
  }
): Promise<NarrationOutcome> {
  const started = Date.now();
  let resp: Response;
  try {
    resp = await fetch(`${serverUrl.replace(/\/$/, "")}/narration`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: serverUrl.replace(/\/$/, ""),
        "x-dora-csrf": csrfToken,
      },
      body: JSON.stringify(body),
    });
  } catch (err) {
    return {
      text: "",
      status: "error",
      citations: [],
      elapsedMs: Date.now() - started,
      transportError: (err as Error).message,
    };
  }
  if (!resp.ok || !resp.body) {
    return {
      text: "",
      status: "error",
      citations: [],
      elapsedMs: Date.now() - started,
      transportError: `HTTP ${resp.status}`,
    };
  }
  const raw = await resp.text();
  const frames = parseSseStream(raw);

  let text = "";
  let status = "unknown";
  let degradedReason: string | undefined;
  const citations: Array<{ path: string; startLine: number; endLine: number }> = [];
  let failures: NarrationOutcome["failures"];
  let attempts: number | undefined;
  let modelId: string | undefined;
  let promptVersion: string | undefined;

  for (const f of frames) {
    const d = f.data as Record<string, unknown>;
    if (f.event === "token" && typeof d?.text === "string") text += d.text;
    else if (f.event === "citation") {
      citations.push({
        path: String(d.path),
        startLine: Number(d.startLine),
        endLine: Number(d.endLine),
      });
    } else if (f.event === "postcheck") {
      status = String(d.status ?? status);
      if (typeof d.degradedReason === "string") degradedReason = d.degradedReason;
      if (Array.isArray(d.failures)) {
        failures = (d.failures as Array<Record<string, unknown>>).map((x) => ({
          reason: String(x.reason),
          path: String(x.path),
          startLine: Number(x.startLine),
          endLine: Number(x.endLine),
        }));
      }
    } else if (f.event === "done") {
      status = String(d.status ?? status);
      if (typeof d.degradedReason === "string") degradedReason = d.degradedReason;
      if (typeof d.attempts === "number") attempts = d.attempts;
      if (typeof d.modelId === "string") modelId = d.modelId;
      if (typeof d.promptVersion === "string") promptVersion = d.promptVersion;
    } else if (f.event === "error") {
      return {
        text,
        status: "error",
        citations,
        elapsedMs: Date.now() - started,
        transportError: String(d.message ?? "stream error"),
      };
    }
  }

  return {
    text,
    status,
    citations,
    elapsedMs: Date.now() - started,
    ...(degradedReason ? { degradedReason } : {}),
    ...(failures ? { failures } : {}),
    ...(attempts !== undefined ? { attempts } : {}),
    ...(modelId ? { modelId } : {}),
    ...(promptVersion ? { promptVersion } : {}),
  };
}
