import { useCallback, useRef, useState } from "react";
import { api, streamChat, type NarrationEvent, type WalkthroughStep } from "./api.js";

export interface ChatPanelProps {
  readonly step: WalkthroughStep | null;
}

interface Turn {
  question: string;
  answer: string;
  citations: { path: string; startLine: number; endLine: number }[];
  status: string;
  streaming: boolean;
  error?: string;
}

export function ChatPanel({ step }: ChatPanelProps): React.ReactElement {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const abortRef = useRef<AbortController | null>(null);

  const ask = useCallback(async () => {
    if (!step || !draft.trim()) return;
    const question = draft.trim();
    setDraft("");
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    const turn: Turn = { question, answer: "", citations: [], status: "pending", streaming: true };
    setTurns((t) => [...t, turn]);
    const idx = turns.length;

    try {
      const src = await api.source(step.span.filePath, step.span.startLine, step.span.endLine, 0);
      await streamChat(
        {
          span: {
            filePath: step.span.filePath,
            startLine: step.span.startLine,
            endLine: step.span.endLine,
            text: src.text,
          },
          question,
        },
        (e: NarrationEvent) => {
          setTurns((prev) => prev.map((t, i) => (i === idx ? mergeTurn(t, e) : t)));
        },
        ac.signal
      );
    } catch (e) {
      if ((e as Error).name !== "AbortError") {
        setTurns((prev) =>
          prev.map((t, i) =>
            i === idx ? { ...t, error: (e as Error).message, streaming: false } : t
          )
        );
      }
    } finally {
      setTurns((prev) => prev.map((t, i) => (i === idx ? { ...t, streaming: false } : t)));
    }
  }, [draft, step, turns.length]);

  if (!step)
    return <div style={{ color: "#8b949e", padding: 8 }}>pick a step to chat about it.</div>;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, height: "100%" }}>
      <div style={{ overflow: "auto", flex: 1, padding: 8, fontSize: 13 }}>
        {turns.length === 0 && (
          <div style={{ color: "#8b949e" }}>
            ask a grounded question about <code>{step.span.filePath}</code>:{step.span.startLine}
          </div>
        )}
        {turns.map((t, i) => (
          <div key={i} style={{ marginBottom: 12 }}>
            <div style={{ color: "#58a6ff", marginBottom: 4 }}>Q: {t.question}</div>
            <div style={{ whiteSpace: "pre-wrap" }}>{t.answer || (t.streaming ? "…" : "")}</div>
            {t.error && <div style={{ color: "#f85149" }}>{t.error}</div>}
            {t.citations.length > 0 && (
              <ul style={{ marginTop: 4, fontSize: 11, color: "#8b949e", paddingLeft: 18 }}>
                {t.citations.map((c, j) => (
                  <li key={j}>
                    {c.path}:{c.startLine}-{c.endLine}
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
      <div style={{ display: "flex", gap: 6, padding: 8, borderTop: "1px solid #21262d" }}>
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void ask();
            }
          }}
          placeholder="ask about this step…"
          style={{
            flex: 1,
            background: "#0a0d12",
            color: "#e6edf3",
            border: "1px solid #30363d",
            borderRadius: 4,
            padding: "4px 8px",
            fontSize: 13,
          }}
        />
        <button
          onClick={() => void ask()}
          disabled={!draft.trim()}
          style={{
            background: "transparent",
            color: "inherit",
            border: "1px solid #30363d",
            borderRadius: 4,
            padding: "2px 12px",
            cursor: "pointer",
          }}
        >
          ask
        </button>
      </div>
    </div>
  );
}

function mergeTurn(t: Turn, e: NarrationEvent): Turn {
  if (e.type === "token") return { ...t, answer: t.answer + (e.data as { text: string }).text };
  if (e.type === "citation")
    return { ...t, citations: [...t.citations, e.data as Turn["citations"][number]] };
  if (e.type === "postcheck") return { ...t, status: (e.data as { status: string }).status };
  if (e.type === "done")
    return { ...t, status: (e.data as { status: string }).status, streaming: false };
  if (e.type === "error")
    return { ...t, error: (e.data as { message: string }).message, streaming: false };
  return t;
}
