import { useCallback, useEffect, useRef, useState } from "react";
import {
  api,
  getNarrationStatus,
  refreshNarration,
  sha256Hex,
  streamNarration,
  type MacroResponse,
  type MacroSubsystem,
  type NarrationCacheStatus,
  type NarrationEvent,
  type WalkthroughStep,
} from "./api.js";
import { SourcePanel } from "./SourcePanel.js";
import { SymbolCard } from "./SymbolCard.js";

export interface WalkthroughPlayerProps {
  readonly steps: WalkthroughStep[];
  readonly walkthroughId: string;
  readonly onStepChange?: (idx: number) => void;
  readonly onPickSymbol?: ((id: number) => void) | undefined;
}

interface NarrationState {
  text: string;
  citations: { path: string; startLine: number; endLine: number }[];
  status: string;
  attempts: number;
  modelId: string;
  promptVersion: string;
  done: boolean;
  error?: string;
}

const EMPTY_NARR: NarrationState = {
  text: "",
  citations: [],
  status: "pending",
  attempts: 0,
  modelId: "",
  promptVersion: "",
  done: false,
};

export function WalkthroughPlayer({
  steps,
  walkthroughId,
  onStepChange,
  onPickSymbol,
}: WalkthroughPlayerProps): React.ReactElement {
  const [idx, setIdx] = useState(0);

  useEffect(() => {
    onStepChange?.(idx);
  }, [idx, onStepChange]);
  const [narr, setNarr] = useState<NarrationState>(EMPTY_NARR);
  const [streaming, setStreaming] = useState(false);
  const [cacheStatus, setCacheStatus] = useState<NarrationCacheStatus | null>(null);
  const [macro, setMacro] = useState<MacroResponse | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    api.macro().then(setMacro).catch(() => undefined);
  }, []);

  useEffect(() => {
    setIdx(0);
  }, [walkthroughId]);

  useEffect(() => {
    const step = steps[idx];
    if (!step) return;
    let aborted = false;
    setCacheStatus(null);
    (async () => {
      try {
        const src = await api.source(step.span.filePath, step.span.startLine, step.span.endLine, 0);
        const hash = await sha256Hex(src.text);
        const status = await getNarrationStatus(step.id, hash);
        if (!aborted) setCacheStatus(status);
      } catch {
        // ignore — badge optional
      }
    })();
    return () => {
      aborted = true;
    };
  }, [idx, steps, walkthroughId]);

  useEffect(() => {
    setNarr(EMPTY_NARR);
    abortRef.current?.abort();
  }, [idx, walkthroughId]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const step = steps[idx];

  const runNarration = useCallback(
    async (forceRefresh = false) => {
      if (!step) return;
      abortRef.current?.abort();
      const ac = new AbortController();
      abortRef.current = ac;
      setStreaming(true);
      setNarr(EMPTY_NARR);
      try {
        if (forceRefresh) await refreshNarration(step.id);
        const src = await api.source(step.span.filePath, step.span.startLine, step.span.endLine, 0);
        await streamNarration(
          {
            stepOrSymbolId: step.id,
            span: {
              filePath: step.span.filePath,
              startLine: step.span.startLine,
              endLine: step.span.endLine,
              text: src.text,
            },
          },
          (e: NarrationEvent) => {
            setNarr((prev) => mergeEvent(prev, e));
          },
          ac.signal
        );
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
        setNarr((prev) => ({ ...prev, error: (e as Error).message, done: true }));
      } finally {
        setStreaming(false);
      }
    },
    [step]
  );

  if (!step) return <div style={{ padding: 12, color: "#8b949e" }}>No steps.</div>;

  const inferred = step.edge?.resolution === "inferred";

  return (
    <div
      style={{
        display: "grid",
        gridTemplateRows: "auto auto 1fr auto",
        height: "100%",
        minHeight: 320,
      }}
    >
      <div style={{ padding: 8, display: "flex", gap: 8, alignItems: "center" }}>
        <button onClick={() => setIdx((i) => Math.max(0, i - 1))} disabled={idx === 0} style={btn}>
          ◀ prev
        </button>
        <span style={{ color: "#8b949e" }}>
          step {idx + 1} / {steps.length} · depth {step.depth} · {step.level}
        </span>
        <button
          onClick={() => setIdx((i) => Math.min(steps.length - 1, i + 1))}
          disabled={idx >= steps.length - 1}
          style={btn}
        >
          next ▶
        </button>
        {inferred && (
          <span
            style={{
              marginLeft: 8,
              background: "#553c0c",
              color: "#f0b429",
              padding: "2px 6px",
              borderRadius: 4,
              fontSize: 11,
            }}
          >
            inferred edge
          </span>
        )}
        {step.pinned && (
          <span
            style={{
              background: "#1f3a52",
              color: "#58a6ff",
              padding: "2px 6px",
              borderRadius: 4,
              fontSize: 11,
            }}
          >
            pinned
          </span>
        )}
        {cacheStatus?.stale && (
          <span
            title="cached narration was generated against an older version of this source"
            style={{
              background: "#5c1f1f",
              color: "#ff7b72",
              padding: "2px 6px",
              borderRadius: 4,
              fontSize: 11,
            }}
          >
            stale
          </span>
        )}
      </div>

      <div style={{ padding: "0 8px 8px", color: "#8b949e", fontSize: 12 }}>
        <code>{step.span.filePath}</code>:{step.span.startLine}-{step.span.endLine}
        {step.edge && (
          <>
            {" "}
            · {step.edge.kind} from #{step.edge.fromSymbolId}
          </>
        )}
      </div>

      <div
        style={{
          overflow: "auto",
          borderTop: "1px solid #21262d",
          borderBottom: "1px solid #21262d",
        }}
      >
        {idx === 0 && (
          <IntroCard
            macro={macro}
            entrySymbolId={steps[0]?.symbolId ?? null}
            firstStepName={firstStepName(steps[0]?.span.filePath)}
          />
        )}
        <div style={{ padding: "8px 8px 0" }}>
          <SymbolCard symbolId={step.symbolId} onPickSymbol={onPickSymbol} />
        </div>
        <SourcePanel
          filePath={step.span.filePath}
          startLine={step.span.startLine}
          endLine={step.span.endLine}
          contextLines={4}
        />
      </div>

      <div style={{ padding: 8 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
          <button onClick={() => void runNarration(false)} disabled={streaming} style={btn}>
            {streaming
              ? "narrating…"
              : cacheStatus?.cached && !cacheStatus.stale
                ? "show cached"
                : "narrate"}
          </button>
          {cacheStatus?.stale && (
            <button onClick={() => void runNarration(true)} disabled={streaming} style={btn}>
              refresh
            </button>
          )}
          {narr.done && (
            <span style={{ color: narr.status === "ok" ? "#3fb950" : "#f0b429", fontSize: 11 }}>
              {narr.status} · {narr.modelId || "?"} · prompt v{narr.promptVersion || "?"} ·{" "}
              {narr.attempts} attempt(s)
            </span>
          )}
        </div>
        {narr.error && <div style={{ color: "#f85149" }}>{narr.error}</div>}
        {narr.text && (
          <div style={{ whiteSpace: "pre-wrap", fontSize: 13, lineHeight: "18px" }}>
            {narr.text}
          </div>
        )}
        {narr.citations.length > 0 && (
          <ul style={{ marginTop: 6, fontSize: 11, color: "#8b949e", paddingLeft: 18 }}>
            {narr.citations.map((c, i) => (
              <li key={i}>
                {c.path}:{c.startLine}-{c.endLine}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function mergeEvent(prev: NarrationState, e: NarrationEvent): NarrationState {
  if (e.type === "token") {
    const t = (e.data as { text: string }).text;
    return { ...prev, text: prev.text + t };
  }
  if (e.type === "citation") {
    return {
      ...prev,
      citations: [...prev.citations, e.data as NarrationState["citations"][number]],
    };
  }
  if (e.type === "postcheck") {
    return { ...prev, status: (e.data as { status: string }).status };
  }
  if (e.type === "done") {
    const d = e.data as {
      status: string;
      modelId: string;
      promptVersion: string;
      attempts: number;
    };
    return {
      ...prev,
      status: d.status,
      modelId: d.modelId,
      promptVersion: d.promptVersion,
      attempts: d.attempts,
      done: true,
    };
  }
  if (e.type === "error") {
    return { ...prev, error: (e.data as { message: string }).message, done: true };
  }
  return prev;
}

const ROLE_COLORS: Record<string, { bg: string; fg: string }> = {
  plumbing: { bg: "#1f3a52", fg: "#79c0ff" },
  "command-surface": { bg: "#3a2e1f", fg: "#f0b429" },
  adapter: { bg: "#2f1f3a", fg: "#d2a8ff" },
  feature: { bg: "#1f3a2e", fg: "#7ee787" },
  data: { bg: "#3a1f2e", fg: "#ffa198" },
  "long-tail-fallback": { bg: "#21262d", fg: "#8b949e" },
};

function firstStepName(p: string | undefined): string | null {
  if (!p) return null;
  return p.split("/").pop() ?? p;
}

function findSubsystem(macro: MacroResponse | null, symbolId: number | null): MacroSubsystem | null {
  if (!macro || symbolId == null) return null;
  for (const s of macro.subsystems) {
    if (s.memberIds.includes(symbolId)) return s;
  }
  for (const s of macro.subsystems) {
    if (s.members.some((m) => m.id === symbolId)) return s;
  }
  return null;
}

function IntroCard({
  macro,
  entrySymbolId,
  firstStepName,
}: {
  macro: MacroResponse | null;
  entrySymbolId: number | null;
  firstStepName: string | null;
}): React.ReactElement {
  const sub = findSubsystem(macro, entrySymbolId);
  if (!sub) {
    return (
      <div style={{
        margin: "8px 8px 0", padding: "6px 8px",
        background: "#0d1117", border: "1px dashed #30363d", borderRadius: 4,
        fontSize: 11, color: "#6e7681",
      }}>
        Starting walk{firstStepName ? ` at ${firstStepName}` : ""}. No macro subsystem context yet — run macro overview on Overview tab.
      </div>
    );
  }
  const color = ROLE_COLORS[sub.role] ?? { bg: "#21262d", fg: "#8b949e" };
  return (
    <div style={{
      margin: "8px 8px 0", padding: "8px 10px",
      background: "#0d1117",
      border: "1px solid #21262d",
      borderLeft: `3px solid ${color.fg}`,
      borderRadius: 4,
    }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
        <strong style={{ color: "#c9d1d9", fontSize: 13 }}>Entering {sub.name}</strong>
        <span style={{
          background: color.bg, color: color.fg,
          padding: "1px 6px", borderRadius: 3, fontSize: 10, textTransform: "uppercase", letterSpacing: 0.4,
        }}>{sub.role}</span>
        {sub.topicProfile.length > 0 && (
          <span style={{ color: "#6e7681", fontSize: 11 }}>{sub.topicProfile.join(" · ")}</span>
        )}
      </div>
      {sub.purpose && (
        <div style={{ marginTop: 4, color: "#8b949e", fontSize: 12, lineHeight: 1.4 }}>
          {sub.purpose}
        </div>
      )}
      {firstStepName && (
        <div style={{ marginTop: 4, color: "#6e7681", fontSize: 11 }}>
          First stop: <code style={{ color: "#79c0ff" }}>{firstStepName}</code>
        </div>
      )}
    </div>
  );
}

const btn: React.CSSProperties = {
  background: "transparent",
  color: "inherit",
  border: "1px solid #30363d",
  borderRadius: 4,
  padding: "2px 8px",
  cursor: "pointer",
};
