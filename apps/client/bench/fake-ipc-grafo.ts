// Il grafo, la domanda `neighbors` e la vista `graph.local` nel finto host del banco (T12).
import type {
  IndexQuery,
  IndexResult,
  LinkDirection,
  NeighborRef,
  QueryExpr,
  UiNode,
} from "../src/host/contract";
import { GRAPH_PAYLOAD } from "./fake-ipc-casi";

export interface BenchGraphPayload {
  nodes: readonly string[];
  edges: readonly { from: string; to: string }[];
  groups?: Readonly<Record<string, string>>;
}

export const DEFAULT_GRAPH_PAYLOAD: BenchGraphPayload = {
  nodes: [
    "Benvenuto.md",
    "Guida/Sintassi di Fub.md",
    "Guida/Frammenti di codice.md",
    "Diario/2026-08-19.md",
    "Progetti/Il banco che vede.md",
    "Progetti/Archivio/Prima idea.md",
  ],
  edges: [
    { from: "Benvenuto.md", to: "Guida/Sintassi di Fub.md" },
    { from: "Benvenuto.md", to: "Guida/Frammenti di codice.md" },
    { from: "Progetti/Il banco che vede.md", to: "Guida/Sintassi di Fub.md" },
    { from: "Diario/2026-08-19.md", to: "Progetti/Il banco che vede.md" },
    { from: "Progetti/Archivio/Prima idea.md", to: "Progetti/Il banco che vede.md" },
  ],
  // Per cartella, come `groups_for` di `fub_features::graph`: il banco vede la legenda.
  groups: {
    "Benvenuto.md": "",
    "Guida/Sintassi di Fub.md": "Guida",
    "Guida/Frammenti di codice.md": "Guida",
    "Diario/2026-08-19.md": "Diario",
    "Progetti/Il banco che vede.md": "Progetti",
    "Progetti/Archivio/Prima idea.md": "Progetti/Archivio",
  },
};

function currentGraph(): BenchGraphPayload {
  return (GRAPH_PAYLOAD as BenchGraphPayload | null) ?? DEFAULT_GRAPH_PAYLOAD;
}

function cmpPath(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function folderOf(doc: string): string {
  const slash = doc.lastIndexOf("/");
  return slash < 0 ? "" : doc.slice(0, slash);
}

function extractSeeds(expr: QueryExpr): string[] {
  const out: string[] = [];
  for (const branch of expr.any) {
    for (const term of branch.all) {
      if (!term.negated && term.predicate.kind === "docs") {
        for (const doc of term.predicate.docs) out.push(doc);
      }
    }
  }
  return out;
}

/// Visita in ampiezza sugli archi del grafo, come `link_graph.rs`:
/// - salta i cappi (`from === to`)
/// - la frontiera segue l'ordine d'ingresso, i vicini di un nodo si guardano in ordine di percorso
/// - `via` è il primo genitore incontrato; solo la lista finale si ordina per `(depth, doc)`
export function bfsNeighbors(
  graph: BenchGraphPayload,
  seeds: readonly string[],
  direction: LinkDirection,
  rawDepth: number,
): NeighborRef[] {
  const depth = Math.min(255, Math.max(0, Math.floor(rawDepth)));
  if (depth === 0 || seeds.length === 0) return [];

  const nodeSet = new Set(graph.nodes);
  const outAdj = new Map<string, Set<string>>();
  const inAdj = new Map<string, Set<string>>();
  for (const e of graph.edges) {
    if (e.from === e.to) continue;
    let os = outAdj.get(e.from);
    if (!os) {
      os = new Set();
      outAdj.set(e.from, os);
    }
    os.add(e.to);
    let is = inAdj.get(e.to);
    if (!is) {
      is = new Set();
      inAdj.set(e.to, is);
    }
    is.add(e.from);
  }

  const allItems: NeighborRef[] = [];
  for (const seed of seeds) {
    if (!nodeSet.has(seed) && !outAdj.has(seed) && !inAdj.has(seed)) continue;
    const seen = new Set<string>([seed]);
    let frontier: string[] = [seed];
    const found: NeighborRef[] = [];
    for (let d = 1; d <= depth && frontier.length > 0; d++) {
      const next: string[] = [];
      for (const u of frontier) {
        const nbs = new Set<string>();
        if (direction === "outbound" || direction === "both") {
          for (const v of outAdj.get(u) ?? []) nbs.add(v);
        }
        if (direction === "inbound" || direction === "both") {
          for (const v of inAdj.get(u) ?? []) nbs.add(v);
        }
        const sorted = [...nbs].sort(cmpPath);
        for (const v of sorted) {
          if (seen.has(v)) continue;
          seen.add(v);
          found.push({ doc: v, via: u, depth: d });
          next.push(v);
        }
      }
      frontier = next;
    }
    found.sort((a, b) => a.depth - b.depth || cmpPath(a.doc, b.doc));
    for (const item of found) allItems.push(item);
  }
  return allItems;
}

export interface LocalWalkPayload {
  seed: string;
  depth: 1 | 2 | 3;
  direction: LinkDirection;
  nodes: { doc: string; via: string; depth: number; fw: boolean; bw: boolean }[];
  total: number;
  groups: Record<string, string>;
}

export function localWalk(
  graph: BenchGraphPayload,
  seed: string,
  depth: 1 | 2 | 3,
  direction: LinkDirection,
  limit = 150,
): LocalWalkPayload {
  const edgeSet = new Set<string>();
  for (const e of graph.edges) {
    if (e.from !== e.to) edgeSet.add(`${e.from}\u0000${e.to}`);
  }
  const all = bfsNeighbors(graph, [seed], direction, depth);
  const sliced = all.slice(0, Math.max(0, limit));
  const groups: Record<string, string> = { [seed]: folderOf(seed) };
  const nodes = sliced.map((item) => {
    groups[item.doc] = folderOf(item.doc);
    return {
      doc: item.doc,
      via: item.via,
      depth: item.depth,
      fw: edgeSet.has(`${item.via}\u0000${item.doc}`),
      bw: edgeSet.has(`${item.doc}\u0000${item.via}`),
    };
  });
  return { seed, depth, direction, nodes, total: all.length, groups };
}

let localSeed = "Benvenuto.md";
let localDepth: 1 | 2 | 3 = 1;
let localDirection: LinkDirection = "both";

export function resetGrafoLocalStateForTest(): void {
  localSeed = "Benvenuto.md";
  localDepth = 1;
  localDirection = "both";
}

export function grafoLocalTree(): UiNode {
  return {
    node: "custom",
    ns: "fub:graph-local",
    payload: localWalk(currentGraph(), localSeed, localDepth, localDirection),
    fallback: [{ node: "text", content: "I vicini della nota, per chi non sa disegnarli." }],
  };
}

export function grafoLocalAction(action: string, payload: unknown): UiNode | null {
  if (action === "depth") {
    const d =
      typeof payload === "object" && payload !== null
        ? (payload as Record<string, unknown>).depth
        : undefined;
    if (d === 1 || d === 2 || d === 3) localDepth = d;
    return grafoLocalTree();
  }
  if (action === "direction") {
    const dir =
      typeof payload === "object" && payload !== null
        ? (payload as Record<string, unknown>).direction
        : undefined;
    if (dir === "outbound" || dir === "inbound" || dir === "both") localDirection = dir;
    return grafoLocalTree();
  }
  return null;
}

export const GRAFO_TREES: Record<string, UiNode> = {
  graph: {
    node: "custom",
    ns: "fub:graph",
    payload: currentGraph(),
    fallback: [{ node: "text", content: "Il grafo, per chi non sa disegnarlo." }],
  },
  get "graph.local"(): UiNode {
    return grafoLocalTree();
  },
};

export const GRAFO_RESPONSES: Partial<Record<IndexQuery["kind"], (q: IndexQuery) => IndexResult>> = {
  neighbors: (q) => {
    if (q.kind !== "neighbors") throw new Error("Richiesta neighbors non valida");
    const seeds = extractSeeds(q.seeds);
    const items = bfsNeighbors(currentGraph(), seeds, q.direction, q.depth);
    const total = items.length;
    const offset = q.page ? Math.max(0, q.page.offset) : 0;
    const limit = q.page ? Math.max(0, q.page.limit) : total;
    const page = q.page ? items.slice(offset, offset + limit) : items;
    return {
      kind: "neighbors",
      value: { items: page, offset, total },
    };
  },
};
