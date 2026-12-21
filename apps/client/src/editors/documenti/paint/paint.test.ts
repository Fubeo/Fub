import { describe, expect, it } from "vitest";
import fixture from "../../../__fixtures__/docx-display.json";
import { isPageDisplay, type DisplayGlyphs, type PageDisplay } from "../engine/display";
import { createFakeCanvas, fakePath } from "./fake-canvas";
import { glyphFont, SYNTH_BOLD_STROKE, SYNTH_ITALIC_SKEW } from "./glyphs";
import type { ImageState } from "./images";
import { createInkPainter } from "./ink";
import { paintPage, type PaintEnv } from "./paint";
import { adapter } from "../../../theme/adapt";

const CARLITO = "fub-doc-carlito";

function env(images: Record<string, ImageState> = {}): PaintEnv {
  return {
    faceName: (item) => (item.fi === 1 ? CARLITO : null),
    image: (part) => images[part] ?? { kind: "pending" },
    ink: createInkPainter({ path: fakePath }),
    imageNotShown: "Immagine non mostrata",
  };
}

const glyphs = (over: Partial<DisplayGlyphs> = {}): DisplayGlyphs => ({
  k: "g",
  fi: 1,
  f: "Carlito",
  w: 400,
  i: false,
  z: 11,
  c: "#112233",
  a: 1,
  cl: [
    [10, 20, "C"],
    [16, 20, "i"],
    [19, 20, " "],
    [22, 20, "a"],
  ],
  ...over,
});

describe("il pittore delle pagine (T19)", () => {
  it("l'intestazione è sbiadita mentre si scrive il testo, e il testo mentre si scrive lei", () => {
    const page: PageDisplay = { w: 595, h: 842, skip: 0, hf: 1, d: [{ k: "f", r: [1, 1, 5, 5], c: "#000000", a: 1 }, { k: "f", r: [2, 2, 5, 5], c: "#000000", a: 0.5 }] };
    const seen = (writing?: "body" | "header") => {
      const alphas: number[] = [];
      const ctx = { save() {}, restore() {}, beginPath() {}, rect() {}, clip() {}, setTransform() {}, fillRect(this: { globalAlpha: number }) { alphas.push(this.globalAlpha); }, globalAlpha: 1 } as unknown as CanvasRenderingContext2D;
      paintPage(ctx, page, { ...env(), ...(writing ? { writing } : {}) });
      return alphas.slice(-2);
    };
    expect(seen()).toEqual([0.55, 0.5]);
    expect(seen("header")).toEqual([1, 0.21]);
  });

  it("ogni voce della lista va nella sua chiamata, nell'ordine della lista", () => {
    const page: PageDisplay = {
      w: 595,
      h: 842,
      skip: 0,
      d: [
        { k: "f", r: [1, 2, 3, 4], c: "#ffeeaa", a: 0.5 },
        { k: "l", p: [5, 6, 7, 8], w: 0.75, c: "#000000", a: 1 },
        glyphs({ cl: [[30, 40, "Ok"]] }),
        { k: "m", r: [50, 60, 70, 80], m: "word/media/pronta.png" },
        { k: "i", p: [[1, 1], [9, 9]], w: 2, c: "#0000ff", a: 1 },
        { k: "t", m: [0, -1, 1, 0, 100, 200], d: [{ k: "f", r: [0, 0, 1, 1], c: "#000000", a: 1 }] },
        { k: "x", r: [0, 0, 300, 300], d: [{ k: "l", p: [0, 0, 1, 1], w: 1, c: "#ff0000", a: 1 }] },
      ],
    };
    const image = {} as CanvasImageSource;
    const canvas = createFakeCanvas();
    paintPage(canvas.ctx, page, env({ "word/media/pronta.png": { kind: "ready", image } }));
    expect(canvas.only("fillRect", "moveTo", "lineTo", "stroke", "fillText", "drawImage", "fill", "save", "transform", "rect", "clip", "restore")).toEqual([
      "save()",
      "fillRect(1,2,3,4)",
      "moveTo(5,6)",
      "lineTo(7,8)",
      "stroke()",
      "fillText(\"Ok\",30,40)",
      "drawImage([object Object],50,60,70,80)",
      "fill(path)",
      "save()",
      "transform(0,-1,1,0,100,200)",
      "fillRect(0,0,1,1)",
      "restore()",
      "save()",
      "rect(0,0,300,300)",
      "clip()",
      "moveTo(0,0)",
      "lineTo(1,1)",
      "stroke()",
      "restore()",
      "restore()",
    ]);
    // Colore e opacità della voce, scritti prima di dipingerla.
    const fill = canvas.calls.indexOf("fillRect(1,2,3,4)");
    expect(canvas.calls.slice(0, fill)).toEqual(expect.arrayContaining(["globalAlpha=0.5", "fillStyle=\"#ffeeaa\""]));
  });

  it("le lettere: un fillText per gruppo al suo posto, gli spazi no, il carattere scritto una volta", () => {
    const canvas = createFakeCanvas();
    paintPage(canvas.ctx, { w: 100, h: 100, skip: 0, d: [glyphs(), glyphs({ cl: [[40, 20, "b"]] })] }, env());
    expect(canvas.only("fillText")).toEqual(["fillText(\"C\",10,20)", "fillText(\"i\",16,20)", "fillText(\"a\",22,20)", "fillText(\"b\",40,20)"]);
    expect(canvas.only("font")).toEqual([`font="normal 400 11px \\"${CARLITO}\\""`]);
  });

  it("un carattere che la finestra non ha si scrive col suo nome e il ripiego, senza aspettare", () => {
    const item = glyphs({ f: 'Aptos "Display"\\', w: 350, i: true });
    expect(glyphFont(item, () => null)).toBe('italic 350 11px "Aptos Display", sans-serif');
    expect(glyphFont(glyphs({ f: "\u0001" }), () => null)).toBe("normal 400 11px sans-serif");
    // Il nome registrato chiede il peso e lo stile con cui è registrato, quelli della faccia.
    expect(glyphFont(glyphs({ fi: 4, w: 650, i: true }), (item) => (item.fi === 4 ? "fub-doc-b" : null))).toBe('italic 650 11px "fub-doc-b"');
  });

  it("grassetto e corsivo finti e la scala: dalla penna della lettera, sulla linea di base", () => {
    const canvas = createFakeCanvas();
    paintPage(canvas.ctx, { w: 100, h: 100, skip: 0, d: [glyphs({ sb: true, si: true, xs: 0.8, cl: [[10, 20, "x"]] })] }, env());
    expect(canvas.only("transform", "fillText", "strokeText", "lineWidth")).toEqual([
      `lineWidth=${Math.round(11 * SYNTH_BOLD_STROKE * 1000) / 1000}`,
      `transform(0.8,0,${SYNTH_ITALIC_SKEW},1,10,20)`,
      "fillText(\"x\",0,0)",
      "strokeText(\"x\",0,0)",
    ]);
  });

  it("una lettera data come contorno: riempita dove la mette la matrice, il grassetto finto la ripassa", () => {
    const canvas = createFakeCanvas();
    const sum = { k: "o", p: "M0,0 L1,1 Z", r: [0, 0, 1, 1], m: [0.01, 0, 0, 0.01, 100, 50], z: 10, c: "#112233", a: 1 } as const;
    paintPage(canvas.ctx, { w: 595, h: 842, skip: 0, d: [sum, { ...sum, sb: true }] }, { ...env(), path: fakePath });
    expect(canvas.only("transform", "fill", "lineWidth", "stroke").filter((call) => !call.startsWith("strokeStyle"))).toEqual([
      "transform(0.01,0,0,0.01,100,50)",
      "fill(path)",
      "transform(0.01,0,0,0.01,100,50)",
      "fill(path)",
      "lineWidth=30",
      "stroke(path)",
    ]);
    expect(canvas.calls).toContain('fillStyle="#112233"');
  });

  it("un'immagine in attesa non si dipinge; una rotta lascia la cornice con la scritta", () => {
    const canvas = createFakeCanvas();
    const page: PageDisplay = {
      w: 100,
      h: 100,
      skip: 0,
      d: [
        { k: "m", r: [0, 0, 10, 10], m: "attesa.png" },
        { k: "m", r: [10, 10, 120, 60], m: "rotta.emf" },
        { k: "m", r: [0, 0, 20, 8], m: "piccola.emf" },
      ],
    };
    paintPage(canvas.ctx, page, env({ "rotta.emf": { kind: "broken" }, "piccola.emf": { kind: "broken" } }));
    expect(canvas.only("drawImage")).toEqual([]);
    expect(canvas.only("fillRect", "strokeRect", "fillText")).toEqual([
      "fillRect(10,10,120,60)",
      "strokeRect(10.375,10.375,119.25,59.25)",
      "fillText(\"Immagine non mostrata\",70,43,112)",
      // Troppo piccola per la scritta: solo la cornice.
      "fillRect(0,0,20,8)",
      "strokeRect(0.375,0.375,19.25,7.25)",
    ]);
  });

  it("la prima pagina vera del ponte si dipinge intera: ogni gruppo che si vede, ogni linea", () => {
    expect(isPageDisplay(fixture)).toBe(true);
    const page = fixture as unknown as PageDisplay;
    const canvas = createFakeCanvas();
    paintPage(canvas.ctx, page, env());
    const clusters = page.d.flatMap((item) => (item.k === "g" ? item.cl.filter(([, , text]) => text.trim() !== "") : []));
    const lines = page.d.filter((item) => item.k === "l").length;
    expect(canvas.only("fillText")).toHaveLength(clusters.length);
    expect(canvas.only("stroke")).toHaveLength(lines);
    expect(canvas.only("save")).toHaveLength(1);
    expect(canvas.only("restore")).toHaveLength(1);
  });
  it("con un ritaglio dipinge solo le voci che lo toccano", () => {
    const base = env();
    const canvas = createFakeCanvas();
    const page: PageDisplay = {
      w: 595,
      h: 842,
      skip: 0,
      d: [
        { k: "f", r: [0, 0, 10, 10], c: "#000001", a: 1 },
        { k: "f", r: [500, 700, 10, 10], c: "#000002", a: 1 },
        glyphs({ cl: [[20, 30, "Su"]] }),
        glyphs({ cl: [[20, 800, "Giù"]] }),
        { k: "i", p: [[1, 1], [2, 2]], w: 1, c: "#0000ff", a: 1 },
        { k: "i", p: [[3, 3], [4, 4]], w: 1, c: "#0000ff", a: 1 },
        { k: "i", p: [[5, 5], [6, 6]], w: 1, c: "#ff0000", a: 1 },
        { k: "i", p: [[7, 7], [8, 8]], w: 1, c: "#ff0000", a: 0.4 },
        { k: "i", p: [[500, 800], [510, 810]], w: 1, c: "#00ff00", a: 1 },
      ],
    };
    paintPage(canvas.ctx, page, base, [0, 0, 256, 256]);
    expect(canvas.only("fillRect", "fillText", "fill")).toEqual(["fillRect(0,0,10,10)", 'fillText("Su",20,30)', "fill(path)", "fill(path)", "fill(path)", "fill(path)"]);
    expect(canvas.only("fillStyle")).toEqual(['fillStyle="#000001"', 'fillStyle="#112233"', 'fillStyle="#0000ff"', 'fillStyle="#0000ff"', 'fillStyle="#ff0000"', 'fillStyle="#ff0000"']);
  });
});

describe("i tracciati: forme, caselle di testo, grafici", () => {
  const page = (d: PageDisplay["d"]): PageDisplay => ({ w: 595, h: 842, skip: 0, d });

  it("si riempiono e poi si bordano, col tratteggio e la punta, senza lasciarli alla voce dopo", () => {
    const canvas = createFakeCanvas();
    paintPage(
      canvas.ctx,
      page([
        { k: "p", s: [[0, 10, 20], [1, 110, 20], [2, 110, 40, 110, 50, 110, 70], [3]], fl: { c: "#ffffff", a: 0.5 }, sc: "#000000", w: 0.75, ds: [3, 1], cp: "round" },
        { k: "l", p: [0, 0, 1, 1], w: 1, c: "#000000", a: 1 },
      ]),
      env(),
    );
    expect(canvas.only("save", "beginPath", "moveTo", "lineTo", "bezierCurveTo", "closePath", "fill", "setLineDash", "stroke", "restore")).toEqual([
      "save()",
      "save()",
      "beginPath()",
      "moveTo(10,20)",
      "lineTo(110,20)",
      "bezierCurveTo(110,40,110,50,110,70)",
      "closePath()",
      "fill()",
      "setLineDash([3,1])",
      "stroke()",
      "restore()",
      "beginPath()",
      "moveTo(0,0)",
      "lineTo(1,1)",
      "stroke()",
      "restore()",
    ]);
    const fill = canvas.calls.indexOf("fill()");
    expect(canvas.calls.slice(0, fill)).toEqual(expect.arrayContaining(["globalAlpha=0.5", "fillStyle=\"#ffffff\""]));
    expect(canvas.calls.slice(fill)).toEqual(expect.arrayContaining(["strokeStyle=\"#000000\"", "lineWidth=0.75", "lineCap=\"round\""]));
  });

  it("senza riempimento non riempie, senza bordo non borda", () => {
    const canvas = createFakeCanvas();
    paintPage(canvas.ctx, page([{ k: "p", s: [[0, 0, 0], [1, 5, 5]] }, { k: "p", s: [[0, 0, 0], [1, 5, 5]], sc: "#000000", w: 0 }]), env());
    expect(canvas.only("fill", "stroke")).toEqual([]);
  });

  it("di notte il fondo va come i fondi e il bordo come il testo grande", () => {
    const night = adapter({ bg: "#1c211e", ink: "#e6ebe7" });
    const canvas = createFakeCanvas();
    paintPage(canvas.ctx, page([{ k: "p", s: [[0, 0, 0], [1, 5, 5], [3]], fl: { c: "#ffffff", a: 1 }, sc: "#000000", w: 1 }]), { ...env(), tone: night });
    expect(canvas.calls).toEqual(expect.arrayContaining([`fillStyle="${night.color("#ffffff", "fill")}"`, `strokeStyle="${night.color("#000000", "large")}"`]));
  });
});

describe("la notte sulla carta adattata (T28)", () => {
  const night = adapter({ bg: "#1c211e", ink: "#e6ebe7" });
  const page = (d: PageDisplay["d"]): PageDisplay => ({ w: 595, h: 842, skip: 0, d });
  const styles = (calls: readonly string[], prop: string): string[] =>
    calls.filter((call) => call.startsWith(`${prop}=`)).map((call) => JSON.parse(call.slice(prop.length + 1)) as string);

  it("il testo scuro del file si schiarisce col suo contrasto; senza tono resta il suo", () => {
    const day = createFakeCanvas();
    paintPage(day.ctx, page([glyphs({ c: "#112233" })]), env());
    expect(styles(day.calls, "fillStyle")).toEqual(["#112233"]);
    const dark = createFakeCanvas();
    paintPage(dark.ctx, page([glyphs({ c: "#112233" })]), { ...env(), tone: night });
    expect(styles(dark.calls, "fillStyle")).toEqual([night.color("#112233", "text")]);
    expect(night.color("#112233", "text")).not.toBe("#112233");
  });

  it("il grassetto e il corpo grande si misurano come testo grande; anche il filo del grassetto finto", () => {
    const dark = createFakeCanvas();
    paintPage(dark.ctx, page([glyphs({ c: "#3a5f8a", z: 20 }), glyphs({ c: "#3a5f8a", z: 14, w: 700 }), glyphs({ c: "#3a5f8a", z: 11, sb: true })]), { ...env(), tone: night });
    const large = night.color("#3a5f8a", "large");
    expect(styles(dark.calls, "fillStyle")).toEqual([large, large, night.color("#3a5f8a", "text")]);
    expect(styles(dark.calls, "strokeStyle")).toEqual([night.color("#3a5f8a", "text")]);
  });

  it("i fondi vanno come fondi, le righe come testo grande; la cornice di un'immagine resta carta", () => {
    const dark = createFakeCanvas();
    paintPage(
      dark.ctx,
      page([
        { k: "f", r: [1, 2, 3, 4], c: "#ffeeaa", a: 1 },
        { k: "l", p: [5, 6, 7, 8], w: 1, c: "#000000", a: 1 },
        { k: "m", r: [50, 60, 70, 80], m: "rotta.png" },
      ]),
      { ...env({ "rotta.png": { kind: "broken" } }), tone: night },
    );
    expect(styles(dark.calls, "fillStyle")).toEqual([night.color("#ffeeaa", "fill"), "#f3f3f1", "#5f5f5b"]);
    expect(styles(dark.calls, "strokeStyle")).toEqual([night.color("#000000", "large"), "#9a9a96"]);
  });
});
