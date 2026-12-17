import { describe, expect, it, vi } from "vitest";
import fixture from "../../../__fixtures__/docx-display.json";
import { isPageDisplay, type DisplayGlyphs, type PageDisplay } from "../engine/display";
import { createFakeCanvas, fakePath } from "./fake-canvas";
import { glyphFont, SYNTH_BOLD_STROKE, SYNTH_ITALIC_SKEW } from "./glyphs";
import type { ImageState } from "./images";
import { createInkPainter } from "./ink";
import { paintPage, type PaintEnv } from "./paint";

const CARLITO = "fub-doc-carlito";

function env(images: Record<string, ImageState> = {}): PaintEnv {
  return {
    faceName: (family, bold, italic) => (family === "Carlito" && !bold && !italic ? CARLITO : null),
    image: (part) => images[part] ?? { kind: "pending" },
    ink: createInkPainter({ path: fakePath }),
    imageNotShown: "Immagine non mostrata",
  };
}

const glyphs = (over: Partial<DisplayGlyphs> = {}): DisplayGlyphs => ({
  k: "g",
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
    // Il nome registrato chiede i descrittori con cui è registrato.
    expect(glyphFont(glyphs({ w: 650 }), (_f, bold) => (bold ? "fub-doc-b" : null))).toBe('normal 700 11px "fub-doc-b"');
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
  it("con un ritaglio dipinge solo le voci che lo toccano; i tratti pieni dello stesso colore insieme", () => {
    const combine = vi.fn((parts: readonly Path2D[]) => fakePath(`run${parts.length}`));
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
    paintPage(canvas.ctx, page, { ...base, ink: createInkPainter({ path: fakePath, combine }) }, [0, 0, 256, 256]);
    expect(canvas.only("fillRect", "fillText", "fill")).toEqual(["fillRect(0,0,10,10)", 'fillText("Su",20,30)', "fill(path)", "fill(path)", "fill(path)"]);
    expect(combine).toHaveBeenCalledTimes(1);
    expect(canvas.only("fillStyle")).toEqual(['fillStyle="#000001"', 'fillStyle="#112233"', 'fillStyle="#0000ff"', 'fillStyle="#ff0000"', 'fillStyle="#ff0000"']);
  });
});
