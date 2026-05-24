import { useCallback, useEffect, useRef, useState, type JSX } from "react";
import {
  api,
  type GraphNode,
  type IndexSummary,
  type StatusInfo,
  type WalkthroughResponse,
  type WalkthroughStep,
} from "./api.js";
import { GraphView } from "./GraphView.js";
import { WalkthroughPlayer } from "./WalkthroughPlayer.js";
import { ChatPanel } from "./ChatPanel.js";
import { ModuleGraphView } from "./views/ModuleGraphView.js";
import { OverviewView } from "./views/OverviewView.js";
import { SearchPalette } from "./SearchPalette.js";

type Level = 1 | 2 | 3 | 4;
type ViewId = "overview" | "c4" | "modules";
type RightTab = "walkthrough" | "chat";

const VIEWS: { id: ViewId; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "c4", label: "C4 zoom" },
  { id: "modules", label: "Modules" },
];

export function App(): JSX.Element {
  const [status, setStatus] = useState<StatusInfo | null>(null);
  const [summary, setSummary] = useState<IndexSummary | null>(null);
  const [view, setView] = useState<ViewId>("overview");
  const [level, setLevel] = useState<Level>(1);
  const [nodes, setNodes] = useState<GraphNode[]>([]);
  const [selected, setSelected] = useState<GraphNode | null>(null);
  const [walk, setWalk] = useState<WalkthroughResponse | null>(null);
  const [zoomStack, setZoomStack] = useState<WalkthroughResponse[]>([]);
  const [rightTab, setRightTab] = useState<RightTab>("walkthrough");
  const [stepIdx, setStepIdx] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [playerWidth, setPlayerWidth] = useState(480);
  const dragRef = useRef<{ startX: number; startW: number } | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    Promise.all([api.status(), api.summary()])
      .then(([s, sum]) => {
        setStatus(s);
        setSummary(sum);
      })
      .catch((e: Error) => setErr(e.message));
  }, []);

  useEffect(() => {
    api
      .level(level)
      .then((g) => {
        setNodes(g.nodes);
        setSelected(g.nodes[0] ?? null);
        setZoomStack([]);
      })
      .catch((e: Error) => setErr(e.message));
  }, [level]);

  useEffect(() => {
    if (!selected) {
      setWalk(null);
      return;
    }
    api
      .walkthrough(selected.symbolId, `L${level}` as "L1" | "L2" | "L3" | "L4")
      .then(setWalk)
      .catch((e: Error) => setErr(e.message));
  }, [selected, level]);

  const onPick = useCallback(
    (symbolId: number) => {
      const n = nodes.find((x) => x.symbolId === symbolId);
      if (n) setSelected(n);
      else {
        api
          .walkthrough(symbolId, `L${level}` as "L1" | "L2" | "L3" | "L4")
          .then((w) => {
            setZoomStack([]);
            setWalk(w);
            setSelected({
              symbolId,
              score: 0,
              name: null,
              fqName: null,
              kind: null,
              span: w.walkthrough.steps[0]?.span ?? null,
            } as GraphNode);
          })
          .catch((e: Error) => setErr(e.message));
      }
    },
    [nodes, level]
  );

  const onZoom = useCallback(async (step: WalkthroughStep) => {
    try {
      const child = await api.zoom(step);
      setZoomStack((s) => [...s, child]);
    } catch (e) {
      setErr((e as Error).message);
    }
  }, []);

  const onZoomOut = useCallback(() => {
    setZoomStack((s) => s.slice(0, -1));
  }, []);

  const current = zoomStack[zoomStack.length - 1] ?? walk;
  const steps = current?.walkthrough.steps ?? [];
  const focusedStep = steps[stepIdx] ?? steps[0] ?? null;

  return (
    <div className="dora-app">
      <header className="dora-header">
        <strong>Dora</strong>
        <span style={{ color: "#8b949e" }}>{summary?.repoPath ?? "…"}</span>
        <span style={{ display: "flex", gap: 4, marginLeft: 16 }}>
          {VIEWS.map((v) => (
            <button key={v.id} onClick={() => setView(v.id)} style={btnStyle(view === v.id)}>
              {v.label}
            </button>
          ))}
        </span>
        <span style={{ marginLeft: "auto", display: "flex", gap: 6, alignItems: "center" }}>
          <button onClick={() => setPaletteOpen(true)} style={btnStyle(false)} title="search">
            search (Cmd-K)
          </button>
          {view === "c4" && zoomStack.length > 0 && (
            <button onClick={onZoomOut} style={btnStyle(false)}>
              ← zoom out ({zoomStack.length})
            </button>
          )}
          {view === "c4" &&
            (["L1", "L2", "L3", "L4"] as const).map((lvl, i) => (
              <button
                key={lvl}
                onClick={() => setLevel((i + 1) as Level)}
                style={btnStyle(level === i + 1)}
              >
                {lvl}
              </button>
            ))}
        </span>
      </header>

      {err && <div style={{ padding: 8, color: "#f85149" }}>error: {err}</div>}

      <SearchPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onPick={(id) => {
          setView("c4");
          onPick(id);
        }}
      />

      <div className="dora-main">
        {view === "c4" ? (
          <>
            <aside className="dora-side">
              <div style={{ fontSize: 12, color: "#8b949e", marginBottom: 6 }}>
                top {nodes.length} by PageRank
              </div>
              <ul className="dora-node-list">
                {nodes.map((n) => (
                  <li
                    key={n.symbolId}
                    className={selected?.symbolId === n.symbolId ? "selected" : ""}
                    onClick={() => setSelected(n)}
                  >
                    <span>{n.name ?? `#${n.symbolId}`}</span>
                    <span className="dora-kind">{n.kind}</span>
                  </li>
                ))}
              </ul>
            </aside>

            <section
              className="dora-content"
              style={{
                padding: 0,
                display: "grid",
                gridTemplateColumns: `1fr 6px ${playerWidth}px`,
                overflow: "hidden",
              }}
            >
              <div style={{ minHeight: 400 }}>
                <GraphView
                  nodes={nodes}
                  steps={steps}
                  selectedSymbolId={focusedStep?.symbolId ?? selected?.symbolId ?? null}
                  onPick={onPick}
                  onZoom={onZoom}
                />
              </div>
              <div
                onMouseDown={(e) => {
                  dragRef.current = { startX: e.clientX, startW: playerWidth };
                  const onMove = (ev: MouseEvent) => {
                    if (!dragRef.current) return;
                    const dx = dragRef.current.startX - ev.clientX;
                    const w = Math.min(900, Math.max(280, dragRef.current.startW + dx));
                    setPlayerWidth(w);
                  };
                  const onUp = () => {
                    dragRef.current = null;
                    window.removeEventListener("mousemove", onMove);
                    window.removeEventListener("mouseup", onUp);
                  };
                  window.addEventListener("mousemove", onMove);
                  window.addEventListener("mouseup", onUp);
                }}
                style={{
                  cursor: "col-resize",
                  background: "#21262d",
                  borderLeft: "1px solid #161b22",
                  borderRight: "1px solid #161b22",
                }}
                title="drag to resize"
              />
              <div style={{ overflow: "hidden", display: "flex", flexDirection: "column" }}>
                <div
                  style={{ display: "flex", gap: 4, padding: 6, borderBottom: "1px solid #21262d" }}
                >
                  <button
                    onClick={() => setRightTab("walkthrough")}
                    style={btnStyle(rightTab === "walkthrough")}
                  >
                    walkthrough
                  </button>
                  <button onClick={() => setRightTab("chat")} style={btnStyle(rightTab === "chat")}>
                    chat
                  </button>
                </div>
                <div style={{ flex: 1, overflow: "hidden" }}>
                  {rightTab === "walkthrough" && current && (
                    <WalkthroughPlayer
                      steps={current.walkthrough.steps}
                      walkthroughId={current.walkthrough.id}
                      onStepChange={setStepIdx}
                      onPickSymbol={onPick}
                    />
                  )}
                  {rightTab === "chat" && <ChatPanel step={focusedStep} />}
                </div>
              </div>
            </section>
          </>
        ) : view === "overview" ? (
          <section style={{ gridColumn: "1 / -1", overflow: "hidden" }}>
            <OverviewView
              onPick={(id) => {
                setView("c4");
                onPick(id);
              }}
            />
          </section>
        ) : (
          <section style={{ gridColumn: "1 / -1" }}>
            <ModuleGraphView />
          </section>
        )}
      </div>

      <footer className="dora-footer">
        <span>
          provider: {status?.provider.id ?? "?"} ({status?.provider.modelId ?? "?"})
        </span>
        <span>outbound: {status?.outboundCalls.session ?? 0}</span>
        <span style={{ marginLeft: "auto" }}>
          {summary?.fileCount ?? 0} files · {summary?.symbolCount ?? 0} symbols ·{" "}
          {summary?.entryPointCount ?? 0} entry points · {steps.length} steps
          {zoomStack.length > 0 && ` · zoom depth ${zoomStack.length}`}
        </span>
      </footer>
    </div>
  );
}

function btnStyle(active: boolean): React.CSSProperties {
  return {
    background: active ? "#1f3a52" : "transparent",
    color: "inherit",
    border: "1px solid #30363d",
    borderRadius: 4,
    padding: "2px 8px",
    cursor: "pointer",
  };
}
