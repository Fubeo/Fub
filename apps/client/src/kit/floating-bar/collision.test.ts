import { describe, expect, it } from "vitest";
import {
  LIBRARY_DOCK_RESERVE,
  computeFreeBounds,
  computeLibraryTop,
  computePopoverPlacement,
  computeRibbonPlacement,
  rectsOverlapArea,
  type RectBox,
} from "./collision";
import type { DockSide, EditorBarKey } from "./types";

function box(left: number, top: number, width: number, height: number): RectBox {
  return { left, top, right: left + width, bottom: top + height, width, height };
}

describe("kit/floating-bar/collision (T3)", () => {
  it("rispetta la soglia esatta narrowLib a 779 px vs 780 px", () => {
    const b779 = computeFreeBounds({
      editorRect: box(0, 0, 779, 700),
      libOpen: true,
      dockVisible: true,
      dockSide: "basso",
    });
    const b780 = computeFreeBounds({
      editorRect: box(0, 0, 780, 700),
      libOpen: true,
      dockVisible: true,
      dockSide: "basso",
    });
    expect(b779.narrowLib).toBe(true);
    expect(b780.narrowLib).toBe(false);
    expect(b780.rightMax).toBe(780 - LIBRARY_DOCK_RESERVE);
    expect(b779.rightMax).toBe(779 - 10);
  });

  it("gestisce editor nascosto (width === 0) senza NaN né Infinity", () => {
    const b = computeFreeBounds({
      editorRect: box(0, 0, 0, 0),
      libOpen: true,
      dockVisible: true,
      dockSide: "destra",
    });
    expect(Number.isFinite(b.availW)).toBe(true);
    expect(Number.isFinite(b.leftMin)).toBe(true);
    expect(Number.isFinite(b.rightMax)).toBe(true);
    expect(b.narrowLib).toBe(false);
  });

  it("computeLibraryTop replica updateLibTop con minimo 40 px", () => {
    expect(computeLibraryTop({ editorTop: 100, refBottom: 120 })).toBe(40);
    expect(computeLibraryTop({ editorTop: 100, refBottom: 150, bandsBottom: 184 })).toBe(90);
  });

  it("xlsx pinned usa flow-xlsx e unpinned scende sotto la barra formula variabile", () => {
    const bounds = computeFreeBounds({
      editorRect: box(0, 0, 1280, 800),
      libOpen: true,
      dockVisible: true,
      dockSide: "basso",
    });
    const pinned = computeRibbonPlacement({
      key: "xlsx",
      pinned: true,
      ribWidth: 640,
      top: 44,
      bounds,
      editorLeft: 0,
      editorTop: 0,
    });
    expect(pinned).toEqual({ mode: "flow-xlsx", marginLeft: 10, marginRight: LIBRARY_DOCK_RESERVE });

    const unpinnedTallFx = computeRibbonPlacement({
      key: "xlsx",
      pinned: false,
      ribWidth: 640,
      top: 44,
      bounds,
      anchorRect: box(120, 10, 80, 28),
      editorLeft: 0,
      editorTop: 0,
      xlsxFxBottom: 140,
    });
    expect(unpinnedTallFx.mode).toBe("floating");
    if (unpinnedTallFx.mode === "floating") {
      expect(unpinnedTallFx.top).toBe(146);
    }
  });

  it("garantisce zero sovrapposizioni per tutte le 6 specie × larghezze × 3 lati dock × libreria × pinned", () => {
    const profiles: readonly { key: EditorBarKey; bottomClear: number }[] = [
      { key: "svg-full", bottomClear: 36 },
      { key: "docx", bottomClear: 0 },
      { key: "xlsx", bottomClear: 38 },
      { key: "pdf", bottomClear: 0 },
      { key: "exv", bottomClear: 0 },
      { key: "canvas", bottomClear: 0 },
    ];
    const widths = [1280, 800, 780, 779, 418] as const;
    const sides: readonly DockSide[] = ["sinistra", "destra", "basso"];

    for (const { key, bottomClear } of profiles) {
      for (const w of widths) {
        const er = box(0, 0, w, 760);
        for (const side of sides) {
          for (const libOpen of [false, true]) {
            const bounds = computeFreeBounds({
              editorRect: er,
              libOpen,
              dockVisible: true,
              dockSide: side,
              dockSize: { width: 52, height: 52 },
              editorBottomClear: bottomClear,
            });
            const libBox = libOpen && !bounds.narrowLib ? box(w - 328, 46, 328, 700) : null;

            for (const pinned of [true, false]) {
              const ribW = Math.min(bounds.availW, 380);
              const placement = computeRibbonPlacement({
                key,
                pinned,
                ribWidth: ribW,
                top: 44,
                bounds,
                anchorRect: box(Math.min(w - 90, 120), 8, 80, 28),
                editorLeft: 0,
                editorTop: 0,
                xlsxFxBottom: 80,
              });
              if (placement.mode === "floating" && libBox) {
                const ribRect = box(placement.left, placement.top, ribW, 64);
                expect(rectsOverlapArea(ribRect, libBox)).toBe(0);
              }
            }

            // Popover dalla pastiglia stile sul dock: mai tagliato né sovrapposto alla Libreria docked
            const anchor =
              side === "basso"
                ? box(Math.round(w / 2), 700, 40, 40)
                : side === "destra"
                  ? box(w - 56, 300, 44, 40)
                  : box(12, 300, 44, 40);
            const pop = computePopoverPlacement({
              anchor,
              popSize: { width: 240, height: 220 },
              bounds,
              editorRect: er,
              dockVisible: true,
              dockSide: side,
              editorBottomClear: bottomClear,
              preferAbove: side === "basso",
            });
            const popRect = box(pop.left, pop.top, 240, pop.maxHeight);
            expect(popRect.top).toBeGreaterThanOrEqual(8);
            expect(popRect.bottom).toBeLessThanOrEqual(760);
            if (side === "basso") {
              expect(pop.flippedY).toBe(true);
            }
            if (libBox) {
              expect(rectsOverlapArea(popRect, libBox)).toBe(0);
            }
          }
        }
      }
    }
  });
});
