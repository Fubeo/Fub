// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import type { PageDisplay } from "../engine/display";
import { createFakeCanvas, fakePath, type FakeCanvas } from "./fake-canvas";
import { createInkPainter } from "./ink";
import type { PaintEnv } from "./paint";
import { createPainter, deviceScale, DX_MAXPX, MAX_DPR } from "./tiles";
import { adapter } from "../../../theme/adapt";

const A4: PageDisplay = { w: 595, h: 842, skip: 0, d: [{ k: "f", r: [10, 10, 100, 20], c: "#eeeeee", a: 1 }] };

function setup(maxBytes?: number) {
  const env: PaintEnv = {
    faceName: () => null,
    image: () => ({ kind: "pending" }),
    ink: createInkPainter({ path: fakePath }),
    imageNotShown: "Immagine non mostrata",
  };
  const canvases = new Map<HTMLCanvasElement, FakeCanvas>();
  const onRestored = vi.fn();
  const onStale = vi.fn();
  const painter = createPainter({
    env,
    onRestored,
    onStale,
    ...(maxBytes === undefined ? {} : { maxBytes }),
    context: (canvas) => {
      const fake = createFakeCanvas();
      canvases.set(canvas, fake);
      return fake.ctx;
    },
  });
  const paper = document.createElement("div");
  document.body.append(paper);
  return { painter, paper, canvases, onRestored, onStale };
}

/** Tutta la pagina A4 al 100% (1 px per punto) dentro la vista. */
const whole = (pxPerPt = 1, dpr = 1) => ({ pxPerPt, dpr, visible: { left: 0, top: 0, right: 595 * pxPerPt, bottom: 842 * pxPerPt } });

describe("i tasselli delle pagine (T19)", () => {
  it("la densità: lo zoom per lo schermo, al massimo 2, e sotto il tetto dei pixel di una pagina", () => {
    expect(deviceScale(595, 842, 1, 1)).toBe(1);
    expect(deviceScale(595, 842, 1, 1.5)).toBe(1.5);
    expect(deviceScale(595, 842, 1, 3)).toBe(MAX_DPR);
    expect(deviceScale(595, 842, 0.1, 2)).toBeCloseTo(0.2);
    // Al 500% una A4 passerebbe i 16 milioni di pixel: la tela si ferma lì.
    const s = deviceScale(595, 842, 5, 2);
    expect(595 * s * 595 * Math.SQRT2 * s).toBeCloseTo(DX_MAXPX, -3);
    expect(s).toBeLessThan(10);
    expect(deviceScale(595, 842, 1, Number.NaN)).toBe(1);
  });

  it("la pagina sola di un documento lunghissimo è nitida come un A4, a ogni zoom", () => {
    for (const zoom of [1, 1.5, 2, 5]) {
      expect(deviceScale(595, 400_000, zoom, 2)).toBe(deviceScale(595, 842, zoom, 2));
    }
    expect(deviceScale(595, 400_000, 1.5, 2)).toBe(3);
  });

  it("di una pagina lunghissima si dipinge solo ciò che si vede, e un secondo giro non rifà niente", () => {
    const { painter, paper } = setup();
    const page = { ...A4, h: 400_000 };
    const view = { pxPerPt: 1.5, dpr: 2, visible: { left: 0, top: 300_000, right: 900, bottom: 302_000 } };
    const painted = painter.paint(paper, page, view);
    expect(painted).toBeLessThan(50);
    expect(painter.paint(paper, page, view)).toBe(0);
  });

  it("dipinge i tasselli visibili, in pixel del dispositivo, e la seconda volta niente", () => {
    const { painter, paper, canvases } = setup();
    expect(painter.paint(paper, A4, whole(1, 2))).toBe(12);
    const tiles = [...paper.querySelectorAll("canvas")];
    expect(tiles).toHaveLength(12);
    // 1190 x 1684 pixel del dispositivo: 3 colonne e 4 righe da 512, l'ultima più corta.
    const last = tiles[tiles.length - 1]!;
    expect([last.width, last.height]).toEqual([1190 - 1024, 1684 - 1536]);
    expect(last.style.left).toBe("512px");
    expect(last.style.width).toBe(`${(1190 - 1024) / 2}px`);
    // L'ultimo tassello si pulisce e si mette al suo posto; il riempimento,
    // in alto a sinistra, non lo tocca e lo dipinge solo il primo.
    expect(canvases.get(last)!.only("setTransform", "clearRect", "fillRect")).toEqual([
      "setTransform(1,0,0,1,0,0)",
      `clearRect(0,0,${1190 - 1024},${1684 - 1536})`,
      "setTransform(2,0,0,2,-1024,-1536)",
    ]);
    expect(canvases.get(tiles[0]!)!.only("setTransform", "fillRect")).toEqual(["setTransform(1,0,0,1,0,0)", "setTransform(2,0,0,2,0,0)", "fillRect(10,10,100,20)"]);
    expect(tiles.filter((tile) => canvases.get(tile)!.only("fillRect").length > 0)).toHaveLength(1);
    expect(painter.paint(paper, A4, whole(1, 2))).toBe(0);
  });

  it("una lista nuova o un carattere arrivato ridipingono; un altro zoom rifà le tele", () => {
    const { painter, paper } = setup();
    expect(painter.paint(paper, A4, whole())).toBe(4);
    expect(painter.paint(paper, { ...A4 }, whole())).toBe(4);
    painter.invalidate();
    expect(painter.paint(paper, A4, whole())).toBe(4);
    expect(painter.paint(paper, A4, whole(2))).toBe(12);
    expect(paper.querySelectorAll("canvas")).toHaveLength(12);
  });

  it("la notte cambia i colori: tutto si ridipinge col tono nuovo, e lo stesso tono non sporca niente (T28)", () => {
    const { painter, paper, canvases, onStale } = setup();
    const night = adapter({ bg: "#1c211e", ink: "#e6ebe7" });
    expect(painter.paint(paper, A4, whole())).toBe(4);
    painter.setTone(night);
    expect(onStale).toHaveBeenCalledTimes(1);
    expect(painter.paint(paper, A4, whole())).toBe(4);
    const first = canvases.get(paper.querySelector("canvas")!)!;
    expect(first.calls).toContain(`fillStyle=${JSON.stringify(night.color("#eeeeee", "fill"))}`);
    painter.setTone(night);
    expect(onStale).toHaveBeenCalledTimes(1);
    expect(painter.paint(paper, A4, whole())).toBe(0);
    painter.setTone(null);
    expect(onStale).toHaveBeenCalledTimes(2);
    expect(painter.paint(paper, A4, whole())).toBe(4);
  });

  it("dipinge solo ciò che si vede, più un margine", () => {
    const { painter, paper } = setup();
    const top = { pxPerPt: 1, dpr: 1, visible: { left: 0, top: 0, right: 595, bottom: 200 } };
    expect(painter.paint(paper, A4, top)).toBe(2);
  });

  it("oltre la memoria lascia i tasselli più vecchi; una pagina tolta libera le sue tele", () => {
    const { painter, paper } = setup(1.5 * 1024 * 1024);
    painter.paint(paper, A4, { pxPerPt: 1, dpr: 1, visible: { left: 0, top: 0, right: 595, bottom: 100 } });
    painter.paint(paper, A4, { pxPerPt: 1, dpr: 1, visible: { left: 0, top: 700, right: 595, bottom: 842 } });
    // Il tassello più vecchio e più grande (in alto a sinistra) se n'è andato.
    expect(painter.tiles()).toBe(3);
    expect(paper.querySelectorAll("canvas")).toHaveLength(3);
    const other = document.createElement("div");
    painter.paint(other, A4, { pxPerPt: 1, dpr: 1, visible: { left: 0, top: 0, right: 100, bottom: 100 } });
    painter.release(other);
    expect(other.querySelectorAll("canvas")).toHaveLength(0);
    const kept = painter.tiles();
    painter.dispose();
    expect(kept).toBeGreaterThan(0);
    expect(paper.querySelectorAll("canvas")).toHaveLength(0);
    expect(painter.paint(paper, A4, whole())).toBe(0);
  });

  it("una tela che perde il contesto si ridipinge quando torna", () => {
    const { painter, paper, canvases, onRestored } = setup();
    const top = { pxPerPt: 1, dpr: 1, visible: { left: 0, top: 0, right: 100, bottom: 100 } };
    expect(painter.paint(paper, A4, top)).toBe(1);
    const canvas = paper.querySelector("canvas")!;
    canvases.get(canvas)!.lose(true);
    // Perso: non si può dipingere, si riprova dopo.
    expect(painter.paint(paper, A4, top)).toBe(1);
    canvases.get(canvas)!.lose(false);
    canvas.dispatchEvent(new Event("contextrestored"));
    expect(onRestored).toHaveBeenCalledTimes(1);
    expect(painter.paint(paper, A4, top)).toBe(1);
    expect(painter.paint(paper, A4, top)).toBe(0);
  });

  it("di una fascia dipinge i tasselli che ci stanno interi; quella dopo, della stessa versione, solo gli altri", () => {
    const { painter, paper } = setup();
    const long = { ...A4, h: 4096 };
    const view = { pxPerPt: 1, dpr: 1, visible: { left: 0, top: 0, right: 595, bottom: 2048 } };
    // Due colonne: l'ultima di 83 px. Righe 0-3, e la 4 per il margine.
    expect(painter.span(long.w, long.h, view)).toEqual([0, 2560]);
    const stamp = {};
    expect(painter.paint(paper, { ...long, y: [0, 1100] }, view, stamp)).toBe(4);
    expect(paper.querySelectorAll("canvas")).toHaveLength(4);
    expect(painter.paint(paper, { ...long, y: [900, 3000] }, view, stamp)).toBe(6);
    expect(painter.paint(paper, { ...long, y: [900, 3000] }, view, stamp)).toBe(0);
    // Un'altra versione: i tasselli fuori dalla sua fascia non restano quelli di prima.
    expect(painter.paint(paper, { ...long, y: [900, 3000] }, view, {})).toBe(6);
    expect(paper.querySelectorAll("canvas")).toHaveLength(6);
  });

  it("fuori dalla fascia che il motore segue i tasselli si rifanno, dentro no", () => {
    const { painter, paper } = setup();
    const long = { ...A4, h: 4096 };
    const view = { pxPerPt: 1, dpr: 1, visible: { left: 0, top: 0, right: 595, bottom: 2048 } };
    const stamp = {};
    expect(painter.paint(paper, { ...long, y: [0, 4096] }, view, stamp)).toBe(10);
    painter.stale(paper, [0, 1100]);
    expect(painter.paint(paper, { ...long, y: [0, 4096] }, view, stamp)).toBe(6);
  });

  it("l'ultima riga cresce con la pagina: la tela troppo corta si rifà", () => {
    const { painter, paper } = setup();
    const view = { pxPerPt: 1, dpr: 1, visible: { left: 0, top: 0, right: 595, bottom: 900 } };
    painter.paint(paper, { ...A4, h: 800 }, view, {});
    painter.paint(paper, { ...A4, h: 900 }, view, {});
    const heights = [...paper.querySelectorAll("canvas")].map((tile) => tile.height);
    expect(heights.sort((a, b) => a - b)).toEqual([388, 388, 512, 512]);
  });

  // Oltre `DX_MAXPX` la densità dipende dall'altezza di una pagina bassa.
  const places = (paper: HTMLElement) =>
    [...paper.querySelectorAll("canvas")].map(({ style, width, height }) => [style.left, style.top, style.width, style.height, width, height].join(" ")).sort();
  const low = (h: number): PageDisplay => ({ ...A4, w: 500, h });

  it("oltre il tetto la pagina che si allunga sposta i tasselli tenuti dove li metterebbe un pittore nuovo", () => {
    const { painter, paper } = setup();
    const view = { pxPerPt: 10, dpr: 1, visible: { left: 0, top: 2000, right: 5000, bottom: 5990 } };
    painter.paint(paper, low(600), view);
    const first = new Set(paper.querySelectorAll("canvas"));
    let kept = 0;
    for (let i = 1; i <= 20; i++) {
      const page = low(600 + 0.0005 * i);
      painter.paint(paper, page, view);
      kept += [...paper.querySelectorAll("canvas")].filter((tile) => first.has(tile)).length;
      const fresh = setup();
      fresh.painter.paint(fresh.paper, page, view);
      expect(places(paper), `altezza ${page.h}`).toEqual(places(fresh.paper));
    }
    // Le tele si tengono davvero: non si rifanno a ogni Invio.
    expect(kept).toBeGreaterThan(0);
  });

  it("oltre il tetto un tassello fuori vista non resta con la densità di prima", () => {
    const { painter, paper } = setup();
    const view = (top: number) => ({ pxPerPt: 10, dpr: 1, visible: { left: 0, top, right: 5000, bottom: top + 800 } });
    painter.paint(paper, low(600), view(0));
    painter.paint(paper, low(600), view(5000));
    // Scorrendo si tengono tutti; con un'altra altezza solo quelli che si ridipingono.
    expect(places(paper).length).toBeGreaterThan(painter.paint(paper, low(600.001), view(5000)));
    const fresh = setup();
    fresh.painter.paint(fresh.paper, low(600.001), view(5000));
    expect(places(paper)).toEqual(places(fresh.paper));
  });

  it("oltre il tetto un altro zoom, che non cambia la densità, rimette i tasselli al loro posto", () => {
    const { painter, paper } = setup();
    const view = (pxPerPt: number) => ({ pxPerPt, dpr: 1, visible: { left: 0, top: 100 * pxPerPt, right: 500 * pxPerPt, bottom: 200 * pxPerPt } });
    const page = low(400_000);
    painter.paint(paper, page, view(10));
    painter.paint(paper, page, view(15));
    const fresh = setup();
    fresh.painter.paint(fresh.paper, page, view(15));
    expect(places(paper)).toEqual(places(fresh.paper));
  });
});
