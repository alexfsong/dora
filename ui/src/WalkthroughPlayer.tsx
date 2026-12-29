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

interface CallSiteSnippet {
  filePath: string;
  startLine: number;
  text: string;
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
  degradedReason?: string;
  failures?: { reason: string; path: string; startLine: number; endLine: number }[];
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
  const [callSite, setCallSite] = useState<CallSiteSnippet | null>(null);
  const [spineOpen, setSpineOpen] = useState(true);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    api
      .macro()
      .then(setMacro)
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    const step = steps[idx];
    setCallSite(null);
    const site = step?.edge?.site;
    if (!site) return;
    let aborted = false;
    api
      .source(site.filePath, site.startLine, site.startLine, 0)
      .then((src) => {
        if (!aborted)
          setCallSite({ filePath: site.filePath, startLine: site.startLine, text: src.text });
      })
      .catch(() => undefined);
    return () => {
      aborted = true;
    };
  }, [idx, steps]);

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
        const prev = idx > 0 ? steps[idx - 1] : undefined;
        const next = idx < steps.length - 1 ? steps[idx + 1] : undefined;
        await streamNarration(
          {
            stepOrSymbolId: step.id,
            span: {
              filePath: step.span.filePath,
              startLine: step.span.startLine,
              endLine: step.span.endLine,
              text: src.text,
            },
            walkPosition: {
              idx,
              total: steps.length,
              ...(prev?.symbolName ? { prevName: prev.symbolName } : {}),
              ...(next?.symbolName ? { nextName: next.symbolName } : {}),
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
    [step, idx, steps]
  );

  if (!step) return <div style={{ padding: 12, color: "#8b949e" }}>No steps.</div>;

  const inferred = step.edge?.resolution === "inferred";
  const prev = idx > 0 ? steps[idx - 1] : undefined;
  const next = idx < steps.length - 1 ? steps[idx + 1] : undefined;
  const role = step.subsystemRole;
  const roleColor = role ? (ROLE_COLORS[role] ?? { bg: "#21262d", fg: "#8b949e" }) : null;

  return (
    <div style={{ display: "flex", height: "100%", minHeight: 320 }}>
      <StepSpine
        steps={steps}
        idx={idx}
        onPick={setIdx}
        open={spineOpen}
        onToggle={() => setSpineOpen((s) => !s)}
      />
      <div
        style={{
          flex: 1,
          minWidth: 0,
          display: "grid",
          gridTemplateRows: "auto 1fr auto auto",
          height: "100%",
        }}
      >
        <div style={{ padding: "8px 10px", borderBottom: "1px solid #21262d" }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
            <span style={{ color: "#6e7681", fontSize: 11, fontFamily: "monospace" }}>
              #{idx + 1}/{steps.length}
            </span>
            <code style={{ color: "#c9d1d9", fontSize: 15, fontWeight: 600 }}>
              {step.symbolName ?? `symbol #${step.symbolId}`}
            </code>
            {step.symbolKind && (
              <span style={{ color: "#6e7681", fontSize: 11 }}>{step.symbolKind}</span>
            )}
            {step.subsystemName && roleColor && (
              <span
                style={{
                  background: roleColor.bg,
                  color: roleColor.fg,
                  padding: "1px 7px",
                  borderRadius: 3,
                  fontSize: 10,
                  textTransform: "uppercase",
                  letterSpacing: 0.4,
                }}
              >
                {step.subsystemName} · {step.subsystemRole}
              </span>
            )}
            {inferred && (
              <span
                style={{
                  background: "#553c0c",
                  color: "#f0b429",
                  padding: "1px 6px",
                  borderRadius: 3,
                  fontSize: 10,
                }}
              >
                inferred
              </span>
            )}
            {step.pinned && (
              <span
                style={{
                  background: "#1f3a52",
                  color: "#58a6ff",
                  padding: "1px 6px",
                  borderRadius: 3,
                  fontSize: 10,
                }}
              >
                pinned
              </span>
            )}
            {cacheStatus?.stale && (
              <span
                title="cached narration is older than current source"
                style={{
                  background: "#5c1f1f",
                  color: "#ff7b72",
                  padding: "1px 6px",
                  borderRadius: 3,
                  fontSize: 10,
                }}
              >
                stale
              </span>
            )}
          </div>
          {step.edge && (
            <div style={{ color: "#8b949e", fontSize: 12, marginTop: 4 }}>
              arrived via <code style={{ color: "#d2a8ff" }}>{step.edge.kind}</code>
              {step.fromSymbolName && (
                <>
                  {" "}
                  from <code style={{ color: "#79c0ff" }}>{step.fromSymbolName}</code>
                </>
              )}
            </div>
          )}
          <div style={{ color: "#6e7681", fontSize: 11, marginTop: 4 }}>
            <code>{step.span.filePath}</code>:{step.span.startLine}-{step.span.endLine} · depth{" "}
            {step.depth} · {step.level}
          </div>
        </div>

        <div style={{ overflow: "auto" }}>
          {idx === 0 && (
            <IntroCard
              macro={macro}
              entrySymbolId={steps[0]?.symbolId ?? null}
              firstStepName={firstStepName(steps[0]?.span.filePath)}
            />
          )}
          {callSite && step.edge && (
            <div
              style={{
                margin: "8px 8px 0",
                padding: "6px 10px",
                background: "#0d1117",
                border: "1px solid #21262d",
                borderLeft: "3px solid #d2a8ff",
                borderRadius: 4,
                fontSize: 11,
              }}
            >
              <div style={{ color: "#8b949e", marginBottom: 2 }}>
                call site in{" "}
                <code style={{ color: "#79c0ff" }}>{shortPath(callSite.filePath)}</code>:
                {callSite.startLine}
                {step.fromSymbolName && (
                  <>
                    {" "}
                    · inside <code style={{ color: "#79c0ff" }}>{step.fromSymbolName}</code>
                  </>
                )}
              </div>
              <pre
                style={{
                  margin: 0,
                  fontSize: 12,
                  color: "#c9d1d9",
                  whiteSpace: "pre-wrap",
                  lineHeight: 1.4,
                }}
              >
                {callSite.text.replace(/\n+$/, "")}
              </pre>
            </div>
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
              <span
                title={
                  narr.status === "verified"
                    ? "every citation in this narration was verified against the source file byte-for-byte"
                    : "citation post-check rejected this narration"
                }
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 4,
                  padding: "2px 6px",
                  fontSize: 11,
                  fontWeight: 600,
                  borderRadius: 3,
                  background: narr.status === "verified" ? "#0a3a1c" : "#3a2a0a",
                  color: narr.status === "verified" ? "#3fb950" : "#f0b429",
                  border: `1px solid ${narr.status === "verified" ? "#1f6f37" : "#7a5210"}`,
                }}
              >
                {narr.status === "verified" ? "✓ verified" : "△ degraded"}
                <span style={{ fontWeight: 400, color: "#8b949e" }}>
                  · {narr.citations.length} cite{narr.citations.length === 1 ? "" : "s"} ·{" "}
                  {narr.modelId || "?"} · v{narr.promptVersion || "?"} · {narr.attempts}×
                </span>
              </span>
            )}
          </div>
          {narr.error && <div style={{ color: "#f85149" }}>{narr.error}</div>}
          {narr.status === "degraded" && (narr.degradedReason || narr.failures?.length) && (
            <div
              style={{
                marginTop: 4,
                padding: "6px 8px",
                background: "#3a1f1f",
                borderLeft: "3px solid #f85149",
                fontSize: 11,
                color: "#ffa198",
              }}
            >
              <strong>citation post-check rejected this narration</strong>
              {narr.degradedReason && (
                <div style={{ marginTop: 2 }}>
                  primary reason: <code>{narr.degradedReason}</code>
                </div>
              )}
              {narr.failures && narr.failures.length > 0 && (
                <ul style={{ margin: "4px 0 0 0", paddingLeft: 16 }}>
                  {narr.failures.slice(0, 4).map((f, i) => (
                    <li key={i}>
                      <code>{f.reason}</code> at {f.path}:{f.startLine}-{f.endLine}
                    </li>
                  ))}
                  {narr.failures.length > 4 && <li>+{narr.failures.length - 4} more</li>}
                </ul>
              )}
              <div style={{ marginTop: 4, color: "#8b949e" }}>
                Click <em>refresh</em> after edits, or open <em>chat</em> to ask scoped questions.
              </div>
            </div>
          )}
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

        <div
          style={{
            padding: 8,
            borderTop: "1px solid #21262d",
            display: "flex",
            gap: 8,
            alignItems: "center",
          }}
        >
          <button
            onClick={() => setIdx((i) => Math.max(0, i - 1))}
            disabled={idx === 0}
            style={{ ...btn, minWidth: 0, flex: "0 1 auto" }}
            title={prev ? `back to ${prev.symbolName ?? "step " + idx}` : "no previous step"}
          >
            ◀ {prev?.symbolName ?? "prev"}
          </button>
          <span style={{ flex: 1, color: "#6e7681", fontSize: 11, textAlign: "center" }}>
            {next?.edge?.kind ? `next via ${next.edge.kind}` : `step ${idx + 1} / ${steps.length}`}
          </span>
          <button
            onClick={() => setIdx((i) => Math.min(steps.length - 1, i + 1))}
            disabled={idx >= steps.length - 1}
            style={{ ...btn, minWidth: 0, flex: "0 1 auto" }}
            title={next ? `forward to ${next.symbolName ?? "step " + (idx + 2)}` : "no next step"}
          >
            {next?.symbolName ?? "next"} ▶
          </button>
        </div>
      </div>
    </div>
  );
}

function shortPath(p: string): string {
  return p.split("/").slice(-2).join("/");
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
    const d = e.data as {
      status: string;
      degradedReason?: string;
      failures?: NarrationState["failures"];
    };
    return {
      ...prev,
      status: d.status,
      ...(d.degradedReason ? { degradedReason: d.degradedReason } : {}),
      ...(d.failures ? { failures: d.failures } : {}),
    };
  }
  if (e.type === "done") {
    const d = e.data as {
      status: string;
      modelId: string;
      promptVersion: string;
      attempts: number;
      degradedReason?: string;
    };
    return {
      ...prev,
      status: d.status,
      modelId: d.modelId,
      promptVersion: d.promptVersion,
      attempts: d.attempts,
      ...(d.degradedReason ? { degradedReason: d.degradedReason } : {}),
      done: true,
    };
  }
  if (e.type === "error") {
    return { ...prev, error: (e.data as { message: string }).message, done: true };
  }
  return prev;
}

function StepSpine({
  steps,
  idx,
  onPick,
  open,
  onToggle,
}: {
  steps: WalkthroughStep[];
  idx: number;
  onPick: (i: number) => void;
  open: boolean;
  onToggle: () => void;
}): React.ReactElement {
  if (!open) {
    return (
      <div
        onClick={onToggle}
        title={`expand path (${steps.length} steps)`}
        style={{
          width: 16,
          flex: "0 0 16px",
          borderRight: "1px solid #21262d",
          background: "#0d1117",
          cursor: "pointer",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: "#6e7681",
          fontSize: 11,
        }}
      >
        ▸
      </div>
    );
  }
  return (
    <div
      style={{
        width: 150,
        flex: "0 0 150px",
        borderRight: "1px solid #21262d",
        overflow: "auto",
        background: "#0d1117",
        fontSize: 11,
      }}
    >
      <div
        style={{
          padding: "8px 8px 4px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          color: "#8b949e",
          textTransform: "uppercase",
          letterSpacing: 0.4,
          fontSize: 10,
        }}
      >
        <span>Path ({steps.length})</span>
        <span onClick={onToggle} title="collapse" style={{ cursor: "pointer", color: "#6e7681" }}>
          ◂
        </span>
      </div>
      <ol style={{ margin: 0, padding: "0 0 8px", listStyle: "none" }}>
        {steps.map((s, i) => {
          const role = s.subsystemRole;
          const color = role
            ? (ROLE_COLORS[role] ?? { bg: "#21262d", fg: "#8b949e" })
            : { bg: "#21262d", fg: "#6e7681" };
          const active = i === idx;
          return (
            <li
              key={s.id}
              onClick={() => onPick(i)}
              style={{
                padding: "4px 8px 4px 6px",
                cursor: "pointer",
                background: active ? "#161b22" : "transparent",
                borderLeft: `3px solid ${active ? color.fg : "transparent"}`,
                display: "flex",
                gap: 6,
                alignItems: "center",
                whiteSpace: "nowrap",
                overflow: "hidden",
              }}
              title={`${s.symbolName ?? "?"}${s.subsystemName ? " · " + s.subsystemName : ""}`}
            >
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: 4,
                  background: color.fg,
                  flex: "0 0 8px",
                }}
              />
              <span
                style={{
                  color: active ? "#c9d1d9" : "#8b949e",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {s.symbolName ?? `step ${i + 1}`}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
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

function findSubsystem(
  macro: MacroResponse | null,
  symbolId: number | null
): MacroSubsystem | null {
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
      <div
        style={{
          margin: "8px 8px 0",
          padding: "6px 8px",
          background: "#0d1117",
          border: "1px dashed #30363d",
          borderRadius: 4,
          fontSize: 11,
          color: "#6e7681",
        }}
      >
        Starting walk{firstStepName ? ` at ${firstStepName}` : ""}. No macro subsystem context yet —
        run macro overview on Overview tab.
      </div>
    );
  }
  const color = ROLE_COLORS[sub.role] ?? { bg: "#21262d", fg: "#8b949e" };
  return (
    <div
      style={{
        margin: "8px 8px 0",
        padding: "8px 10px",
        background: "#0d1117",
        border: "1px solid #21262d",
        borderLeft: `3px solid ${color.fg}`,
        borderRadius: 4,
      }}
    >
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
        <strong style={{ color: "#c9d1d9", fontSize: 13 }}>Entering {sub.name}</strong>
        <span
          style={{
            background: color.bg,
            color: color.fg,
            padding: "1px 6px",
            borderRadius: 3,
            fontSize: 10,
            textTransform: "uppercase",
            letterSpacing: 0.4,
          }}
        >
          {sub.role}
        </span>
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
