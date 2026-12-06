// Contratto tipizzato della superficie Excalidraw (`exv-host.ts`) e geometria
// anti-sovrapposizione `computeExvRoomBounds` (`PLAN.md` T12).
// Porting fedele di `PLAN-ui/src/obs-exv.js` righe 8-30 e 146-170.
import type { FreeStageBounds, RectBox } from "../../kit/floating-bar/collision";
import type { DockSide, FloatingBarInsets } from "../../kit/floating-bar/types";

export type ExvToolId =
  | "select"
  | "hand"
  | "rectangle"
  | "diamond"
  | "ellipse"
  | "arrow"
  | "line"
  | "freedraw"
  | "text"
  | "eraser";

export type ExvFillStyle = "hachure" | "cross-hatch" | "solid";
export type ExvStrokeStyle = "solid" | "dashed" | "dotted";

export interface ExvStyleState {
  stroke: string;
  bg: string;
  fill: ExvFillStyle;
  strokeWidth: 1 | 2 | 4;
  strokeStyle: ExvStrokeStyle;
  roughness: 0 | 1 | 2;
  opacity: number;
  fontSize: 16 | 20 | 28 | 36;
  fontFamily: 1 | 2 | 3;
  align: "left" | "center" | "right";
  round: boolean;
  startArrowhead: string | null;
  endArrowhead: string | null;
}

export interface ExvSurfaceHost {
  readonly isCard: boolean;
  mode(): "draw" | "read" | "source";
  tool(): ExvToolId;
  setTool(tool: ExvToolId): void;
  toolLocked(): boolean;
  setToolLocked(locked: boolean): void;
  style(): ExvStyleState;
  selectionCount(): number;
  selectionStyle(): ExvStyleState | null;
  updateStyle(patch: Partial<ExvStyleState>): void;
  canUndo(): boolean;
  canRedo(): boolean;
  undo(): void;
  redo(): void;
  zoom(): number;
  setZoom(value: number | "fit"): void;
  splitOpen(): boolean;
  toggleSplit(): void;
  isEditingText(): boolean;
  applyRoomInsets(insets: FloatingBarInsets): void;
  subscribe(listener: () => void): () => void;
}

export const EXV_METRICS = {
  MIN: 0.1,
  MAX: 30,
  PAD: 28,
  DOCK: 64,
} as const;

export const EXV_KEY_SHORTCUTS: Readonly<Record<string, ExvToolId | "lock" | "fit">> = {
  v: "select",
  "1": "select",
  h: "hand",
  "2": "rectangle",
  r: "rectangle",
  "3": "diamond",
  d: "diamond",
  "4": "ellipse",
  o: "ellipse",
  "5": "arrow",
  a: "arrow",
  "6": "line",
  l: "line",
  "7": "freedraw",
  p: "freedraw",
  "8": "text",
  t: "text",
  "0": "eraser",
  e: "eraser",
  q: "lock",
};

export const EXV_DEFAULT_STYLE: Readonly<ExvStyleState> = Object.freeze({
  stroke: "#1e1e1e",
  bg: "transparent",
  fill: "hachure",
  strokeWidth: 2,
  strokeStyle: "solid",
  roughness: 1,
  opacity: 100,
  fontSize: 20,
  fontFamily: 1,
  align: "left",
  round: true,
  startArrowhead: null,
  endArrowhead: "arrow",
});

export interface ExvRoomBounds {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Calcola il rettangolo libero della tela Excalidraw escludendo `.exv-src`
 * (se `!isCard && splitWidth > 0`), i 3 lati del dock (`EXV_METRICS.DOCK = 64`),
 * la barra superiore (`freeBounds.insets.top`), la Libreria docked (`328 px`)
 * e l'eventuale fascia inferiore (`freeBounds.insets.bottom`).
 */
export function computeExvRoomBounds(
  containerRect: RectBox,
  freeBounds: FreeStageBounds,
  dockSide: DockSide,
  splitWidth: number,
  isCard: boolean,
  noteHeight = 0,
): ExvRoomBounds {
  const w = Math.max(0, Math.round(containerRect.width));
  const h = Math.max(0, Math.round(containerRect.height));
  const splitReserve = !isCard && splitWidth > 0 ? Math.round(splitWidth) : 0;

  let left = EXV_METRICS.PAD + splitReserve;
  let right = w - EXV_METRICS.PAD;
  let top = EXV_METRICS.PAD + Math.max(0, Math.round(freeBounds.insets.top));
  let bottom = h - EXV_METRICS.PAD - Math.max(0, Math.round(noteHeight));

  if (freeBounds.libOpen && !freeBounds.narrowLib) {
    right = Math.min(right, w - 328 - EXV_METRICS.PAD);
  }

  if (dockSide === "sinistra") {
    left = Math.max(left, EXV_METRICS.DOCK + EXV_METRICS.PAD + splitReserve);
  } else if (dockSide === "destra") {
    const libReserve = freeBounds.libOpen && !freeBounds.narrowLib ? 328 : 0;
    right = Math.min(right, w - libReserve - EXV_METRICS.DOCK - EXV_METRICS.PAD);
  } else if (dockSide === "basso") {
    bottom = Math.min(
      bottom,
      h - Math.max(EXV_METRICS.DOCK, Math.round(freeBounds.insets.bottom)) - EXV_METRICS.PAD,
    );
  }

  const safeRight = Math.max(left, right);
  const safeBottom = Math.max(top, bottom);
  return {
    left,
    top,
    right: safeRight,
    bottom: safeBottom,
    width: Math.max(0, safeRight - left),
    height: Math.max(0, safeBottom - top),
  };
}

export function clampExvZoom(value: number): number {
  if (!Number.isFinite(value)) return 1;
  if (value < EXV_METRICS.MIN) return EXV_METRICS.MIN;
  if (value > EXV_METRICS.MAX) return EXV_METRICS.MAX;
  return value;
}

export function resolveExvShortcut(
  key: string,
  host: Pick<ExvSurfaceHost, "isEditingText" | "setTool" | "toolLocked" | "setToolLocked" | "setZoom">,
): boolean {
  if (host.isEditingText()) return false;
  const hit = EXV_KEY_SHORTCUTS[key.toLowerCase()];
  if (!hit) return false;
  if (hit === "lock") {
    host.setToolLocked(!host.toolLocked());
    return true;
  }
  if (hit === "fit") {
    host.setZoom("fit");
    return true;
  }
  host.setTool(hit);
  return true;
}

export interface MemoryExvHostOptions {
  readonly tool?: ExvToolId;
  readonly style?: Partial<ExvStyleState>;
  readonly isCard?: boolean;
  readonly mode?: "draw" | "read" | "source";
  readonly editingText?: boolean;
  readonly selectionCount?: number;
}

interface Snapshot {
  readonly style: ExvStyleState;
  readonly tool: ExvToolId;
}

export function createMemoryExvHost(initial: MemoryExvHostOptions = {}): ExvSurfaceHost & {
  setEditingText(editing: boolean): void;
  lastInsets(): FloatingBarInsets | null;
} {
  const isCard = initial.isCard === true;
  const modeState: "draw" | "read" | "source" = initial.mode ?? "draw";
  let currentTool: ExvToolId = initial.tool ?? "select";
  let locked = false;
  let editingText = initial.editingText === true;
  const selectedCount = Math.max(0, Math.floor(initial.selectionCount ?? 0));
  let currentStyle: ExvStyleState = { ...EXV_DEFAULT_STYLE, ...(initial.style ?? {}) };
  let currentZoom = 1;
  let split = false;
  let insetsState: FloatingBarInsets | null = null;
  const undoStack: Snapshot[] = [];
  const redoStack: Snapshot[] = [];
  const listeners = new Set<() => void>();

  const notifyAll = (): void => {
    for (const fn of listeners) fn();
  };

  return {
    isCard,
    mode: () => modeState,
    tool: () => currentTool,
    setTool(next) {
      if (currentTool === next) return;
      currentTool = next;
      notifyAll();
    },
    toolLocked: () => locked,
    setToolLocked(next) {
      if (locked === next) return;
      locked = next;
      notifyAll();
    },
    style: () => ({ ...currentStyle }),
    selectionCount: () => selectedCount,
    selectionStyle: () => (selectedCount > 0 ? { ...currentStyle } : null),
    updateStyle(patch) {
      undoStack.push({ style: { ...currentStyle }, tool: currentTool });
      redoStack.length = 0;
      const nextOpacity =
        patch.opacity !== undefined
          ? Math.max(0, Math.min(100, Math.round(patch.opacity)))
          : currentStyle.opacity;
      currentStyle = { ...currentStyle, ...patch, opacity: nextOpacity };
      notifyAll();
    },
    canUndo: () => undoStack.length > 0,
    canRedo: () => redoStack.length > 0,
    undo() {
      const prev = undoStack.pop();
      if (!prev) return;
      redoStack.push({ style: { ...currentStyle }, tool: currentTool });
      currentStyle = { ...prev.style };
      currentTool = prev.tool;
      notifyAll();
    },
    redo() {
      const next = redoStack.pop();
      if (!next) return;
      undoStack.push({ style: { ...currentStyle }, tool: currentTool });
      currentStyle = { ...next.style };
      currentTool = next.tool;
      notifyAll();
    },
    zoom: () => currentZoom,
    setZoom(value) {
      currentZoom = value === "fit" ? 1 : clampExvZoom(value);
      notifyAll();
    },
    splitOpen: () => !isCard && split,
    toggleSplit() {
      if (isCard) return;
      split = !split;
      notifyAll();
    },
    isEditingText: () => editingText,
    setEditingText(editing) {
      editingText = editing;
    },
    applyRoomInsets(insets) {
      insetsState = { ...insets };
    },
    lastInsets: () => insetsState,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
