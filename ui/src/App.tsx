import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from "react";
import {
  api,
  type GraphNode,
  type IndexSummary,
  type StatusInfo,
  type WalkthroughResponse,
  type WalkthroughStep,
} from "./api.js";
import { GraphView } from "./GraphView.js";
import { SubsystemGraphView } from "./SubsystemGraphView.js";
import { SubsystemDrillView } from "./SubsystemDrillView.js";
import { SubsystemAside } from "./SubsystemAside.js";
import { FilterChips, applyFilters, useNodeMeta, type ImplFilters } from "./FilterChips.js";
import { WalkthroughPlayer } from "./WalkthroughPlayer.js";
import { ChatPanel } from "./ChatPanel.js";
import { OverviewView } from "./views/OverviewView.js";
import { SearchPalette } from "./SearchPalette.js";
import { useNavHistory, useApplySuppress } from "./useNavHistory.js";

type Level = 1 | 2 | 3 | 4;
type ViewId = "purpose" | "design" | "implementation";
type RightTab = "walkthrough" | "chat";

interface NavSnap {
  view: ViewId;
  selectedId: number | null;
  selectedSubsystemName: string | null;
  drillSubsystem: string | null;
}

function navEq(a: NavSnap, b: NavSnap): boolean {
  return (
    a.view === b.view &&
    a.selectedId === b.selectedId &&
    a.selectedSubsystemName === b.selectedSubsystemName &&
    a.drillSubsystem === b.drillSubsystem
  );
}

const VIEWS: { id: ViewId; label: string; hint: string }[] = [
  { id: "purpose", label: "Purpose", hint: "what is this repo, where to start" },
  { id: "design", label: "Design", hint: "subsystems and how they wire together" },
  { id: "implementation", label: "Implementation", hint: "symbols and call chains" },
];

const DENSITY_LABELS: Record<Level, string> = { 1: "50", 2: "100", 3: "200", 4: "all" };

export function App(): JSX.Element {
  const [status, setStatus] = useState<StatusInfo | null>(null);
  const [summary, setSummary] = useState<IndexSummary | null>(null);
  const [view, setView] = useState<ViewId>("purpose");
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
  const [selectedSubsystemName, setSelectedSubsystemName] = useState<string | null>(null);
  const [drillSubsystem, setDrillSubsystem] = useState<string | null>(null);
  const [implFilters, setImplFilters] = useState<ImplFilters>({
    subsystems: [],
    roles: [],
    dirs: [],
    kinds: [],
  });

  const nav = useNavHistory<NavSnap>(
    { view: "purpose", selectedId: null, selectedSubsystemName: null, drillSubsystem: null },
    navEq
  );
  const { suppress, take } = useApplySuppress();

  useEffect(() => {
    if (take()) return;
    nav.push({
      view,
      selectedId: selected?.symbolId ?? null,
      selectedSubsystemName,
      drillSubsystem,
    });
  }, [view, selected?.symbolId, selectedSubsystemName, drillSubsystem]);

  const applySnap = useCallback(
    (snap: NavSnap) => {
      suppress();
      setView(snap.view);
      setSelectedSubsystemName(snap.selectedSubsystemName);
      setDrillSubsystem(snap.drillSubsystem);
      if (snap.selectedId == null) {
        setSelected(null);
      } else {
        const n = nodes.find((x) => x.symbolId === snap.selectedId);
        if (n) setSelected(n);
        else {
          // Not in current node set — synthesize a stub like onPick does.
          api
            .walkthrough(snap.selectedId, `L${level}` as "L1" | "L2" | "L3" | "L4")
            .then((w) => {
              setZoomStack([]);
              setWalk(w);
              setSelected({
                symbolId: snap.selectedId!,
                score: 0,
                name: null,
                fqName: null,
                kind: null,
                span: w.walkthrough.steps[0]?.span ?? null,
              } as GraphNode);
            })
            .catch((e: Error) => setErr(e.message));
        }
      }
    },
    [nodes, level, suppress]
  );

  const goBack = useCallback(() => {
    const snap = nav.back();
    if (snap) applySnap(snap);
  }, [nav, applySnap]);

  const goForward = useCallback(() => {
    const snap = nav.forward();
    if (snap) applySnap(snap);
  }, [nav, applySnap]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Alt/Cmd+[ = back, Alt/Cmd+] = forward, like browsers
      if ((e.metaKey || e.altKey) && e.key === "[") {
        e.preventDefault();
        goBack();
      } else if ((e.metaKey || e.altKey) && e.key === "]") {
        e.preventDefault();
        goForward();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [goBack, goForward]);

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

  const onDividerDown = (e: React.MouseEvent) => {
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
  };

  const current = zoomStack[zoomStack.length - 1] ?? walk;
  const steps = current?.walkthrough.steps ?? [];
  const focusedStep = steps[stepIdx] ?? steps[0] ?? null;

  const rightPane = (
    <div style={{ overflow: "hidden", display: "flex", flexDirection: "column" }}>
      <div style={{ display: "flex", gap: 4, padding: 6, borderBottom: "1px solid #21262d" }}>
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
  );

  const divider = (
    <div
      onMouseDown={onDividerDown}
      style={{
        cursor: "col-resize",
        background: "#21262d",
        borderLeft: "1px solid #161b22",
        borderRight: "1px solid #161b22",
      }}
      title="drag to resize"
    />
  );

  return (
    <div className="dora-app">
      <header className="dora-header">
        <strong>Dora</strong>
        <span style={{ color: "#8b949e" }}>{summary?.repoPath ?? "…"}</span>
        <span style={{ display: "flex", gap: 2, marginLeft: 8 }}>
          <button
            onClick={goBack}
            disabled={!nav.canBack}
            style={navBtnStyle(nav.canBack)}
            title={`back (${nav.idx}/${nav.len - 1}) · ⌥[`}
          >
            ←
          </button>
          <button
            onClick={goForward}
            disabled={!nav.canForward}
            style={navBtnStyle(nav.canForward)}
            title="forward · ⌥]"
          >
            →
          </button>
        </span>
        <span style={{ display: "flex", gap: 4, marginLeft: 16 }}>
          {VIEWS.map((v) => (
            <button
              key={v.id}
              onClick={() => setView(v.id)}
              style={btnStyle(view === v.id)}
              title={v.hint}
            >
              {v.label}
            </button>
          ))}
        </span>
        <span style={{ marginLeft: "auto", display: "flex", gap: 6, alignItems: "center" }}>
          <button onClick={() => setPaletteOpen(true)} style={btnStyle(false)} title="search">
            search (Cmd-K)
          </button>
          {view === "implementation" && zoomStack.length > 0 && (
            <button onClick={onZoomOut} style={btnStyle(false)}>
              ← zoom out ({zoomStack.length})
            </button>
          )}
          {view === "implementation" && (
            <>
              <span style={{ color: "#8b949e", fontSize: 11, marginLeft: 6 }}>density:</span>
              {(["L1", "L2", "L3", "L4"] as const).map((lvl, i) => (
                <button
                  key={lvl}
                  onClick={() => setLevel((i + 1) as Level)}
                  style={btnStyle(level === i + 1)}
                  title={`top ${DENSITY_LABELS[(i + 1) as Level]} by PageRank`}
                >
                  {DENSITY_LABELS[(i + 1) as Level]}
                </button>
              ))}
            </>
          )}
        </span>
      </header>

      {err && <div style={{ padding: 8, color: "#f85149" }}>error: {err}</div>}

      <SearchPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onPick={(id) => {
          setView("implementation");
          onPick(id);
        }}
      />

      <div className="dora-main">
        {view === "purpose" && (
          <section style={{ gridColumn: "1 / -1", overflow: "hidden" }}>
            <OverviewView
              onPick={(id) => {
                setView("implementation");
                onPick(id);
              }}
            />
          </section>
        )}

        {view === "design" && (
          <>
            <SubsystemAside
              selectedName={selectedSubsystemName}
              onSelectSubsystem={(name) => {
                setSelectedSubsystemName(name);
                if (drillSubsystem) setDrillSubsystem(name);
              }}
              onPickMember={onPick}
              onDrillSubsystem={setDrillSubsystem}
              focusedSymbolId={focusedStep?.symbolId ?? selected?.symbolId ?? null}
            />
            <section
              className="dora-content"
              style={{
                padding: 0,
                display: "grid",
                gridTemplateColumns: `1fr 6px ${playerWidth}px`,
                overflow: "hidden",
              }}
            >
              <div style={{ display: "flex", flexDirection: "column", overflow: "hidden" }}>
                <div
                  style={{
                    padding: "4px 8px",
                    borderBottom: "1px solid #21262d",
                    fontSize: 12,
                    color: "#8b949e",
                    display: "flex",
                    gap: 6,
                    alignItems: "center",
                  }}
                >
                  {drillSubsystem ? (
                    <>
                      <button onClick={() => setDrillSubsystem(null)} style={btnStyle(false)}>
                        ← Subsystems
                      </button>
                      <span style={{ color: "#6e7681" }}>›</span>
                      <span style={{ color: "#e6edf3" }}>{drillSubsystem}</span>
                      <span style={{ color: "#6e7681", marginLeft: 8 }}>
                        ghost nodes link to cross-subsystem callers/callees
                      </span>
                    </>
                  ) : (
                    <span>Subsystems · click to select, double-click to drill in</span>
                  )}
                </div>
                <div style={{ flex: 1, minHeight: 0 }}>
                  {drillSubsystem ? (
                    <SubsystemDrillView
                      subsystemName={drillSubsystem}
                      selectedSymbolId={focusedStep?.symbolId ?? selected?.symbolId ?? null}
                      onPickMember={onPick}
                      onPickGhost={(name) => {
                        setSelectedSubsystemName(name);
                        setDrillSubsystem(name);
                      }}
                    />
                  ) : (
                    <SubsystemGraphView
                      selectedSubsystemName={selectedSubsystemName}
                      onSelectSubsystem={(sub) => setSelectedSubsystemName(sub.name)}
                      onDrillSubsystem={(sub) => {
                        setSelectedSubsystemName(sub.name);
                        setDrillSubsystem(sub.name);
                      }}
                    />
                  )}
                </div>
              </div>
              {divider}
              {rightPane}
            </section>
          </>
        )}

        {view === "implementation" && (
          <ImplementationPane
            nodes={nodes}
            selected={selected}
            setSelected={setSelected}
            steps={steps}
            focusedSymbolId={focusedStep?.symbolId ?? selected?.symbolId ?? null}
            onPick={onPick}
            onZoom={onZoom}
            playerWidth={playerWidth}
            divider={divider}
            rightPane={rightPane}
            filters={implFilters}
            setFilters={setImplFilters}
          />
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

interface ImplPaneProps {
  nodes: GraphNode[];
  selected: GraphNode | null;
  setSelected: (n: GraphNode) => void;
  steps: WalkthroughStep[];
  focusedSymbolId: number | null;
  onPick: (id: number) => void;
  onZoom: (step: WalkthroughStep) => void;
  playerWidth: number;
  divider: React.ReactElement;
  rightPane: React.ReactElement;
  filters: ImplFilters;
  setFilters: (f: ImplFilters) => void;
}

function ImplementationPane(props: ImplPaneProps): React.ReactElement {
  const {
    nodes,
    selected,
    setSelected,
    steps,
    focusedSymbolId,
    onPick,
    onZoom,
    playerWidth,
    divider,
    rightPane,
    filters,
    setFilters,
  } = props;
  const { metaById } = useNodeMeta(nodes);
  const filtered = useMemo(
    () => applyFilters(nodes, filters, metaById),
    [nodes, filters, metaById]
  );

  return (
    <>
      <aside className="dora-side">
        <div style={{ fontSize: 12, color: "#8b949e", marginBottom: 6 }}>
          {filtered.length === nodes.length
            ? `top ${nodes.length} by PageRank`
            : `${filtered.length} / ${nodes.length} after filter`}
        </div>
        <ul className="dora-node-list">
          {filtered.map((n) => (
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
        <div style={{ display: "flex", flexDirection: "column", overflow: "hidden" }}>
          <FilterChips nodes={nodes} value={filters} onChange={setFilters} />
          <div style={{ flex: 1, minHeight: 0 }}>
            <GraphView
              nodes={filtered}
              steps={steps}
              selectedSymbolId={focusedSymbolId}
              onPick={onPick}
              onZoom={onZoom}
            />
          </div>
        </div>
        {divider}
        {rightPane}
      </section>
    </>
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

function navBtnStyle(enabled: boolean): React.CSSProperties {
  return {
    background: "transparent",
    color: enabled ? "inherit" : "#484f58",
    border: "1px solid #30363d",
    borderRadius: 4,
    padding: "2px 8px",
    cursor: enabled ? "pointer" : "not-allowed",
    fontFamily: "monospace",
    minWidth: 26,
  };
}
