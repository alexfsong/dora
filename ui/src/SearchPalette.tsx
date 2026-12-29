import { useEffect, useRef, useState } from "react";
import { api, type SearchHit } from "./api.js";

export interface SearchPaletteProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onPick: (symbolId: number) => void;
}

export function SearchPalette({
  open,
  onClose,
  onPick,
}: SearchPaletteProps): React.ReactElement | null {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [cursor, setCursor] = useState(0);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const reqIdRef = useRef(0);

  useEffect(() => {
    if (open) {
      setQ("");
      setHits([]);
      setCursor(0);
      // focus input after mount
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    if (q.trim().length === 0) {
      setHits([]);
      return;
    }
    const reqId = ++reqIdRef.current;
    setLoading(true);
    const t = setTimeout(() => {
      api
        .search(q, 30)
        .then((r) => {
          if (reqId !== reqIdRef.current) return;
          setHits(r.hits);
          setCursor(0);
        })
        .catch(() => {
          if (reqId !== reqIdRef.current) return;
          setHits([]);
        })
        .finally(() => {
          if (reqId === reqIdRef.current) setLoading(false);
        });
    }, 90);
    return () => clearTimeout(t);
  }, [q, open]);

  if (!open) return null;

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setCursor((c) => Math.min(hits.length - 1, c + 1));
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      setCursor((c) => Math.max(0, c - 1));
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      const hit = hits[cursor];
      if (hit) {
        onPick(hit.id);
        onClose();
      }
    }
  };

  return (
    <div
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.6)",
        zIndex: 1000,
        display: "flex",
        alignItems: "flex-start",
        justifyContent: "center",
        paddingTop: "10vh",
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "min(720px, 90vw)",
          background: "#161b22",
          border: "1px solid #30363d",
          borderRadius: 8,
          boxShadow: "0 10px 40px rgba(0,0,0,0.5)",
          overflow: "hidden",
        }}
      >
        <input
          ref={inputRef}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={onKey}
          placeholder="Search symbols, files…  ↑↓ navigate · ↵ open · esc close"
          style={{
            width: "100%",
            background: "#0d1117",
            color: "#c9d1d9",
            border: "none",
            borderBottom: "1px solid #30363d",
            padding: "12px 16px",
            fontSize: 15,
            outline: "none",
            boxSizing: "border-box",
          }}
        />
        <div style={{ maxHeight: "55vh", overflow: "auto" }}>
          {hits.length === 0 && q.trim() && !loading && (
            <div style={{ padding: 16, color: "#8b949e" }}>no matches</div>
          )}
          {hits.length === 0 && !q.trim() && (
            <div style={{ padding: 16, color: "#8b949e", fontSize: 13 }}>
              Type to search by name, fully-qualified name, or file path. Results ranked by match
              quality × PageRank.
            </div>
          )}
          {hits.map((h, i) => (
            <div
              key={h.id}
              onMouseEnter={() => setCursor(i)}
              onClick={() => {
                onPick(h.id);
                onClose();
              }}
              style={{
                padding: "8px 14px",
                cursor: "pointer",
                background: i === cursor ? "#1f3a52" : "transparent",
                borderBottom: "1px solid #21262d",
                display: "flex",
                alignItems: "baseline",
                gap: 10,
              }}
            >
              <span style={{ color: "#79c0ff", fontFamily: "monospace", fontSize: 14 }}>
                {h.name}
              </span>
              <span style={{ color: "#6e7681", fontSize: 11 }}>{h.kind}</span>
              <span style={{ color: "#8b949e", fontSize: 12, flex: 1 }}>
                {h.fqName !== h.name && <span>{h.fqName} · </span>}
                {h.filePath}:{h.startLine}
              </span>
              <span
                style={{
                  fontSize: 10,
                  color: "#6e7681",
                  background: "#21262d",
                  padding: "1px 5px",
                  borderRadius: 3,
                }}
                title={`score ${h.score.toFixed(1)}`}
              >
                {h.matchReason}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
