// Lettura pura del payload `fub:graph-local` mandato dal provider (T4/T13).
// Sostituisce `lgvWalk` di `PLAN-ui/vicini.js` senza fare domande all'indice.

export type WalkDir = "out" | "in" | "both";

export interface WalkEdge {
  k: string;
  a: string;
  b: string;
  fw: boolean;
  bw: boolean;
}

export interface Walk {
  seed: string;
  depth: 1 | 2 | 3;
  dir: WalkDir;
  d: Map<string, number>;
  via: Map<string, string>;
  edges: WalkEdge[];
  total: number;
  groups: Map<string, string>;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function parseDepth(v: unknown): 1 | 2 | 3 {
  if (v === 2 || v === 3) return v;
  return 1;
}

function parseDir(v: unknown): WalkDir {
  if (v === "outbound" || v === "out") return "out";
  if (v === "inbound" || v === "in") return "in";
  return "both";
}

export function readWalk(payload: unknown): Walk | null {
  if (!isRecord(payload)) return null;
  if (typeof payload.seed !== "string" || payload.seed.length === 0) return null;
  if (!Array.isArray(payload.nodes)) return null;

  const seed = payload.seed;
  const depth = parseDepth(payload.depth);
  const dir = parseDir(payload.direction);

  const d = new Map<string, number>();
  const via = new Map<string, string>();
  const edges: WalkEdge[] = [];
  d.set(seed, 0);

  for (const raw of payload.nodes) {
    if (!isRecord(raw)) continue;
    const doc = raw.doc;
    const nodeDepth = raw.depth;
    const parent = raw.via;
    const fw = raw.fw;
    const bw = raw.bw;
    if (typeof doc !== "string" || doc.length === 0) continue;
    if (typeof parent !== "string" || !d.has(parent)) continue;
    if (nodeDepth !== 1 && nodeDepth !== 2 && nodeDepth !== 3) continue;
    if (typeof fw !== "boolean" || typeof bw !== "boolean") continue;
    if (d.has(doc)) continue;

    d.set(doc, nodeDepth);
    via.set(doc, parent);
    edges.push({ k: `${parent}>${doc}`, a: parent, b: doc, fw, bw });
  }

  const keptCount = edges.length;
  const rawTotal = payload.total;
  const total =
    typeof rawTotal === "number" && Number.isFinite(rawTotal) && rawTotal >= keptCount
      ? Math.floor(rawTotal)
      : keptCount;

  const groups = new Map<string, string>();
  if (isRecord(payload.groups)) {
    for (const [k, v] of Object.entries(payload.groups)) {
      if (typeof v === "string") groups.set(k, v);
    }
  }

  return { seed, depth, dir, d, via, edges, total, groups };
}

export function walkCount(walk: Walk): number {
  return Math.max(0, walk.d.size - 1);
}
