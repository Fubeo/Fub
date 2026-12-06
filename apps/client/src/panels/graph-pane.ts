// Registro leggero dei riquadri del grafo montati nella finestra (T7).
// Nessuna dipendenza da `grafo/` né da `panels/graph.ts`.
import { layout } from "../state/layout";
import { on } from "../state/store";
import type { Teardown } from "../ui/lifetime";

export type GraphMode = "esplora" | "modifica";
export const GRAPH_MODES = ["esplora", "modifica"] as const;

export interface GraphCount {
  notes: number;
  links: number;
}

export interface GraphPaneState {
  mode: GraphMode;
  count: GraphCount | null;
  say: string;
}

export interface GraphPaneHooks {
  setMode(mode: GraphMode): void;
  note(): string | null;
}

export interface GraphPaneEntry {
  readonly host: HTMLElement;
  state(): GraphPaneState;
  update(patch: Partial<GraphPaneState>): void;
  touch(): void;
  note(): string | null;
  dispose(): void;
}

interface InternalEntry {
  entry: GraphPaneEntry;
  hooks: GraphPaneHooks;
  state: GraphPaneState;
  touched: number;
  disposed: boolean;
}

const entries: InternalEntry[] = [];
const listeners = new Set<() => void>();
let touchSeq = 0;
let notifying = false;
let pendingNotify = false;
let offLayout: Teardown | null = null;
let lastFocused: GraphPaneEntry | null = null;

function sameCount(a: GraphCount | null, b: GraphCount | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.notes === b.notes && a.links === b.links;
}

function paneIdOf(host: HTMLElement): string | null {
  const pane = host.closest<HTMLElement>("[data-pane]");
  return pane?.dataset.pane ?? null;
}

function notify(): void {
  if (notifying) {
    pendingNotify = true;
    return;
  }
  notifying = true;
  try {
    do {
      pendingNotify = false;
      lastFocused = focusedGraphPane();
      for (const fn of [...listeners]) {
        if (!listeners.has(fn)) continue;
        try {
          fn();
        } catch (err) {
          console.error(err);
        }
      }
    } while (pendingNotify);
  } finally {
    notifying = false;
  }
}

export function registerGraphPane(host: HTMLElement, hooks: GraphPaneHooks): GraphPaneEntry {
  const existing = entries.find((item) => item.entry.host === host);
  if (existing) existing.entry.dispose();

  const state: GraphPaneState = { mode: "esplora", count: null, say: "" };
  const record: InternalEntry = {
    entry: null as unknown as GraphPaneEntry,
    hooks,
    state,
    touched: ++touchSeq,
    disposed: false,
  };

  const entry: GraphPaneEntry = {
    host,
    state: () => ({
      mode: record.state.mode,
      count: record.state.count ? { ...record.state.count } : null,
      say: record.state.say,
    }),
    update(patch) {
      if (record.disposed) return;
      let changed = false;
      if (patch.mode !== undefined && patch.mode !== record.state.mode) {
        record.state.mode = patch.mode;
        changed = true;
      }
      if (patch.count !== undefined && !sameCount(patch.count, record.state.count)) {
        record.state.count = patch.count ? { ...patch.count } : null;
        changed = true;
      }
      if (patch.say !== undefined && patch.say !== record.state.say) {
        record.state.say = patch.say;
        changed = true;
      }
      if (changed) notify();
    },
    touch() {
      if (record.disposed) return;
      const before = focusedGraphPane();
      record.touched = ++touchSeq;
      if (focusedGraphPane() !== before) notify();
    },
    note() {
      if (record.disposed) return null;
      return record.hooks.note();
    },
    dispose() {
      if (record.disposed) return;
      record.disposed = true;
      const idx = entries.indexOf(record);
      if (idx >= 0) entries.splice(idx, 1);
      notify();
    },
  };

  record.entry = entry;
  entries.push(record);
  notify();
  return entry;
}

export function graphPanes(): readonly GraphPaneEntry[] {
  return entries.map((item) => item.entry);
}

export function graphPaneOf(paneId: string): GraphPaneEntry | null {
  return entries.find((item) => paneIdOf(item.entry.host) === paneId)?.entry ?? null;
}

export function focusedGraphPane(focus = layout.focus): GraphPaneEntry | null {
  if (entries.length === 0) return null;
  if (focus) {
    const byFocus = entries.find((item) => paneIdOf(item.entry.host) === focus);
    if (byFocus) return byFocus.entry;
  }
  if (entries.length === 1) return entries[0]!.entry;
  let best = entries[0]!;
  for (let i = 1; i < entries.length; i++) {
    if (entries[i]!.touched > best.touched) best = entries[i]!;
  }
  return best.entry;
}

export function setGraphMode(mode: GraphMode, entry = focusedGraphPane()): boolean {
  if (!entry) return false;
  const record = entries.find((item) => item.entry === entry);
  if (!record || record.disposed) return false;
  if (record.state.mode === mode) return false;
  record.hooks.setMode(mode);
  return true;
}

export function onGraphPaneChange(fn: () => void): Teardown {
  if (listeners.size === 0 && !offLayout) {
    lastFocused = focusedGraphPane();
    offLayout = on("layout", () => {
      const now = focusedGraphPane();
      if (now !== lastFocused) notify();
    });
  }
  listeners.add(fn);
  let active = true;
  return () => {
    if (!active) return;
    active = false;
    listeners.delete(fn);
    if (listeners.size === 0 && offLayout) {
      offLayout();
      offLayout = null;
    }
  };
}
