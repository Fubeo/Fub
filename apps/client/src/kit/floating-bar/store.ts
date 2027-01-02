// Persistenza multi-vista, sincronizzazione preferiti condivisi (`favKey`),
// lato globale del dock e stack di annullamento della barra fluttuante.
// Porting tipato di `PLAN-ui/src/fub-barre.js` righe 15–181 e 669–691 (T1).
import { api } from "../../host/ipc";
import type {
  BoxSizeMode,
  BoxView,
  BoxWidth,
  DockSide,
  EditorBarKey,
  EditorFavKey,
  FavMutationResult,
  FloatingBarBoxConfig,
  FloatingBarStoragePort,
  FloatingBarStoreState,
  FloatingBarTabConfig,
  FloatingBarUndoSnapshot,
  TabMutationResult,
} from "./types";

export const MAX_FAV_ITEMS = 32;
export const MAX_UNDO = 30;
export const BAR_STATE_PREFIX = "floating-bar.v1.";
export const FAV_STATE_PREFIX = "floating-bar-fav.v1.";
export const DOCK_SIDE_KEY = "floating-bar.v1.dock-side";

const VALID_VIEWS: ReadonlySet<string> = new Set(["tiles", "rows", "icons", "folder"]);
const VALID_SIZES: ReadonlySet<string> = new Set(["auto", "open", "fold"]);
const VALID_SIDES: ReadonlySet<string> = new Set(["sinistra", "destra", "basso"]);

interface SavedBarPayload {
  readonly v?: number;
  readonly pinned?: unknown;
  readonly ribLabels?: unknown;
  readonly lastTab?: unknown;
  readonly seq?: unknown;
  readonly tabs?: unknown;
}

interface SavedFavPayload {
  readonly v?: number;
  readonly favOn?: unknown;
  readonly favLabels?: unknown;
  readonly items?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function sanitizeBox(raw: unknown): FloatingBarBoxConfig | null {
  if (!isRecord(raw) || typeof raw.id !== "string" || raw.id.length === 0) return null;
  let w: BoxWidth = "fit";
  if (typeof raw.w === "number" && Number.isFinite(raw.w) && raw.w > 0) {
    w = Math.round(raw.w);
  }
  const size: BoxSizeMode =
    typeof raw.size === "string" && VALID_SIZES.has(raw.size) ? (raw.size as BoxSizeMode) : "auto";
  const view: BoxView | null =
    typeof raw.view === "string" && VALID_VIEWS.has(raw.view) ? (raw.view as BoxView) : null;
  const order: string[] | null = Array.isArray(raw.order)
    ? raw.order.filter((item): item is string => typeof item === "string" && item.length > 0)
    : null;
  const extra: string[] = Array.isArray(raw.extra)
    ? raw.extra.filter((item): item is string => typeof item === "string" && item.length > 0)
    : [];
  return { id: raw.id, w, size, view, order, extra };
}

function sanitizeTab(raw: unknown): FloatingBarTabConfig | null {
  if (!isRecord(raw) || typeof raw.id !== "string" || raw.id.length === 0) return null;
  if (typeof raw.name !== "string" || raw.name.length === 0) return null;
  const icon = typeof raw.icon === "string" && raw.icon.length > 0 ? raw.icon : "grid";
  const boxes = Array.isArray(raw.boxes)
    ? raw.boxes.map(sanitizeBox).filter((b): b is FloatingBarBoxConfig => b !== null)
    : [];
  const ctx = raw.ctx === true ? true : undefined;
  return ctx ? { id: raw.id, name: raw.name, icon, boxes, ctx } : { id: raw.id, name: raw.name, icon, boxes };
}

/** Porting fedele di `fbCloneTabs` (`fub-barre.js:22-36`). */
export function cloneTabs(tabs: readonly FloatingBarTabConfig[] | null | undefined): FloatingBarTabConfig[] {
  return (tabs ?? []).map((tab) => ({
    id: tab.id,
    name: tab.name,
    icon: tab.icon || "grid",
    ...(tab.ctx ? { ctx: true } : {}),
    boxes: (tab.boxes ?? []).map((box) => ({
      id: box.id,
      w: box.w === undefined ? "fit" : box.w,
      size: box.size || "auto",
      view: box.view || null,
      order: Array.isArray(box.order) ? box.order.slice() : null,
      extra: Array.isArray(box.extra) ? box.extra.slice() : [],
    })),
  }));
}

export interface SanitizedBarState {
  readonly pinned: boolean;
  readonly ribLabels: boolean;
  readonly lastTab: string | null;
  readonly seq: number;
  readonly tabs: FloatingBarTabConfig[];
}

export function sanitizeSavedBar(
  raw: unknown,
  defaultTabs: readonly FloatingBarTabConfig[],
): SanitizedBarState {
  const fallbackTabs = cloneTabs(defaultTabs);
  const parsed: unknown = typeof raw === "string" ? tryParseJson(raw) : raw;
  if (!isRecord(parsed)) {
    return {
      pinned: true,
      ribLabels: true,
      lastTab: fallbackTabs[0]?.id ?? null,
      seq: 1,
      tabs: fallbackTabs,
    };
  }
  const payload = parsed as SavedBarPayload;
  if (payload.v !== undefined && payload.v !== 1) {
    return {
      pinned: true,
      ribLabels: true,
      lastTab: fallbackTabs[0]?.id ?? null,
      seq: 1,
      tabs: fallbackTabs,
    };
  }
  const pinned = typeof payload.pinned === "boolean" ? payload.pinned : true;
  const ribLabels = typeof payload.ribLabels === "boolean" ? payload.ribLabels : true;
  const seq = typeof payload.seq === "number" && Number.isFinite(payload.seq) && payload.seq >= 1
    ? Math.floor(payload.seq)
    : 1;
  const cleanTabs = Array.isArray(payload.tabs)
    ? payload.tabs.map(sanitizeTab).filter((t): t is FloatingBarTabConfig => t !== null)
    : [];
  const tabs = cleanTabs.length > 0 ? cleanTabs : fallbackTabs;
  const lastTab =
    typeof payload.lastTab === "string" && tabs.some((t) => t.id === payload.lastTab)
      ? payload.lastTab
      : tabs[0]?.id ?? null;
  return { pinned, ribLabels, lastTab, seq, tabs };
}

export interface SanitizedFavState {
  readonly favOn: boolean;
  readonly favLabels: boolean;
  readonly items: string[];
}

export function sanitizeSavedFav(raw: unknown, defaults: readonly string[]): SanitizedFavState {
  const fallbackItems = defaults.slice(0, MAX_FAV_ITEMS);
  const parsed: unknown = typeof raw === "string" ? tryParseJson(raw) : raw;
  if (!isRecord(parsed)) {
    return { favOn: true, favLabels: false, items: fallbackItems };
  }
  const payload = parsed as SavedFavPayload;
  if (payload.v !== undefined && payload.v !== 1) {
    return { favOn: true, favLabels: false, items: fallbackItems };
  }
  const favOn = typeof payload.favOn === "boolean" ? payload.favOn : true;
  const favLabels = typeof payload.favLabels === "boolean" ? payload.favLabels : false;
  const rawItems = Array.isArray(payload.items)
    ? payload.items.filter((x): x is string => typeof x === "string" && x.length > 0)
    : null;
  const deduped: string[] = [];
  if (rawItems) {
    for (const id of rawItems) {
      if (!deduped.includes(id)) deduped.push(id);
      if (deduped.length >= MAX_FAV_ITEMS) break;
    }
  }
  return {
    favOn,
    favLabels,
    items: rawItems ? deduped : fallbackItems,
  };
}

function tryParseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export interface UndoStack {
  push(snapshot: FloatingBarUndoSnapshot): void;
  pop(): FloatingBarUndoSnapshot | null;
  size(): number;
  clear(): void;
}

export function createUndoStack(max = MAX_UNDO): UndoStack {
  const cap = Math.max(1, Math.floor(max));
  const stack: FloatingBarUndoSnapshot[] = [];
  return {
    push(snapshot) {
      stack.push({
        pinned: snapshot.pinned,
        ribLabels: snapshot.ribLabels,
        favOn: snapshot.favOn,
        favLabels: snapshot.favLabels,
        items: snapshot.items.slice(),
        tabs: cloneTabs(snapshot.tabs),
        openTab: snapshot.openTab,
        lastTab: snapshot.lastTab,
        seq: snapshot.seq,
      });
      if (stack.length > cap) stack.splice(0, stack.length - cap);
    },
    pop() {
      return stack.pop() ?? null;
    },
    size() {
      return stack.length;
    },
    clear() {
      stack.length = 0;
    },
  };
}

export function captureUndoSnapshot(st: FloatingBarStoreState): FloatingBarUndoSnapshot {
  return {
    pinned: st.pinned,
    ribLabels: st.ribLabels,
    favOn: st.favOn,
    favLabels: st.favLabels,
    items: st.items.slice(),
    tabs: cloneTabs(st.tabs),
    openTab: st.openTab,
    lastTab: st.lastTab,
    seq: st.seq,
  };
}

export function applyUndoSnapshot(st: FloatingBarStoreState, snap: FloatingBarUndoSnapshot): void {
  st.pinned = snap.pinned;
  st.ribLabels = snap.ribLabels;
  st.favOn = snap.favOn;
  st.favLabels = snap.favLabels;
  st.items = snap.items.slice(0, MAX_FAV_ITEMS);
  st.tabs = cloneTabs(snap.tabs);
  st.openTab = snap.openTab;
  st.lastTab = snap.lastTab;
  st.seq = snap.seq;
  st.revision += 1;
}

export function addFavoriteItem(st: FloatingBarStoreState, id: string): FavMutationResult {
  if (st.items.includes(id)) return { ok: false, reason: "duplicate" };
  if (st.items.length >= MAX_FAV_ITEMS) return { ok: false, reason: "limit" };
  st.items.push(id);
  st.revision += 1;
  return { ok: true };
}

export function removeFavoriteItem(st: FloatingBarStoreState, id: string): FavMutationResult {
  const index = st.items.indexOf(id);
  if (index < 0) return { ok: false, reason: "missing" };
  st.items.splice(index, 1);
  st.revision += 1;
  return { ok: true };
}

export function removeTabFromStore(st: FloatingBarStoreState, tabId: string): TabMutationResult {
  const index = st.tabs.findIndex((t) => t.id === tabId);
  if (index < 0) return { ok: false, reason: "missing" };
  if (st.tabs.length <= 1) return { ok: false, reason: "last-tab" };
  st.tabs.splice(index, 1);
  if (st.openTab === tabId) st.openTab = st.pinned ? (st.tabs[0]?.id ?? null) : null;
  if (st.lastTab === tabId) st.lastTab = st.tabs[0]?.id ?? null;
  st.revision += 1;
  return { ok: true };
}

export type StoreListener = (event: {
  readonly kind: "bar" | "fav" | "dock-side";
  readonly key?: EditorBarKey;
  readonly favKey?: EditorFavKey;
  readonly side?: DockSide;
}) => void;

export interface FloatingBarStoreHub {
  getStore(
    key: EditorBarKey,
    favKey: EditorFavKey | undefined,
    defaults: readonly string[],
    defaultTabsFn: () => readonly FloatingBarTabConfig[],
  ): FloatingBarStoreState;
  hydrate(key: EditorBarKey): Promise<void>;
  saveStore(st: FloatingBarStoreState): Promise<void>;
  getDockSide(): DockSide;
  setDockSide(side: DockSide): Promise<void>;
  hydrateDockSide(): Promise<DockSide>;
  subscribe(listener: StoreListener): () => void;
  clear(): void;
}

export function createFloatingBarStoreHub(storage: FloatingBarStoragePort): FloatingBarStoreHub {
  const stores = new Map<EditorBarKey, FloatingBarStoreState>();
  const defaultTabFns = new Map<EditorBarKey, () => readonly FloatingBarTabConfig[]>();
  const listeners = new Set<StoreListener>();
  let dockSide: DockSide = "basso";
  let dockSideRev = 0;

  const emit = (event: Parameters<StoreListener>[0]): void => {
    for (const listener of listeners) listener(event);
  };

  const applyBarState = (st: FloatingBarStoreState, saved: SanitizedBarState): void => {
    st.pinned = saved.pinned;
    st.ribLabels = saved.ribLabels;
    st.lastTab = saved.lastTab;
    st.seq = saved.seq;
    st.tabs = saved.tabs;
    if (st.pinned) {
      const def = st.tabs.find((t) => t.id === st.lastTab) ?? st.tabs[0];
      st.openTab = def ? def.id : null;
    } else {
      st.openTab = null;
    }
  };

  const propagateFav = (source: FloatingBarStoreState): void => {
    for (const other of stores.values()) {
      if (other !== source && other.favKey === source.favKey) {
        other.favOn = source.favOn;
        other.favLabels = source.favLabels;
        other.items = source.items.slice();
        other.revision += 1;
      }
    }
  };

  const hydrateStore = async (st: FloatingBarStoreState): Promise<void> => {
    const startRev = st.revision;
    const defTabs = defaultTabFns.get(st.key)?.() ?? st.tabs;
    let rawBar: unknown = null;
    let rawFav: unknown = null;
    try {
      rawBar = await storage.read<unknown>(`${BAR_STATE_PREFIX}${st.key}`);
    } catch {
      rawBar = null;
    }
    try {
      rawFav = await storage.read<unknown>(`${FAV_STATE_PREFIX}${st.favKey}`);
    } catch {
      rawFav = null;
    }
    // Se l'utente ha già mutato lo stato mentre arrivava l'idratazione asincrona,
    // la revisione locale più recente vince (nessuna regressione).
    if (st.revision !== startRev) return;
    let changed = false;
    let favApplied = false;
    if (rawBar !== null && rawBar !== undefined) {
      applyBarState(st, sanitizeSavedBar(rawBar, defTabs));
      changed = true;
    }
    if (rawFav !== null && rawFav !== undefined) {
      const cleanFav = sanitizeSavedFav(rawFav, st.defaults);
      st.favOn = cleanFav.favOn;
      st.favLabels = cleanFav.favLabels;
      st.items = cleanFav.items;
      propagateFav(st);
      changed = true;
      favApplied = true;
    }
    if (changed) {
      emit({ kind: "bar", key: st.key, favKey: st.favKey });
    }
    if (favApplied) {
      emit({ kind: "fav", key: st.key, favKey: st.favKey });
    }
  };

  const getStore = (
    key: EditorBarKey,
    favKey: EditorFavKey | undefined,
    defaults: readonly string[],
    defaultTabsFn: () => readonly FloatingBarTabConfig[],
  ): FloatingBarStoreState => {
    const existing = stores.get(key);
    if (existing) return existing;

    const resolvedFavKey: EditorFavKey = favKey ?? (key.startsWith("svg") ? "svg" : (key as EditorFavKey));
    const defTabs = cloneTabs(defaultTabsFn());
    defaultTabFns.set(key, defaultTabsFn);

    // Se esiste già un altro store vivo con lo stesso `favKey`, ne eredita subito
    // preferiti e preferenze condivise (es. svg-full <-> svg-simple).
    const sibling = [...stores.values()].find((other) => other.favKey === resolvedFavKey);
    const st: FloatingBarStoreState = {
      key,
      favKey: resolvedFavKey,
      defaults: defaults.slice(0, MAX_FAV_ITEMS),
      favOn: sibling ? sibling.favOn : true,
      favLabels: sibling ? sibling.favLabels : false,
      ribLabels: true,
      pinned: true,
      items: sibling ? sibling.items.slice() : defaults.slice(0, MAX_FAV_ITEMS),
      tabs: defTabs,
      openTab: defTabs[0]?.id ?? null,
      lastTab: defTabs[0]?.id ?? null,
      seq: 1,
      revision: 0,
      custMode: "fav",
      custTabId: null,
      custGroup: "all",
      custQuery: "",
    };
    stores.set(key, st);
    void hydrateStore(st);
    return st;
  };

  const saveStore = async (st: FloatingBarStoreState): Promise<void> => {
    st.revision += 1;
    propagateFav(st);
    emit({ kind: "bar", key: st.key, favKey: st.favKey });
    emit({ kind: "fav", key: st.key, favKey: st.favKey });

    const barPayload: SavedBarPayload = {
      v: 1,
      pinned: st.pinned,
      ribLabels: st.ribLabels,
      lastTab: st.lastTab,
      seq: st.seq,
      tabs: cloneTabs(st.tabs),
    };
    const favPayload: SavedFavPayload = {
      v: 1,
      favOn: st.favOn,
      favLabels: st.favLabels,
      items: st.items.slice(0, MAX_FAV_ITEMS),
    };
    try {
      await storage.write(`${BAR_STATE_PREFIX}${st.key}`, barPayload);
    } catch {
      // Fallback silenzioso se il backend è temporaneamente non disponibile.
    }
    try {
      await storage.write(`${FAV_STATE_PREFIX}${st.favKey}`, favPayload);
    } catch {
      // Fallback silenzioso.
    }
  };

  const hydrateDockSide = async (): Promise<DockSide> => {
    const startRev = dockSideRev;
    try {
      const saved = await storage.read<unknown>(DOCK_SIDE_KEY);
      if (dockSideRev !== startRev) return dockSide;
      if (typeof saved === "string" && VALID_SIDES.has(saved)) {
        dockSide = saved as DockSide;
        emit({ kind: "dock-side", side: dockSide });
      }
    } catch {
      // Mantiene il valore corrente.
    }
    return dockSide;
  };

  const setDockSide = async (side: DockSide): Promise<void> => {
    if (!VALID_SIDES.has(side)) return;
    dockSideRev += 1;
    dockSide = side;
    emit({ kind: "dock-side", side });
    try {
      await storage.write(DOCK_SIDE_KEY, side);
    } catch {
      // Mantiene lo stato in memoria.
    }
  };

  return {
    getStore,
    async hydrate(key) {
      const st = stores.get(key);
      if (st) await hydrateStore(st);
    },
    saveStore,
    getDockSide: () => dockSide,
    setDockSide,
    hydrateDockSide,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    clear() {
      stores.clear();
      defaultTabFns.clear();
      dockSide = "basso";
      dockSideRev = 0;
    },
  };
}

const memoryFallback = new Map<string, unknown>();

const ipcStoragePort: FloatingBarStoragePort = {
  async read<T>(key: string): Promise<T | null> {
    try {
      const value = await api.viewState<T>(key);
      if (value !== null && value !== undefined) return value;
    } catch {
      // Nei test o senza vault aperto usa il fallback in memoria.
    }
    return (memoryFallback.get(key) as T | undefined) ?? null;
  },
  async write(key: string, value: unknown): Promise<void> {
    memoryFallback.set(key, value);
    try {
      await api.setViewState(key, value);
    } catch {
      // Mantiene la copia in memoria.
    }
  },
};

export const floatingBarHub: FloatingBarStoreHub = createFloatingBarStoreHub(ipcStoragePort);
