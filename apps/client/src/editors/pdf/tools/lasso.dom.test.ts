// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAnnotationStore, type PdfMarkDraft } from "../annotations";
import { createAnnotationSession, type PdfAnnotationHost } from "../annotation-session";
import type { PdfDoc, PdfTileHandle } from "../doc";
import { setHandTool } from "../hand";
import { pageX } from "../layout";
import { syncPages } from "../pages";
import { mountPdfView } from "../view";
import { clearSelection, getSelection, marksInsideLasso, playSamples, setSelection, toShapes } from "./lasso";

function makeDoc(): PdfDoc {
  return {
    key: "lasso.pdf",
    state: "ready",
    error: "",
    pageCount: 2,
    pages: [[595, 842], [595, 842]],
    maxW: 595,
    outline: async () => [],
    text: async () => [],
    tile(): PdfTileHandle {
      return { promise: Promise.resolve(null), cancel: () => {} };
    },
    subscribe: () => () => {},
    release: () => {},
  };
}

afterEach(() => {
  document.body.replaceChildren();
});

describe("editors/pdf/tools/lasso", () => {
  it("cattura solo i segni dentro il poligono del lazo e gestisce barretta .ink-sel, Esc e Canc", () => {
    const inside = { id: "m1", k: "pen" as const, c: "#1c1f1e", s: 2, pts: [20, 20, 40, 40] };
    const outside = { id: "m2", k: "pen" as const, c: "#1c1f1e", s: 2, pts: [200, 200, 220, 220] };
    const loop: [number, number][] = [[0, 0], [100, 0], [100, 100], [0, 100]];
    expect(marksInsideLasso([inside, outside], loop).map((m) => m.id)).toEqual(["m1"]);

    const host = document.createElement("div");
    document.body.append(host);
    const seed = createAnnotationStore({
      source: `<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" fub:annotates="lasso.pdf"></svg>`,
      fubannId: "Libri/lasso.pdf.fubann",
      pdfId: "Libri/lasso.pdf",
      writable: true,
    });
    const m = seed.add(1, { k: "rect", c: "#d2332b", s: 2, x: 10, y: 10, w: 40, h: 30 })!;
    const session = createAnnotationSession({
      pdfId: "Libri/lasso.pdf",
      initialSource: seed.text(),
    });

    const view = mountPdfView(host, {
      title: "lasso.pdf",
      documentId: "Libri/lasso.pdf",
      doc: makeDoc(),
      annotations: session,
      openExternal: null,
      retry: () => {},
    });

    // La freccia della Selezione mostra il riquadro, senza barretta.
    setSelection(view.state, { page1Based: 1, ids: [m.id] });
    expect(host.querySelector(".ink-sel")).toBeNull();
    setSelection(view.state, { page1Based: 1, ids: [m.id], bar: true });
    const bar = host.querySelector<HTMLElement>(".ink-sel");
    expect(bar).not.toBeNull();
    expect(getSelection(view.state)?.ids).toEqual([m.id]);

    // Esc libera la selezione
    bar!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(host.querySelector(".ink-sel")).toBeNull();
    expect(getSelection(view.state)).toBeNull();

    clearSelection(view.state);
    view.destroy();
    session.dispose();
  });
});

/// Una vista in Modifica con i segni `drafts` sulla prima pagina, e il puntatore in punti della pagina.
function editing(drafts: readonly PdfMarkDraft[]) {
  const host = document.createElement("div");
  document.body.append(host);
  const seed = createAnnotationStore({
    source: `<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" fub:annotates="lasso.pdf"></svg>`,
    fubannId: "Libri/lasso.pdf.fubann",
    pdfId: "Libri/lasso.pdf",
    writable: true,
  });
  const ids = drafts.map((draft) => seed.add(1, draft)!.id);
  const session = createAnnotationSession({
    pdfId: "Libri/lasso.pdf",
    initialSource: seed.text(),
    // Un host qualsiasi rende la sessione scrivibile.
    host: {
      retain: () => () => {},
      attachSurface: () => () => {},
      readForSurface: async () => ({ text: seed.text() }),
      acceptSurfaceChange: () => ({ kind: "accepted" }),
      text: () => undefined,
      vaultFor: () => undefined,
    } as unknown as PdfAnnotationHost,
  });
  const view = mountPdfView(host, { title: "lasso.pdf", documentId: "Libri/lasso.pdf", doc: makeDoc(), annotations: session, openExternal: null, retry: () => {} });
  const { state } = view;
  view.setMode("edit");
  const pointer = (type: string, x: number, y: number, pointerId = 1, shiftKey = false): void => {
    const page = state.layout.pages[0]!;
    const zp = page.width / 595;
    const rect = state.els.scroll.getBoundingClientRect();
    state.els.scroll.dispatchEvent(new PointerEvent(type, {
      bubbles: true, cancelable: true, button: 0, isPrimary: true, pointerId, pointerType: "mouse", shiftKey,
      clientX: rect.left + pageX(state.layout, 0, state.cw) + x * zp - state.els.scroll.scrollLeft,
      clientY: rect.top + page.top + y * zp - state.els.scroll.scrollTop,
    }));
  };
  const key = (name: string, target: HTMLElement = state.els.scroll): KeyboardEvent => {
    const e = new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true });
    target.dispatchEvent(e);
    return e;
  };
  const items = () => session.store.items(1);
  return { host, state, session, ids, items, pointer, key, close: () => { view.destroy(); session.dispose(); } };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const RECT: PdfMarkDraft = { k: "rect", c: "#d2332b", s: 2, x: 100, y: 100, w: 40, h: 30 };
const PEN: PdfMarkDraft = { k: "pen", pen: "ballpoint", c: "#1c1f1e", s: 2, pts: [200, 200, 210, 206, 220, 200] };

describe("la selezione e il lazo, col puntatore e coi tasti", () => {
  beforeEach(() => setHandTool("select"));
  afterEach(() => setHandTool("hi"));

  it("la freccia prende un segno e lo sposta in un passo d'annulla; Esc a metà lo lascia dov'era", async () => {
    const t = editing([RECT]);
    t.pointer("pointerdown", 100, 110);
    expect(getSelection(t.state)?.ids).toEqual(t.ids);
    expect(t.host.querySelector(".pdk-sel")).not.toBeNull();
    t.pointer("pointermove", 130, 130);
    t.key("Escape");
    t.pointer("pointerup", 130, 130);
    await settle();
    expect(t.items()[0]).toMatchObject({ x: 100, y: 100 });
    expect(getSelection(t.state)?.ids).toEqual(t.ids);

    t.pointer("pointerdown", 100, 110);
    // Un altro dito non tocca il gesto in corso.
    t.pointer("pointermove", 500, 500, 2);
    t.pointer("pointermove", 120, 140);
    t.pointer("pointerup", 120, 140);
    await settle();
    expect(t.items()[0]!.x).toBeCloseTo(120, 1);
    expect(t.items()[0]!.y).toBeCloseTo(130, 1);
    expect(getSelection(t.state)?.ids).toEqual(t.ids);
    expect(await t.session.undo()).toBe(true);
    expect(t.items()[0]).toMatchObject({ x: 100, y: 100 });
    t.close();
  });

  it("uno spostamento si ferma al bordo della pagina", async () => {
    const t = editing([RECT]);
    t.pointer("pointerdown", 100, 110);
    t.pointer("pointermove", 594, 110);
    t.pointer("pointerup", 594, 110);
    await settle();
    const right = t.items()[0]!.x! + t.items()[0]!.w!;
    expect(right).toBeGreaterThan(590);
    expect(right).toBeLessThanOrEqual(595);
    t.close();
  });

  it("il lazo prende i segni nel giro; Esc li lascia, poi Canc toglie quelli presi", async () => {
    setHandTool("lasso");
    const t = editing([RECT, PEN]);
    const round = (): void => {
      t.pointer("pointerdown", 80, 80);
      for (const [x, y] of [[260, 80], [260, 240], [80, 240]] as const) t.pointer("pointermove", x, y);
      expect(t.host.querySelector(".ink-loop")).not.toBeNull();
      t.pointer("pointerup", 80, 240);
    };
    round();
    expect(t.host.querySelector(".ink-loop")).toBeNull();
    expect(getSelection(t.state)?.ids).toEqual(t.ids);
    expect(t.host.querySelector(".ink-sel")).not.toBeNull();
    expect(t.key("Escape").defaultPrevented).toBe(true);
    expect(getSelection(t.state)).toBeNull();
    expect(t.host.querySelector(".ink-sel")).toBeNull();

    round();
    t.key("Delete");
    await settle();
    expect(t.items()).toEqual([]);
    await t.session.undo();
    expect(t.items()).toHaveLength(2);
    t.close();
  });

  it("un altro strumento o la Visualizzazione lasciano i segni presi", () => {
    const t = editing([RECT]);
    setSelection(t.state, { page1Based: 1, ids: t.ids, bar: true });
    expect(t.host.querySelector(".ink-sel")).not.toBeNull();
    setHandTool("pen");
    expect(getSelection(t.state)).toBeNull();
    expect(t.host.querySelector(".ink-sel")).toBeNull();
    t.close();
  });

  it("«Trasforma in forma»: un quadrato scritto a mano diventa un rettangolo, il resto resta", async () => {
    const side: number[] = [];
    const corners = [[300, 300], [400, 301], [401, 380], [299, 381], [301, 302]] as const;
    for (let i = 1; i < corners.length; i++) {
      const [ax, ay] = corners[i - 1]!;
      const [bx, by] = corners[i]!;
      for (let k = 0; k < 12; k++) side.push(ax + ((bx - ax) * k) / 12, ay + ((by - ay) * k) / 12);
    }
    const t = editing([{ k: "pen", pen: "ballpoint", c: "#1f6fd0", s: 2, pts: side }, RECT]);
    setSelection(t.state, { page1Based: 1, ids: t.ids, bar: true });
    await toShapes(t.state);
    const kinds = t.items().map((m) => m.k);
    expect(kinds).toEqual(["rect", "rect"]);
    expect(t.items().some((m) => m.c === "#1f6fd0" && m.k === "rect")).toBe(true);
    // Restano presi il segno di prima e la forma nuova.
    expect([...getSelection(t.state)!.ids].sort()).toEqual(t.items().map((m) => m.id).sort());
    await t.session.undo();
    expect(t.items().map((m) => m.k).sort()).toEqual(["pen", "rect"]);
    t.close();
  });

  it("Riproduci va al passo di chi scrive quando il tratto non ha i suoi tempi", () => {
    const base = { id: "o00000001", k: "pen" as const, c: "#1c1f1e", s: 2, pts: [0, 0, 70, 0, 140, 0] };
    expect(playSamples(base).map((s) => s.t)).toEqual([0, 200, 400]);
    const timed = { ...base, samples: [{ x: 0, y: 0, t: 0, p: 0.5 }, { x: 70, y: 0, t: 31, p: 0.5 }, { x: 140, y: 0, t: 90, p: 0.5 }] };
    expect(playSamples(timed).map((s) => s.t)).toEqual([0, 31, 90]);
  });
});

describe("la penna, l'evidenziatore e la gomma, col puntatore", () => {
  afterEach(() => setHandTool("hi"));

  it("il tratto resta sulla pagina e nel file; con Maiusc è una linea dritta", async () => {
    setHandTool("pen");
    const t = editing([]);
    t.pointer("pointerdown", 100, 100);
    for (const [x, y] of [[120, 130], [150, 90], [180, 140]] as const) t.pointer("pointermove", x, y);
    t.pointer("pointerup", 180, 140);
    await settle();
    expect(t.items()).toHaveLength(1);
    expect(t.items()[0]).toMatchObject({ k: "pen" });
    expect(t.items()[0]!.pts!.length).toBeGreaterThanOrEqual(8);
    expect(t.session.store.text()).toContain(t.items()[0]!.id);

    t.pointer("pointerdown", 100, 300);
    t.pointer("pointermove", 140, 340);
    t.pointer("pointermove", 200, 300, 1, true);
    t.pointer("pointerup", 200, 300, 1, true);
    await settle();
    const line = t.items()[1]!.pts!;
    expect(line).toHaveLength(4);
    expect(line[0]).toBeCloseTo(100, 0);
    expect(line[2]).toBeCloseTo(200, 0);
    t.close();
  });

  it("la gomma toglie i segni interi di una passata, e un annulla li rimette", async () => {
    setHandTool("eraser");
    const t = editing([RECT, PEN]);
    t.pointer("pointerdown", 100, 110);
    t.pointer("pointermove", 210, 206);
    t.pointer("pointerup", 210, 206);
    await settle();
    expect(t.items()).toHaveLength(0);
    expect(await t.session.undo()).toBe(true);
    expect(t.items().map((m) => m.id)).toEqual(t.ids);
    t.close();
  });

  it("una passata della gomma su due pagine è un passo d'annulla solo", async () => {
    setHandTool("eraser");
    const t = editing([RECT]);
    const second = (await t.session.add(2, RECT))!;
    const [one, two] = t.state.layout.pages;
    const below = (two!.top - one!.top) / (one!.width / 595);
    // Fin dove si vedono tutte e due.
    t.state.els.scroll.scrollTop = two!.top - 300;
    syncPages(t.state);
    t.pointer("pointerdown", 100, 110);
    t.pointer("pointermove", 100, below + 110);
    t.pointer("pointerup", 100, below + 110);
    await settle();
    expect([t.items(), t.session.store.items(2)]).toEqual([[], []]);
    expect(await t.session.undo()).toBe(true);
    expect(t.items().map((m) => m.id)).toEqual(t.ids);
    expect(t.session.store.items(2).map((m) => m.id)).toEqual([second.id]);
    t.close();
  });
});
