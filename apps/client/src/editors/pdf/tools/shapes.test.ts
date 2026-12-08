// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import type { PdfMarkDraft } from "../annotations";
import { PDF_HAND, setHandTool } from "../hand";
import type { PdfPointHit, PdfToolContext } from "./context";
import { down as coverDown } from "./cover";
import { down as inkDown, markOfShape } from "./ink";
import { down as shapesDown } from "./shapes";

const style = { c: "#d2332b", s: 2 };

/// Un contesto finto: il puntatore va dove dice `at`, e si annota ogni bozza e
/// ogni segno posato.
function fakeContext(): {
  ctx: PdfToolContext;
  at: { hit: PdfPointHit };
  drafts: (PdfMarkDraft | null)[];
  committed: PdfMarkDraft[];
  move(): void;
  up(): void;
} {
  const live = document.createElement("canvas");
  const at = { hit: { pageIndex: 0, x: 10, y: 10 } as PdfPointHit };
  const drafts: (PdfMarkDraft | null)[] = [];
  const committed: PdfMarkDraft[] = [];
  let onMove: ((ev: PointerEvent) => void) | null = null;
  let onEnd: ((cancelled: boolean) => void) | null = null;
  const ctx = {
    state: { zoom: 1 },
    annotations: { store: { writable: () => true } },
    live,
    life: null,
    pageAtEvent: () => at.hit,
    drag: (_e: PointerEvent, move: (ev: PointerEvent) => void, end: (cancelled: boolean) => void) => {
      onMove = move;
      onEnd = end;
      return () => end(true);
    },
    draft: (_page: number, mark: PdfMarkDraft | null) => drafts.push(mark),
    commit: (_page: number, mark: PdfMarkDraft) => committed.push(mark),
  } as unknown as PdfToolContext;
  const event = (): PointerEvent => new MouseEvent("pointermove", { clientX: 0, clientY: 0 }) as unknown as PointerEvent;
  return { ctx, at, drafts, committed, move: () => onMove?.(event()), up: () => onEnd?.(false) };
}

afterEach(() => setHandTool("hi"));

describe("editors/pdf/tools: il segno si vede mentre si tira", () => {
  it("la penna mostra il tratto a ogni punto e posa lo stesso tratto all'alzata", () => {
    setHandTool("pen");
    const f = fakeContext();
    inkDown(f.ctx, new MouseEvent("pointerdown") as unknown as PointerEvent, f.at.hit);
    expect(f.drafts).toHaveLength(1);
    f.at.hit = { pageIndex: 0, x: 40, y: 12 };
    f.move();
    f.at.hit = { pageIndex: 0, x: 80, y: 30 };
    f.move();
    expect(f.drafts).toHaveLength(3);
    expect(f.drafts[2]).toMatchObject({ k: "pen", pts: [10, 10, 40, 12, 80, 30] });
    f.up();
    expect(f.committed).toEqual([f.drafts[2]]);
    expect(PDF_HAND.tool).toBe("pen");
  });

  it("le forme e la copertura si vedono durante il trascinamento; troppo piccole non si posano", () => {
    setHandTool("rect");
    const f = fakeContext();
    shapesDown(f.ctx, new MouseEvent("pointerdown") as unknown as PointerEvent, f.at.hit);
    f.at.hit = { pageIndex: 0, x: 60, y: 50 };
    f.move();
    expect(f.drafts[f.drafts.length - 1]).toMatchObject({ k: "rect", x: 10, y: 10, w: 50, h: 40 });
    f.up();
    expect(f.committed).toHaveLength(1);

    setHandTool("cover");
    const g = fakeContext();
    coverDown(g.ctx, new MouseEvent("pointerdown") as unknown as PointerEvent, g.at.hit);
    g.at.hit = { pageIndex: 0, x: 11, y: 11 };
    g.move();
    expect(g.drafts[g.drafts.length - 1]).toBeNull();
    g.up();
    expect(g.committed).toHaveLength(0);
    expect(g.drafts[g.drafts.length - 1]).toBeNull();
  });

  it("la forma presa dalla penna ferma diventa la voce del PDF che somiglia", () => {
    expect(markOfShape({ kind: "rect", center: [35, 35], width: 50, height: 30, angle: 0 }, "ballpoint", style, false)).toEqual({
      k: "rect", c: "#d2332b", s: 2, x: 10, y: 20, w: 50, h: 30,
    });
    expect(markOfShape({ kind: "arrow", from: [0, 0], to: [40, 10] }, "fountain", style, false)).toEqual({
      k: "arrow", c: "#d2332b", s: 2, x: 0, y: 0, x2: 40, y2: 10,
    });
    const tri = markOfShape({ kind: "polygon", points: [[0, 0], [10, 0], [5, 8]] }, "ballpoint", style, false);
    expect(tri).toMatchObject({ k: "pen", pen: "ballpoint", pts: [0, 0, 10, 0, 5, 8, 0, 0] });
    expect(markOfShape({ kind: "line", from: [0, 0], to: [30, 0] }, "highlighter", { c: "#ffe066", s: 12 }, true)).toEqual({
      k: "hi", c: "#ffe066", s: 12, pts: [0, 0, 30, 0],
    });
  });
});
