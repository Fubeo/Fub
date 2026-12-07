// Il grafo nuovo scaldato prima della prima apertura (T10).
// Contratto identico a `graph/warmup.ts`: 16 nodi, 3 fotogrammi, host `.graph-warmup`
// (`inert`, `aria-hidden`), figlio `.graph-warmup-stage`, nessuna scrittura di stato utente.
import { createGrafoChart, type GrafoChartEvents } from "./chart";
import { loadConf } from "./config";
import type { GraphPayload } from "./payload";

export const WARMUP_FRAMES = 3;

export function warmupData(): GraphPayload {
  const nodes = Array.from({ length: 16 }, (_, i) => `n${i}.md`);
  const edges = nodes.slice(1).map((to, i) => ({ from: nodes[Math.floor(i / 3)]!, to }));
  return {
    nodes,
    edges,
    groups: {},
    tags: new Set(),
    missing: new Set(),
    assets: new Set(),
    modified: {},
    local: null,
    filter: {
      showOrphans: true,
      showAttachments: false,
      showTags: false,
      showMissing: false,
    },
    groupBy: "folder",
    query: "",
    queryInvalid: false,
    groupQueries: [],
  };
}

export function warmupHost(): HTMLElement {
  const host = document.createElement("div");
  host.className = "graph-warmup";
  host.setAttribute("aria-hidden", "true");
  host.inert = true;
  return host;
}

let graphOpened = false;

export function noteGraphOpened(): void {
  graphOpened = true;
}

export function resetGraphOpenedForTest(): void {
  graphOpened = false;
}

export interface WarmGraphOptions {
  readonly frame?: (run: () => void) => void;
}

const NOOP_EVENTS: GrafoChartEvents = {
  say() {},
  count() {},
  groups() {},
  phase() {},
  meter() {},
  select() {},
  pins() {},
  pick() {},
  focus() {},
};

export async function warmGraph(next: () => Promise<void>, options: WarmGraphOptions = {}): Promise<void> {
  let pendingFrame: number | null = null;
  const frame =
    options.frame ??
    ((run: () => void) => {
      pendingFrame = requestAnimationFrame(() => {
        pendingFrame = null;
        run();
      });
    });
  await next();
  if (graphOpened) return;
  const host = warmupHost();
  document.body.append(host);
  try {
    await next();
    if (graphOpened) return;
    const chart = createGrafoChart({
      conf: loadConf(),
      events: NOOP_EVENTS,
    });
    try {
      const stage = document.createElement("div");
      stage.className = "graph-warmup-stage";
      host.append(stage);
      chart.mount(stage);
      chart.setData(warmupData());
      for (let i = 0; i < WARMUP_FRAMES; i++) {
        await new Promise<void>((resolve) => frame(resolve));
      }
    } finally {
      if (pendingFrame !== null) cancelAnimationFrame(pendingFrame);
      chart.unmount();
    }
  } finally {
    host.remove();
  }
}
