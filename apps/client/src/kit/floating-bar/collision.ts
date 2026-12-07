// Calcolatore puro della geometria libera e motore anti-compenetrazioni (`PLAN.md` T3).
// Porting fedele di `PLAN-ui/src/fub-barre.js:701-732, 1370-1405, 2161-2211`,
// `PLAN-ui/src/obs-exv.js:8, 146-170` e `PLAN-ui/src/obs-canvas.js:319-326`.
import type { DockSide, EditorBarKey, FloatingBarInsets } from "./types";

export interface RectBox {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
}

export interface StageCollisionInput {
  readonly editorRect: RectBox;
  readonly stageRect?: RectBox | null;
  readonly libOpen: boolean;
  readonly dockVisible: boolean;
  readonly dockSide: DockSide;
  readonly dockSize?: { readonly width: number; readonly height: number };
  readonly exclusions?: readonly RectBox[];
  readonly bottomStatusHeight?: number;
  readonly editorBottomClear?: number;
  readonly ribbonTopHeight?: number;
}

export interface FreeStageBounds {
  readonly libOpen: boolean;
  readonly narrowLib: boolean;
  readonly leftMin: number;
  readonly rightMax: number;
  readonly availW: number;
  readonly bottomMax: number;
  readonly insets: FloatingBarInsets;
}

export type RibbonPlacement =
  | {
      readonly mode: "flow-xlsx";
      readonly marginLeft: number;
      readonly marginRight: number;
    }
  | {
      readonly mode: "floating";
      readonly left: number;
      readonly top: number;
      readonly originX: number;
    };

export interface PopoverPlacement {
  readonly left: number;
  readonly top: number;
  readonly maxHeight: number;
  readonly flippedY: boolean;
}

export const LIBRARY_NARROW_THRESHOLD = 780;
export const LIBRARY_DOCK_RESERVE = 336;
export const LIBRARY_DOCK_INSET = 328;
export const STAGE_MARGIN = 10;
export const MIN_AVAIL_W = 220;
export const BOTTOM_DOCK_POPOVER_CLEAR = 90;

function clamp(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  if (hi < lo) return lo;
  return v < lo ? lo : v > hi ? hi : v;
}

export function rectsOverlapArea(a: RectBox, b: RectBox): number {
  const ox = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
  const oy = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  return ox * oy;
}

export function computeFreeBounds(input: StageCollisionInput): FreeStageBounds {
  const er = input.editorRect;
  const erW = Number.isFinite(er.width) && er.width > 0 ? er.width : 0;
  const erH = Number.isFinite(er.height) && er.height > 0 ? er.height : 0;
  const narrowLib = erW > 0 && erW < LIBRARY_NARROW_THRESHOLD;

  let leftMin = STAGE_MARGIN;
  let rightMax = Math.max(
    250,
    Math.round(erW - (input.libOpen && !narrowLib ? LIBRARY_DOCK_RESERVE : STAGE_MARGIN)),
  );

  if (input.stageRect && input.stageRect.width > 120) {
    const stageLeft = Math.round(input.stageRect.left - er.left + STAGE_MARGIN);
    const stageRight = Math.round(input.stageRect.right - er.left - STAGE_MARGIN);
    leftMin = Math.max(STAGE_MARGIN, stageLeft);
    if (stageRight > leftMin + 120) {
      rightMax = Math.min(rightMax, stageRight);
    }
  }

  // Applica eventuali esclusioni laterali (es. miniature PDF, pannello sorgente SVG/Excalidraw).
  const midX = erW > 0 ? erW / 2 : 0;
  for (const ex of input.exclusions ?? []) {
    if (ex.width <= 0 || ex.height <= 0) continue;
    const relLeft = ex.left - er.left;
    const relRight = ex.right - er.left;
    const exCenter = (relLeft + relRight) / 2;
    if (exCenter < midX && relRight > leftMin && relRight < rightMax - 120) {
      leftMin = Math.max(leftMin, Math.round(relRight + STAGE_MARGIN));
    } else if (exCenter >= midX && relLeft < rightMax && relLeft > leftMin + 120) {
      rightMax = Math.min(rightMax, Math.round(relLeft - STAGE_MARGIN));
    }
  }

  const dockW = input.dockVisible ? Math.max(0, Math.round(input.dockSize?.width ?? 52)) : 0;
  const dockH = input.dockVisible ? Math.max(0, Math.round(input.dockSize?.height ?? 52)) : 0;
  const bottomStatus = Math.max(0, Math.round(input.bottomStatusHeight ?? 0));
  const editorBottomClear = Math.max(0, Math.round(input.editorBottomClear ?? 0));
  const topInset = Math.max(0, Math.round(input.ribbonTopHeight ?? 0));

  let insetLeft = Math.max(0, leftMin - STAGE_MARGIN);
  let insetRight = input.libOpen && !narrowLib ? LIBRARY_DOCK_INSET : 0;
  let insetBottom = bottomStatus + editorBottomClear;

  if (input.dockVisible) {
    if (input.dockSide === "sinistra") {
      insetLeft += dockW + 8;
      if (leftMin + dockW + 8 < rightMax - 120) {
        leftMin = Math.max(leftMin, STAGE_MARGIN + dockW + 8);
      }
    } else if (input.dockSide === "destra") {
      insetRight += dockW + 8;
      const rightLimit = Math.round(erW - insetRight - STAGE_MARGIN);
      if (rightLimit > leftMin + 120) {
        rightMax = Math.min(rightMax, rightLimit);
      }
    } else if (input.dockSide === "basso") {
      insetBottom += dockH + 8;
    }
  }

  const availW = Math.max(MIN_AVAIL_W, rightMax - leftMin);
  const bottomMax = Math.max(0, Math.round(erH - insetBottom));

  return {
    libOpen: input.libOpen,
    narrowLib,
    leftMin,
    rightMax,
    availW,
    bottomMax,
    insets: {
      top: topInset,
      right: insetRight,
      bottom: insetBottom,
      left: insetLeft,
    },
  };
}

/** Porting letterale di `updateLibTop` (`fub-barre.js:701-713`). */
export function computeLibraryTop(input: {
  readonly editorTop: number;
  readonly refBottom: number;
  readonly bandsBottom?: number | null;
}): number {
  const bottom = Math.max(input.refBottom, input.bandsBottom ?? -Infinity);
  if (!Number.isFinite(bottom) || !Number.isFinite(input.editorTop)) return 40;
  return Math.max(40, Math.round(bottom - input.editorTop + 6));
}

export function computeRibbonPlacement(input: {
  readonly key: EditorBarKey | string;
  readonly pinned: boolean;
  readonly ribWidth: number;
  readonly top: number;
  readonly bounds: FreeStageBounds;
  readonly anchorRect?: RectBox | null;
  readonly editorLeft: number;
  readonly editorTop: number;
  readonly xlsxFxBottom?: number | null;
}): RibbonPlacement {
  if (input.pinned && input.key === "xlsx") {
    return {
      mode: "flow-xlsx",
      marginLeft: STAGE_MARGIN,
      marginRight: input.bounds.libOpen && !input.bounds.narrowLib ? LIBRARY_DOCK_RESERVE : STAGE_MARGIN,
    };
  }

  const ribW = Math.max(0, Math.round(input.ribWidth));
  const maxLeft = Math.max(input.bounds.leftMin, input.bounds.rightMax - ribW);

  if (input.pinned) {
    const centered = Math.round(input.bounds.leftMin + (input.bounds.availW - ribW) / 2);
    const left = clamp(centered, input.bounds.leftMin, maxLeft);
    return {
      mode: "floating",
      left,
      top: Math.round(input.top),
      originX: Math.round(ribW / 2),
    };
  }

  const floatTop =
    input.key === "xlsx" && input.xlsxFxBottom != null && Number.isFinite(input.xlsxFxBottom)
      ? Math.round(input.xlsxFxBottom - input.editorTop + 6)
      : Math.round(input.top);
  const anchorLeft = input.anchorRect ? input.anchorRect.left - input.editorLeft : input.bounds.leftMin;
  const left = clamp(Math.round(anchorLeft), input.bounds.leftMin, maxLeft);
  const anchorCenter = input.anchorRect
    ? (input.anchorRect.left + input.anchorRect.right) / 2
    : input.editorLeft + left + ribW / 2;
  const originX = clamp(
    Math.round(anchorCenter - input.editorLeft - left),
    24,
    Math.max(24, ribW - 24),
  );
  return {
    mode: "floating",
    left,
    top: floatTop,
    originX,
  };
}

export function computePopoverPlacement(input: {
  readonly anchor: RectBox;
  readonly popSize: { readonly width: number; readonly height: number };
  readonly bounds: FreeStageBounds;
  readonly editorRect: RectBox;
  readonly dockVisible: boolean;
  readonly dockSide: DockSide;
  readonly topMin?: number;
  readonly bottomStatusHeight?: number;
  readonly editorBottomClear?: number;
  readonly preferAbove?: boolean;
}): PopoverPlacement {
  const er = input.editorRect;
  const popW = Math.max(0, Math.round(input.popSize.width));
  const popH = Math.max(0, Math.round(input.popSize.height));
  const topMin = Math.max(8, Math.round(input.topMin ?? 8));
  const dockClear = input.dockVisible && input.dockSide === "basso" ? BOTTOM_DOCK_POPOVER_CLEAR : 0;
  const extraBottom =
    Math.max(0, Math.round(input.bottomStatusHeight ?? 0)) +
    Math.max(0, Math.round(input.editorBottomClear ?? 0));
  const bottomSafe = Math.max(
    topMin + 60,
    Math.round(Math.min(er.height - dockClear - extraBottom - 8, input.bounds.bottomMax - 8)),
  );

  const relAnchorLeft = input.anchor.left - er.left;
  const relAnchorTop = input.anchor.top - er.top;
  const relAnchorBottom = input.anchor.bottom - er.top;
  const maxLeft = Math.max(input.bounds.leftMin, input.bounds.rightMax - popW);
  const left = clamp(Math.round(relAnchorLeft), input.bounds.leftMin, maxLeft);

  const spaceBelow = bottomSafe - (relAnchorBottom + 6);
  const spaceAbove = relAnchorTop - 6 - topMin;
  const shouldFlip =
    input.preferAbove === true
      ? spaceAbove >= Math.min(popH, 120) || spaceAbove > spaceBelow
      : spaceBelow < popH && spaceAbove > spaceBelow;

  if (shouldFlip) {
    const maxHeight = Math.max(80, Math.round(Math.min(popH, Math.max(80, spaceAbove))));
    const top = clamp(Math.round(relAnchorTop - 6 - maxHeight), topMin, Math.max(topMin, bottomSafe - maxHeight));
    return { left, top, maxHeight, flippedY: true };
  }

  const maxHeight = Math.max(80, Math.round(Math.min(popH, Math.max(80, spaceBelow))));
  const top = clamp(Math.round(relAnchorBottom + 6), topMin, Math.max(topMin, bottomSafe - maxHeight));
  return { left, top, maxHeight, flippedY: false };
}
