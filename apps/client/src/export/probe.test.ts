// @vitest-environment happy-dom
// L'impaginatore della prova del motore del PDF (ADR 0247): una riga non si
// spezza fra due pagine, un fondo sì, e ogni pezzo si sposta nella sua pagina
// coi margini. La misura vera (lettere, facce, linee di base) chiede un motore
// che impagini: la prova il banco `bench/pdf-prova.mjs`.

import { afterEach, describe, expect, it, vi } from "vitest";
import { ColorReader, FaceTable, measureSheets, paginate, scaleOf, spreadLetters, type Measured, type PageGeometry } from "./probe";

/// Una pagina piccola: 100 px di altezza utile, margini di 10.
const PAGE: PageGeometry = { width: 120, height: 120, margin: { top: 10, right: 10, bottom: 10, left: 10 } };

function line(top: number, testo = "riga"): Measured {
  return {
    item: { tipo: "testo", x: 0, y: top + 8, larghezza: 40, faccia: 0, corpo: 10, colore: [0, 0, 0, 1], testo, posizioni: [...testo].map((_, i) => i * 10) },
    top,
    bottom: top + 12,
    whole: true,
  };
}

function fill(top: number, h: number): Measured {
  return { item: { tipo: "riquadro", x: 0, y: top, w: 100, h, colore: [240, 240, 240, 1] }, top, bottom: top + h, whole: false };
}

describe("paginate", () => {
  it("tiene in una pagina ciò che ci sta, spostato dei margini", () => {
    const { pages, cuts } = paginate([line(0), line(20)], PAGE);
    expect(cuts).toEqual([0]);
    expect(pages).toHaveLength(1);
    expect(pages[0].pezzi.map((p) => [p.x, p.y])).toEqual([[10, 18], [10, 38]]);
  });

  it("manda alla pagina dopo la riga che non sta, intera", () => {
    const { pages, cuts } = paginate([line(80, "prima"), line(95, "seconda")], PAGE);
    // La seconda finirebbe a 107: la pagina si taglia al suo bordo alto.
    expect(cuts).toEqual([0, 95]);
    expect(pages[1].pezzi).toEqual([expect.objectContaining({ testo: "seconda", y: 18 })]);
  });

  it("taglia un fondo fra le pagine che attraversa", () => {
    const { pages } = paginate([line(80), line(95), fill(70, 60)], PAGE);
    const fills = pages.map((p) => p.pezzi.filter((x) => x.tipo === "riquadro"));
    // 70..95 sulla prima (dal taglio a 95), 95..130 sulla seconda.
    expect(fills[0]).toEqual([expect.objectContaining({ y: 80, h: 25 })]);
    expect(fills[1]).toEqual([expect.objectContaining({ y: 10, h: 35 })]);
  });

  it("spezza un pezzo più alto di una pagina senza girare a vuoto", () => {
    const tall: Measured = { item: { tipo: "immagine", x: 0, y: 0, w: 50, h: 250, file: "alta.png" }, top: 0, bottom: 250, whole: true };
    const { pages, cuts } = paginate([tall], PAGE);
    expect(cuts).toEqual([0, 100, 200]);
    expect(pages[0].pezzi).toHaveLength(1);
  });
});

describe("FaceTable", () => {
  /// happy-dom non ha `document.fonts`: basta il suo `check`.
  const check = vi.fn((_font: string) => true);
  Object.defineProperty(document, "fonts", { value: { check }, configurable: true });
  afterEach(() => check.mockReturnValue(true));

  /// Lo stile calcolato di un testo, quanto la tabella ne legge.
  function style(fontFamily: string, fontWeight = "400", fontStyle = "normal"): CSSStyleDeclaration {
    return { fontFamily, fontWeight, fontStyle, fontSize: "18px", fontVariationSettings: "normal", fontOpticalSizing: "none" } as CSSStyleDeclaration;
  }

  // Il caricatore del tema toglie le regole dai suoi fogli (le passa a
  // `document.fonts`): il file si legge dal CSS che la misura riceve.
  const FONTS = `
    @font-face { font-family: "Lettura Prova"; font-style: normal; font-weight: 200 800; src: url("/fonts/lettura.woff2") format("woff2"); }
    @font-face { font-family: "Lettura Prova"; font-style: italic; font-weight: 200 800; src: url("/fonts/lettura-corsivo.woff2") format("woff2"); }
  `;

  it("prende il file della faccia dalle regole ricevute, dritta o corsiva", () => {
    const table = new FaceTable([FONTS]);
    const upright = table.list[table.index(style('"Lettura Prova", Georgia, serif', "600"))];
    const italic = table.list[table.index(style('"Lettura Prova", Georgia, serif', "400", "italic"))];
    // (L'asse del peso no: happy-dom non legge l'intervallo `200 800`; lo
    // prova il banco, nel motore vero.)
    expect(upright).toEqual(expect.objectContaining({ famiglia: "Lettura Prova", file: "/fonts/lettura.woff2", corsivo: false }));
    expect(italic).toEqual(expect.objectContaining({ file: "/fonts/lettura-corsivo.woff2", corsivo: true }));
  });

  it("il file di un carattere del vault torna il percorso del vault, spazi e accenti compresi (T72)", () => {
    const vault = `@font-face { font-family: "fubprint-x"; font-style: normal; font-weight: 1 1000; src: url("/Caratteri%20miei/Citt%C3%A0.otf"); }`;
    const table = new FaceTable([vault]);
    expect(table.list[table.index(style('"fubprint-x", serif'))].file).toBe("/Caratteri miei/Città.otf");
  });

  it("senza le regole, o col file non caricato, la faccia resta senza file", () => {
    expect(new FaceTable([]).list).toEqual([]);
    const none = new FaceTable([]);
    expect(none.list[none.index(style('"Lettura Prova", serif'))].file).toBe("");
    check.mockReturnValue(false);
    const unloaded = new FaceTable([FONTS]);
    expect(unloaded.list[unloaded.index(style('"Lettura Prova", serif'))].file).toBe("");
  });

  it("legge gli indirizzi con parentesi codificate e con apostrofi fra virgolette doppie", () => {
    const parens = `@font-face { font-family: "fubprint-p"; font-style: normal; font-weight: 400; src: url("/Caratteri/MyFont%20%28Regular%29.ttf"); }`;
    const apostrophe = `@font-face { font-family: "fubprint-a"; font-style: normal; font-weight: 400; src: url("/Caratteri/L'Ecrivain.ttf"); }`;
    const table = new FaceTable([parens, apostrophe]);
    expect(table.list[table.index(style('"fubprint-p", serif'))].file).toBe("/Caratteri/MyFont (Regular).ttf");
    expect(table.list[table.index(style('"fubprint-a", serif'))].file).toBe("/Caratteri/L'Ecrivain.ttf");
  });

  it("legge font-weight normal e bold come 400 e 700", () => {
    const named = `
      @font-face { font-family: "fubprint-w"; font-style: normal; font-weight: normal; src: url("/Caratteri/Testo-Regular.ttf"); }
      @font-face { font-family: "fubprint-w"; font-style: normal; font-weight: bold; src: url("/Caratteri/Testo-Bold.ttf"); }
    `;
    const table = new FaceTable([named]);
    expect(table.list[table.index(style('"fubprint-w", serif', "400"))].file).toBe("/Caratteri/Testo-Regular.ttf");
    expect(table.list[table.index(style('"fubprint-w", serif', "700"))].file).toBe("/Caratteri/Testo-Bold.ttf");
  });
});

describe("spreadLetters", () => {
  it("distribuisce le lettere espanse lungo la scatola e lascia invariate quelle singole", () => {
    expect(spreadLetters("SS", 10, 20)).toEqual([{ char: "S", at: 10 }, { char: "S", at: 15 }]);
    expect(spreadLetters("a", 3, 9)).toEqual([{ char: "a", at: 3 }]);
    expect(spreadLetters("😀", 0, 8)).toEqual([{ char: "😀", at: 0 }]);
    expect(spreadLetters("", 0, 8)).toEqual([]);
  });
});

describe("scaleOf", () => {
  it("legge la scala da matrix e torna 1 per none, vuoto, degenere o rotazione pura", () => {
    expect(scaleOf("matrix(0.5, 0, 0, 0.5, 10, 20)")).toBe(0.5);
    expect(scaleOf("none")).toBe(1);
    expect(scaleOf("")).toBe(1);
    expect(scaleOf("matrix(0, 0, 0, 0, 0, 0)")).toBe(1);
    expect(scaleOf("matrix(0, 1, -1, 0, 0, 0)")).toBe(1);
  });
});

describe("measureSheets", () => {
  const domRect = (left: number, top: number, right: number, bottom: number): DOMRect =>
    ({ left, top, right, bottom, x: left, y: top, width: right - left, height: bottom - top, toJSON() { return this; } }) as DOMRect;

  let rectSpy: { mockRestore(): void } | null = null;
  let clientRectsSpy: { mockRestore(): void } | null = null;
  let savedClientRects: PropertyDescriptor | undefined;
  let definedClientRects = false;
  let savedBoundingRect: PropertyDescriptor | undefined;
  let definedBoundingRect = false;

  function mockLayout(boxes: ReadonlyMap<Element, DOMRect>): void {
    rectSpy?.mockRestore();
    rectSpy = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      return boxes.get(this) ?? domRect(0, 0, 0, 0);
    });
    if (typeof Range.prototype.getClientRects !== "function") {
      savedClientRects = Object.getOwnPropertyDescriptor(Range.prototype, "getClientRects");
      definedClientRects = true;
      Object.defineProperty(Range.prototype, "getClientRects", { value: () => [], configurable: true, writable: true });
    }
    clientRectsSpy?.mockRestore();
    clientRectsSpy = vi.spyOn(Range.prototype, "getClientRects").mockImplementation(function (this: Range) {
      const left = this.startOffset * 10;
      const list = [domRect(left, 0, left + 10, 20)];
      return Object.assign(list, { item: (i: number) => list[i] ?? null }) as unknown as DOMRectList;
    });
    if (typeof Range.prototype.getBoundingClientRect !== "function") {
      savedBoundingRect = Object.getOwnPropertyDescriptor(Range.prototype, "getBoundingClientRect");
      definedBoundingRect = true;
      Object.defineProperty(Range.prototype, "getBoundingClientRect", { value: () => domRect(0, 0, 0, 0), configurable: true, writable: true });
    }
  }

  afterEach(() => {
    rectSpy?.mockRestore();
    rectSpy = null;
    clientRectsSpy?.mockRestore();
    clientRectsSpy = null;
    if (definedClientRects) {
      if (savedClientRects) Object.defineProperty(Range.prototype, "getClientRects", savedClientRects);
      else delete (Range.prototype as { getClientRects?: unknown }).getClientRects;
      definedClientRects = false;
      savedClientRects = undefined;
    }
    if (definedBoundingRect) {
      if (savedBoundingRect) Object.defineProperty(Range.prototype, "getBoundingClientRect", savedBoundingRect);
      else delete (Range.prototype as { getBoundingClientRect?: unknown }).getBoundingClientRect;
      definedBoundingRect = false;
      savedBoundingRect = undefined;
    }
    document.body.replaceChildren();
  });

  it("mantiene le lettere espanse da text-transform nello stesso pezzo di testo", () => {
    const section = document.createElement("section");
    section.setAttribute("style", "width:100px;color:rgb(0, 0, 0);background-color:rgb(255, 255, 255);opacity:1");
    const heading = document.createElement("h5");
    heading.setAttribute("style", "text-transform:uppercase;font-size:20px;color:rgb(0, 0, 0);background-color:rgb(255, 255, 255);opacity:1");
    heading.textContent = "aß";
    section.append(heading);
    document.body.append(section);
    mockLayout(new Map<Element, DOMRect>([
      [section, domRect(0, 0, 100, 100)],
      [heading, domRect(0, 0, 100, 20)],
    ]));
    const { pagine } = measureSheets([section]);
    const texts = pagine[0]!.pezzi.filter((item) => item.tipo === "testo");
    expect(texts).toHaveLength(1);
    expect(texts[0]).toMatchObject({ testo: "ASS", posizioni: [0, 10, 15], corpo: 20 });
  });

  it("scala il corpo del testo dentro un contenitore rimpicciolito con transform", () => {
    const wrap = document.createElement("div");
    wrap.setAttribute("style", "transform: matrix(0.5, 0, 0, 0.5, 0, 0);color:rgb(0, 0, 0);background-color:rgb(255, 255, 255);opacity:1");
    const section = document.createElement("section");
    section.setAttribute("style", "width:100px;color:rgb(0, 0, 0);background-color:rgb(255, 255, 255);opacity:1");
    const heading = document.createElement("h5");
    heading.setAttribute("style", "text-transform:uppercase;font-size:20px;color:rgb(0, 0, 0);background-color:rgb(255, 255, 255);opacity:1");
    heading.textContent = "aß";
    section.append(heading);
    wrap.append(section);
    document.body.append(wrap);
    mockLayout(new Map<Element, DOMRect>([
      [wrap, domRect(0, 0, 100, 100)],
      [section, domRect(0, 0, 100, 100)],
      [heading, domRect(0, 0, 100, 20)],
    ]));
    const { pagine } = measureSheets([wrap]);
    const texts = pagine[0]!.pezzi.filter((item) => item.tipo === "testo");
    expect(texts).toHaveLength(1);
    expect(texts[0]).toMatchObject({ testo: "ASS", posizioni: [0, 10, 15], corpo: 10 });
  });

  it("esclude un SVG fuori dal ritaglio overflow:hidden e tiene quello dentro", () => {
    const sheet = document.createElement("section");
    sheet.setAttribute("style", "color:rgb(0, 0, 0);background-color:rgb(255, 255, 255);opacity:1");
    const clip = document.createElement("div");
    clip.setAttribute("style", "overflow:hidden;color:rgb(0, 0, 0);background-color:rgb(255, 255, 255);opacity:1");
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("width", "10");
    svg.setAttribute("height", "10");
    svg.setAttribute("style", "opacity:1");
    clip.append(svg);
    sheet.append(clip);
    document.body.append(sheet);
    const boxes = new Map<Element, DOMRect>([
      [sheet, domRect(0, 0, 100, 100)],
      [clip, domRect(0, 0, 100, 100)],
      [svg, domRect(0, -50, 10, -40)],
    ]);
    mockLayout(boxes);
    const outside = measureSheets([sheet]).pagine[0]!.pezzi.filter((item) => item.tipo === "vettore");
    expect(outside).toHaveLength(0);
    boxes.set(svg, domRect(0, 10, 10, 20));
    const inside = measureSheets([sheet]).pagine[0]!.pezzi.filter((item) => item.tipo === "vettore");
    expect(inside).toHaveLength(1);
  });

  it("conserva la pittura della radice SVG e toglie lo stile di impaginazione", () => {
    const sheet = document.createElement("section");
    sheet.setAttribute("style", "color:rgb(0, 0, 0);background-color:rgb(255, 255, 255);opacity:1");
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("width", "10");
    svg.setAttribute("height", "10");
    svg.setAttribute("style", "opacity:0.5;margin:4px");
    sheet.append(svg);
    document.body.append(sheet);
    mockLayout(new Map<Element, DOMRect>([
      [sheet, domRect(0, 0, 100, 100)],
      [svg, domRect(0, 10, 10, 20)],
    ]));
    const vectors = measureSheets([sheet]).pagine[0]!.pezzi.filter((item) => item.tipo === "vettore");
    expect(vectors).toHaveLength(1);
    expect(vectors[0]!.svg).toContain("opacity");
    expect(vectors[0]!.svg).toContain("0.5");
    expect(vectors[0]!.svg).not.toContain("margin");
  });
});

describe("ColorReader", () => {
  let contextSpy: { mockRestore(): void } | null = null;

  afterEach(() => {
    contextSpy?.mockRestore();
    contextSpy = null;
  });

  it("non divide i canali per l'alfa e azzera fillStyle prima di un valore ignoto", () => {
    const palette: Record<string, [number, number, number, number]> = {
      "rgba(0, 0, 0, 0)": [0, 0, 0, 0],
      "oklch(0.6 0.1 200 / 0.5)": [100, 150, 200, 128],
    };
    let current = "rgba(0, 0, 0, 0)";
    const ctx = {
      clearRect() {},
      fillRect() {},
      get fillStyle() {
        return current;
      },
      set fillStyle(next: string) {
        if (next in palette) current = next;
      },
      getImageData() {
        return { data: new Uint8ClampedArray(palette[current]!) };
      },
    };
    contextSpy = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
    const reader = new ColorReader();
    expect(reader.read("oklch(0.6 0.1 200 / 0.5)")).toEqual([100, 150, 200, 0.5]);
    expect(reader.read("context-stroke")).toEqual([0, 0, 0, 0]);
  });
});
