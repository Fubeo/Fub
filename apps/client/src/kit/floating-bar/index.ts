// Punto d'ingresso pubblico del motore condiviso della barra fluttuante (`PLAN.md` T13)
// e API di ispezione `window.__fub.barre` per banco e ambiente di sviluppo.
export * from "./types";
export * from "./store";
export * from "./springs";
export * from "./collision";
export * from "./boxes";
export * from "./favorites";
export * from "./dock-swatch";
export * from "./layout";
export * from "./library";
export * from "./customize";
export { LIVE_FLOATING_BARS, mountFloatingBar, type MountFloatingBarDeps, type MountedFloatingBar } from "./mount";

import { LIVE_FLOATING_BARS, type MountedFloatingBar } from "./mount";
import type { BoxSizeMode, BoxView, BoxWidth } from "./types";

export interface FloatingBarDebugApi {
  get(key?: string): MountedFloatingBar | null;
  reset(key?: string): boolean;
  pinned(key: string | undefined, on: boolean): boolean;
  favOn(key: string | undefined, on: boolean): boolean;
  favLabels(key: string | undefined, on: boolean): boolean;
  ribLabels(key: string | undefined, on: boolean): boolean;
  setLibraryOpen(key: string | undefined, open: boolean): boolean;
  setCustomizing(key: string | undefined, on: boolean): boolean;
  openTab(key: string | undefined, tabId: string | null): boolean;
  openCust(key?: string, mode?: "fav" | "tabs"): boolean;
  setBoxWidth(key: string | undefined, boxId: string, w: BoxWidth): boolean;
  setBoxSize(key: string | undefined, boxId: string, size: BoxSizeMode): boolean;
  setBoxView(key: string | undefined, boxId: string, view: BoxView | null): boolean;
  addBox(key: string | undefined, moduleId: string, tabId?: string): boolean;
  bringBox(key: string | undefined, boxId: string): boolean;
  moveBox(key: string | undefined, boxId: string, toIndex: number): boolean;
  state(key?: string): ReturnType<MountedFloatingBar["snapshot"]> | null;
}

function findBar(key?: string): MountedFloatingBar | null {
  for (const fb of LIVE_FLOATING_BARS) {
    if (!fb.adapter.el.isConnected) continue;
    if (!key || fb.key === key || fb.favKey === key || fb.adapter.groupKey === key) return fb;
  }
  return null;
}

export function createFloatingBarDebugApi(): FloatingBarDebugApi {
  return {
    get: (key) => findBar(key),
    reset: (key) => { const b = findBar(key); if (!b) return false; b.resetDefaults(); return true; },
    pinned: (key, on) => { const b = findBar(key); if (!b) return false; b.setPinned(on); return true; },
    favOn: (key, on) => { const b = findBar(key); if (!b) return false; b.setFavOn(on); return true; },
    favLabels: (key, on) => { const b = findBar(key); if (!b) return false; b.setFavLabels(on); return true; },
    ribLabels: (key, on) => { const b = findBar(key); if (!b) return false; b.setRibLabels(on); return true; },
    setLibraryOpen: (key, open) => {
      const b = findBar(key);
      if (!b) return false;
      if (open) b.openLibrary(false, false);
      else b.closeLibrary(true);
      return true;
    },
    setCustomizing: (key, on) => { const b = findBar(key); if (!b) return false; b.setCustomizing(on); return true; },
    openTab: (key, tabId) => { const b = findBar(key); if (!b) return false; b.openTab(tabId); return true; },
    openCust: (key, mode = "fav") => { const b = findBar(key); if (!b) return false; b.openCustomizeModal(mode); return true; },
    setBoxWidth: (key, boxId, w) => { const b = findBar(key); if (!b) return false; b.setBoxWidth(boxId, w); return true; },
    setBoxSize: (key, boxId, size) => { const b = findBar(key); if (!b) return false; b.setBoxSize(boxId, size); return true; },
    setBoxView: (key, boxId, view) => { const b = findBar(key); if (!b) return false; b.setBoxView(boxId, view); return true; },
    addBox: (key, moduleId, tabId) => findBar(key)?.addBox(moduleId, tabId) ?? false,
    bringBox: (key, boxId) => findBar(key)?.bringBox(boxId) ?? false,
    moveBox: (key, boxId, toIndex) => findBar(key)?.moveBox(boxId, toIndex) ?? false,
    state: (key) => findBar(key)?.snapshot() ?? null,
  };
}

export function attachFloatingBarDebugApi(): FloatingBarDebugApi {
  const apiObj = createFloatingBarDebugApi();
  if (typeof window !== "undefined") {
    const win = window as unknown as { __fub?: Record<string, unknown> };
    win.__fub = win.__fub ?? {};
    win.__fub.barre = apiObj;
  }
  return apiObj;
}

if (import.meta.env.DEV) {
  attachFloatingBarDebugApi();
}
