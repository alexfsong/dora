export interface IndexSummary {
  repoPath: string;
  lastIndexedAt: number | null;
  fileCount: number;
  symbolCount: number;
  edgeCount: number;
  entryPointCount: number;
  langs: { language: string; files: number }[];
}

export interface StatusInfo {
  version: string;
  repoPath: string;
  provider: { id: string; modelId: string };
  outboundCalls: { session: number; lifetime: number };
  indexState: { lastIndexedAt: number | null };
}

export interface GraphNode {
  symbolId: number;
  score: number;
  name: string | null;
  fqName: string | null;
  kind: string | null;
  span: { filePath: string; startLine: number; endLine: number } | null;
}

export interface GraphLevelResponse {
  level: string;
  limit: number;
  nodes: GraphNode[];
}

export interface SpanRef {
  filePath: string;
  startLine: number;
  startCol: number;
  endLine: number;
  endCol: number;
}

export interface WalkthroughStep {
  id: string;
  symbolId: number;
  entryPointSymbolId: number;
  pathSymbolIds: number[];
  depth: number;
  level: "L1" | "L2" | "L3" | "L4";
  span: SpanRef;
  importance: number;
  pinned: boolean;
  edge?: {
    fromSymbolId: number;
    toSymbolId: number;
    kind: string;
    resolution: "static" | "inferred";
    site?: SpanRef;
  };
  narrationRef?: string;
  symbolName?: string;
  symbolKind?: string;
  subsystemName?: string;
  subsystemRole?: string;
  fromSymbolName?: string;
}

export interface WalkthroughResponse {
  walkthrough: {
    id: string;
    entryPointSymbolId: number;
    level: "L1" | "L2" | "L3" | "L4";
    steps: WalkthroughStep[];
  };
  unreachablePins: number[];
}

async function json<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init);
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return (await res.json()) as T;
}

async function csrfToken(): Promise<string> {
  const r = await fetch("/csrf");
  const j = (await r.json()) as { token: string };
  return j.token;
}

let cachedToken: string | null = null;
async function csrfHeader(): Promise<Record<string, string>> {
  if (!cachedToken) cachedToken = await csrfToken();
  return { "x-dora-csrf": cachedToken };
}

export interface SourceSlice {
  filePath: string;
  startLine: number;
  endLine: number;
  totalLines: number;
  text: string;
  highlight: { startLine: number; endLine: number };
}

export const api = {
  status: () => json<StatusInfo>("/status"),
  summary: () => json<IndexSummary>("/index/summary"),
  source: (path: string, start?: number, end?: number, contextLines = 3) => {
    const qs = new URLSearchParams({ path, contextLines: String(contextLines) });
    if (start !== undefined) qs.set("start", String(start));
    if (end !== undefined) qs.set("end", String(end));
    return json<SourceSlice>(`/source?${qs.toString()}`);
  },
  level: (n: 1 | 2 | 3 | 4, limit = 50) =>
    json<GraphLevelResponse>(`/graph/level/${n}?limit=${limit}`),
  walkthrough: (symbolId: number, level?: "L1" | "L2" | "L3" | "L4") => {
    const qs = level ? `?level=${level}` : "";
    return json<WalkthroughResponse>(`/walkthrough/${symbolId}${qs}`);
  },
  zoom: async (step: WalkthroughStep): Promise<WalkthroughResponse> => {
    const headers = { "content-type": "application/json", ...(await csrfHeader()) };
    const res = await fetch("/walkthrough/zoom", {
      method: "POST",
      headers,
      body: JSON.stringify({ step }),
    });
    if (!res.ok) throw new Error(`zoom: ${res.status}`);
    return (await res.json()) as WalkthroughResponse;
  },
  csrf: csrfHeader,
  entryPoints: () => json<{ entries: EntryPoint[] }>("/entry-points"),
  modules: (limit = 200) =>
    json<{
      nodes: { id: number; path: string; language: string | null }[];
      edges: { from_file: number; to_file: number }[];
    }>(`/graph/modules?limit=${limit}`),
  overview: () => json<OverviewResponse>("/overview"),
  search: (q: string, limit = 25) =>
    json<SearchResponse>(`/search?q=${encodeURIComponent(q)}&limit=${limit}`),
  symbolCard: (symbolId: number) => json<SymbolCard>(`/symbol/${symbolId}/card`),
  macro: (refresh = false) =>
    json<MacroResponse>(`/macro${refresh ? "?refresh=1" : ""}`),
  repoIdentity: (refresh = false) =>
    json<RepoIdentity>(`/repo-identity${refresh ? "?refresh=1" : ""}`),
  subsystemGraph: () => json<SubsystemGraphResponse>("/graph/subsystems"),
  subsystemDrill: (name: string) =>
    json<SubsystemDrillResponse>(`/graph/subsystem/${encodeURIComponent(name)}`),
  directoryGraph: () => json<DirectoryGraphResponse>("/graph/directories"),
};

export interface SubsystemDrillMember {
  symbolId: number;
  name: string;
  kind: string;
  filePath: string;
  pr: number;
}

export interface SubsystemDrillEdge {
  from: number;
  to: number;
  kind: string;
  count: number;
}

export interface SubsystemDrillGhost {
  subsystem: string;
  role: string;
  edges: number;
  direction: "in" | "out";
}

export interface SubsystemDrillResponse {
  name: string;
  role: string;
  purpose: string;
  members: SubsystemDrillMember[];
  intraEdges: SubsystemDrillEdge[];
  ghosts: SubsystemDrillGhost[];
}

export interface DirectoryGraphNode {
  id: string;
  name: string;
  fileCount: number;
  languages: string[];
}

export interface DirectoryGraphEdge {
  from: string;
  to: string;
  count: number;
}

export interface DirectoryGraphResponse {
  nodes: DirectoryGraphNode[];
  edges: DirectoryGraphEdge[];
}

export interface SubsystemGraphNode {
  id: string;
  name: string;
  role: string;
  purpose: string;
  memberCount: number;
  topMemberId: number | null;
  topMemberName: string | null;
}

export interface SubsystemGraphEdge {
  from: string;
  to: string;
  weight: number;
}

export interface SubsystemGraphResponse {
  nodes: SubsystemGraphNode[];
  edges: SubsystemGraphEdge[];
  available: boolean;
}

export interface RepoIdentity {
  name: string;
  description: string | null;
  language: string | null;
  readme: string | null;
  packageDescription: string | null;
  sources: string[];
  fileCount: number;
  symbolCount: number;
  generatedAt: number;
  cached?: boolean;
}

export interface MacroMember {
  id: number;
  name: string;
  fqName: string;
  kind: string;
  filePath: string;
  pr: number;
}

export interface MacroSubsystem {
  name: string;
  role: string;
  purpose: string;
  rationale: string;
  source: string;
  topicProfile: string[];
  memberIds: number[];
  members: MacroMember[];
}

export interface MacroFold {
  from: string;
  into: string;
  n: number;
  overlap: number;
}

export interface MacroResponse {
  generatedAt: number;
  repoPath: string;
  totals: {
    symbols: number;
    callEdges: number;
    sampled: number;
    llmPlaced: number;
    fallbackPlaced: number;
    hallucinated: number;
    proposed: number;
  };
  subsystems: MacroSubsystem[];
  folds: MacroFold[];
  crossSub: {
    crossEdges: number;
    totalSubEdges: number;
    topBridges: { pair: string; edges: number }[];
  };
  runtimeMs: number;
  cached?: boolean;
}

export interface SearchHit {
  id: number;
  name: string;
  fqName: string;
  kind: string;
  filePath: string;
  startLine: number;
  endLine: number;
  pr: number;
  score: number;
  matchReason: "exact" | "prefix" | "substring" | "fqname" | "file";
}
export interface SearchResponse {
  query: string;
  hits: SearchHit[];
}

export interface CardSymbol {
  id: number;
  name: string;
  fqName: string;
  kind: string;
  filePath: string;
  startLine: number;
  endLine: number;
  pr: number;
  community: number | null;
}
export interface CardEdge {
  id: number;
  name: string;
  fqName: string;
  kind: string;
  filePath: string;
  startLine: number;
  endLine: number;
  pr: number;
  resolution: string;
  siteStartLine: number;
}
export interface SymbolCardSymbol extends CardSymbol {
  docComment?: string | null;
}
export interface SymbolCard {
  symbol: SymbolCardSymbol;
  signature: string | null;
  importance: { rank: number | null; score: number };
  community: { id: number | null; siblingCount: number; label: string | null };
  calls: CardEdge[];
  calledBy: CardEdge[];
  tests: CardEdge[];
  metrics: { lines: number; outDegree: number; inDegree: number };
}

export interface OverviewSymbol {
  id: number;
  name: string;
  fqName: string;
  kind: string;
  filePath: string;
  startLine: number;
  endLine: number;
  pr: number;
  community: number | null;
}

export interface OverviewSubsystem {
  id: number;
  size: number;
  totalPr: number;
  dominantDir: string;
  label: string;
  top: OverviewSymbol[];
}

export interface OverviewHotPath {
  chain: OverviewSymbol[];
  score: number;
}

export interface OverviewResponse {
  generatedAt: number;
  filtered: { excluded: number; kept: number };
  subsystems: OverviewSubsystem[];
  apiSurface: OverviewSymbol[];
  hotPaths: OverviewHotPath[];
  tour: OverviewSymbol[];
}

export interface EntryPoint {
  symbolId: number;
  entryKind: string;
  source: string;
  framework: string | null;
  name: string | null;
  fqName: string | null;
  kind: string | null;
  span: { filePath: string; startLine: number; endLine: number } | null;
}

export interface NarrationEvent {
  type: "token" | "citation" | "postcheck" | "done" | "error";
  data: unknown;
}

export interface NarrationPayload {
  stepOrSymbolId: string;
  span: { filePath: string; startLine: number; endLine: number; text: string };
  walkPosition?: {
    idx: number;
    total: number;
    prevName?: string;
    nextName?: string;
  };
}

export interface NarrationFailure {
  reason: string;
  path: string;
  startLine: number;
  endLine: number;
}

async function streamSse(
  url: string,
  body: unknown,
  onEvent: (e: NarrationEvent) => void,
  signal?: AbortSignal
): Promise<void> {
  const headers = { "content-type": "application/json", ...(await csrfHeader()) };
  const res = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    ...(signal ? { signal } : {}),
  });
  if (!res.ok || !res.body) throw new Error(`${url}: ${res.status}`);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buf.indexOf("\n\n")) >= 0) {
      const chunk = buf.slice(0, idx);
      buf = buf.slice(idx + 2);
      let event = "message";
      let data = "";
      for (const line of chunk.split("\n")) {
        if (line.startsWith("event:")) event = line.slice(6).trim();
        else if (line.startsWith("data:")) data += line.slice(5).trim();
      }
      if (data) {
        try {
          onEvent({ type: event as NarrationEvent["type"], data: JSON.parse(data) });
        } catch {
          onEvent({ type: event as NarrationEvent["type"], data });
        }
      }
    }
  }
}

export function streamNarration(
  payload: NarrationPayload,
  onEvent: (e: NarrationEvent) => void,
  signal?: AbortSignal
): Promise<void> {
  return streamSse("/narration", payload, onEvent, signal);
}

export interface ChatPayload {
  span: NarrationPayload["span"];
  question: string;
}

export interface NarrationCacheStatus {
  cached: boolean;
  stale: boolean;
  cachedContentHash?: string;
  modelId?: string;
  promptVersion?: string;
  status?: string;
  createdAt?: number;
}

export async function getNarrationStatus(
  stepOrSymbolId: string,
  currentHash?: string
): Promise<NarrationCacheStatus> {
  const qs = new URLSearchParams({ stepOrSymbolId });
  if (currentHash) qs.set("currentHash", currentHash);
  return json<NarrationCacheStatus>(`/narration/status?${qs.toString()}`);
}

export async function refreshNarration(stepOrSymbolId: string): Promise<{ cleared: number }> {
  const headers = { "content-type": "application/json", ...(await csrfHeader()) };
  const res = await fetch("/narration/refresh", {
    method: "POST",
    headers,
    body: JSON.stringify({ stepOrSymbolId }),
  });
  if (!res.ok) throw new Error(`refresh: ${res.status}`);
  return (await res.json()) as { cleared: number };
}

export async function sha256Hex(text: string): Promise<string> {
  const buf = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function streamChat(
  payload: ChatPayload,
  onEvent: (e: NarrationEvent) => void,
  signal?: AbortSignal
): Promise<void> {
  return streamSse("/chat", payload, onEvent, signal);
}
