// Il grafo, la domanda `neighbors` e la vista `graph.local` nel finto host del banco (T12).
import type { GraphChart } from "../src/grafo/chart";
import type {
  IndexQuery,
  IndexResult,
  LinkDirection,
  NeighborRef,
  QueryExpr,
  UiNode,
} from "../src/host/contract";
import { GRAPH_PAYLOAD, params } from "./fake-ipc-casi";

export interface BenchGraphPayload {
  nodes: readonly string[];
  edges: readonly { from: string; to: string }[];
  groups?: Readonly<Record<string, string>>;
}

export const CORNICE_LOCAL_SEED = "Progetti/Mostra/Mostra di primavera.md";

/// Vault di prova della cornice (`?grafo=cornice` o `?grafo=locale&grafoVault=cornice`),
/// fedele a note, cartelle e `LINKS` di `PLAN-ui/vault.js` (T22).
const CORNICE_NOTES: Readonly<Record<string, string>> = {
  benvenuto: "Benvenuto.md",
  idee: "Idee sparse.md",
  "c-mostra": "Progetti/Mostra/_index.md",
  mostra: CORNICE_LOCAL_SEED,
  allestimento: "Progetti/Mostra/Allestimento.md",
  prestiti: "Progetti/Mostra/Prestiti.md",
  intervista: "Progetti/Mostra/Intervista alla curatrice.md",
  visita: "Progetti/Mostra/Visita guidata.md",
  barche: "Progetti/Mostra/Opere/Le barche.md",
  ritratto: "Progetti/Mostra/Opere/Ritratto di S..md",
  veduta: "Progetti/Mostra/Opere/Veduta del porto.md",
  bando: "Progetti/Bando 2027.md",
  banco: "Progetti/Il banco che vede.md",
  anna: "Persone/Anna Bianchi.md",
  luca: "Persone/Luca Ferri.md",
  sara: "Persone/Sara Conti.md",
  riunione: "Riunioni/Riunione del 4 novembre.md",
  "c-risorse": "Risorse/_index.md",
  biblioteca: "Risorse/Biblioteca civica.md",
  fornitori: "Risorse/Fornitori.md",
  glossario: "Risorse/Glossario.md",
  letture: "Risorse/Letture.md",
  d09: "Diario/2026-11-09.md",
  d12: "Diario/2026-11-12.md",
  d14: "Diario/2026-11-14.md",
  d17: "Diario/2026-11-17.md",
  d18: "Diario/2026-11-18.md",
  d19: "Diario/2026-11-19.md",
  d20: "Diario/2026-11-20.md",
  d21: "Diario/2026-11-21.md",
  frammenti: "Guida/Frammenti di codice.md",
  live: "Guida/Live.md",
  lunga: "Guida/Nota lunga.md",
  scorciatoie: "Guida/Scorciatoie.md",
  sintassi: "Guida/Sintassi di Fub.md",
  "tipo-opera": "Tipi/Opera.md",
  "tipo-persona": "Tipi/Persona.md",
  "tipo-progetto": "Tipi/Progetto.md",
  "tipo-riunione": "Tipi/Riunione.md",
};

const CORNICE_LINKS: readonly (readonly [keyof typeof CORNICE_NOTES, keyof typeof CORNICE_NOTES])[] = [
  ["c-mostra", "mostra"],
  ["mostra", "allestimento"],
  ["mostra", "barche"],
  ["mostra", "prestiti"],
  ["mostra", "biblioteca"],
  ["mostra", "riunione"],
  ["mostra", "anna"],
  ["mostra", "luca"],
  ["mostra", "tipo-progetto"],
  ["allestimento", "mostra"],
  ["riunione", "mostra"],
  ["anna", "mostra"],
  ["d09", "mostra"],
  ["allestimento", "fornitori"],
  ["allestimento", "biblioteca"],
  ["allestimento", "veduta"],
  ["barche", "prestiti"],
  ["ritratto", "prestiti"],
  ["prestiti", "biblioteca"],
  ["prestiti", "luca"],
  ["sara", "biblioteca"],
  ["riunione", "anna"],
  ["riunione", "luca"],
  ["bando", "allestimento"],
  ["banco", "sintassi"],
  ["benvenuto", "sintassi"],
  ["benvenuto", "frammenti"],
  ["sintassi", "frammenti"],
  ["sintassi", "scorciatoie"],
  ["lunga", "sintassi"],
  ["live", "letture"],
  ["d14", "barche"],
  ["d17", "luca"],
  ["d18", "allestimento"],
  ["d19", "banco"],
  ["d20", "banco"],
  ["d21", "glossario"],
  ["idee", "letture"],
  ["glossario", "benvenuto"],
  ["fornitori", "prestiti"],
  ["bando", "tipo-progetto"],
  ["barche", "tipo-opera"],
  ["anna", "tipo-persona"],
  ["riunione", "tipo-riunione"],
];

function topFolderOf(doc: string): string {
  const slash = doc.indexOf("/");
  return slash < 0 ? "" : doc.slice(0, slash);
}

export const CORNICE_GRAPH_PAYLOAD: BenchGraphPayload = {
  nodes: Object.values(CORNICE_NOTES),
  edges: CORNICE_LINKS.map(([from, to]) => ({
    from: CORNICE_NOTES[from]!,
    to: CORNICE_NOTES[to]!,
  })),
  groups: Object.fromEntries(
    Object.values(CORNICE_NOTES).map((doc) => [doc, topFolderOf(doc)]),
  ),
};

export function isCorniceGraphRequested(search: URLSearchParams = params): boolean {
  const grafo = search.get("grafo") ?? "";
  const vault = search.get("grafoVault") ?? "";
  return grafo.includes("cornice") || vault.includes("cornice");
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
  if (GRAPH_PAYLOAD) return GRAPH_PAYLOAD as BenchGraphPayload;
  return isCorniceGraphRequested() ? CORNICE_GRAPH_PAYLOAD : DEFAULT_GRAPH_PAYLOAD;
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
  const groups: Record<string, string> = {
    [seed]: graph.groups?.[seed] ?? folderOf(seed),
  };
  const nodes = sliced.map((item) => {
    groups[item.doc] = graph.groups?.[item.doc] ?? folderOf(item.doc);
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

function defaultLocalSeed(): string {
  return isCorniceGraphRequested() ? CORNICE_LOCAL_SEED : "Benvenuto.md";
}

let localSeed = defaultLocalSeed();
let localDepth: 1 | 2 | 3 = 1;
let localDirection: LinkDirection = "both";

export function resetGrafoLocalStateForTest(): void {
  localSeed = defaultLocalSeed();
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

export interface BenchGrafoSnapshot {
  readonly n: number;
  readonly hot: boolean;
  readonly hub: {
    readonly i: number;
    readonly x: number;
    readonly y: number;
    readonly deg: number;
    readonly title: string;
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
  } | null;
  readonly labels: readonly {
    readonly i: number;
    readonly a: number;
    readonly on: boolean;
    readonly side: number;
  }[];
}

export interface BenchGrafoProbe {
  ready(): Promise<void>;
  snapshot(): BenchGrafoSnapshot | null;
  setLabelDensity(v: number): void;
  setTemperature(v: number): void;
  selectPath(from: string, to: string): Promise<boolean>;
}

/// Sonda di sola lettura solo-banco (`window.bench.grafo`, T23): legge il chart
/// vivo da `activeGraphChart()` di `panels/graph.ts` caricato in differita, così
/// i test puri del finto non tirano dentro il DOM della shell.
export function createBenchGrafoProbe(): BenchGrafoProbe {
  let getChart: (() => GraphChart | null) | null = null;
  const loading = import("../src/panels/graph")
    .then((mod) => {
      getChart = mod.activeGraphChart;
    })
    .catch(() => {});

  return {
    ready: () => loading,
    snapshot(): BenchGrafoSnapshot | null {
      const chart = getChart?.() ?? null;
      if (!chart) return null;
      const st = chart.state();
      const stage = document.querySelector(".gstage")?.getBoundingClientRect() ?? null;
      let hub: BenchGrafoSnapshot["hub"] = null;
      if (stage && st.world.n > 0) {
        let best = 0;
        for (let i = 1; i < st.world.n; i++) {
          if ((st.meta[i]?.deg ?? 0) > (st.meta[best]?.deg ?? 0)) best = i;
        }
        hub = {
          i: best,
          x: stage.left + (st.sx[best] ?? 0),
          y: stage.top + (st.sy[best] ?? 0),
          deg: st.meta[best]?.deg ?? 0,
          title: st.meta[best]?.title ?? "",
          left: stage.left,
          top: stage.top,
          width: stage.width,
          height: stage.height,
        };
      }
      const labels: { i: number; a: number; on: boolean; side: number }[] = [];
      for (const [i, v] of st.labels.lab) {
        labels.push({ i, a: v.a, on: v.on, side: v.side });
      }
      return {
        n: st.world.n,
        hot: st.hot,
        hub,
        labels,
      };
    },
    setLabelDensity(v: number): void {
      const chart = getChart?.() ?? null;
      if (!chart) return;
      const st = chart.state();
      st.conf.graphics.labelDensity = v;
      st.labels.labDirty = true;
      chart.kick(0);
    },
    setTemperature(v: number): void {
      const chart = getChart?.() ?? null;
      if (!chart) return;
      const st = chart.state();
      st.conf.physics.temperature = v;
      chart.kick(0);
    },
    async selectPath(from: string, to: string): Promise<boolean> {
      const { selectPath } = await import("../src/grafo/path");
      const found = await selectPath(from, to);
      return found !== null;
    },
  };
}
