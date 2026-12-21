import { describe, expect, it } from "vitest";
import fixture from "../../../__fixtures__/docx-display.json";
import { MAX_DISPLAY_DEPTH, isPageDisplay } from "./display";

/** Una pagina con una voce di ogni tipo, gruppi annidati compresi. */
function everyKind(): Record<string, unknown> {
  return {
    w: 595.3,
    h: 841.9,
    skip: 2,
    d: [
      { k: "g", fi: 3, f: "Source Sans 3", w: 700, i: true, z: 11, c: "#112233", a: 1, cl: [[10, 20, "C"], [16, 20, "fi"]], sb: true, xs: 0.9 },
      { k: "o", p: "M0,0 L10.5,-700 Q3,4 5,6 Z", r: [0, -700, 10.5, 706], m: [0.011, 0, 0, 0.011, 30, 40], z: 11, c: "#000000", a: 1 },
      { k: "f", r: [0, 0, 10, 10], c: "#ffffff", a: 0.5 },
      { k: "l", p: [0, 0, 100, 0], w: 0.5, c: "#000000", a: 1 },
      { k: "i", p: [[1, 1], [2, 3]], w: 1.4, c: "#ff0000", a: 1 },
      { k: "m", r: [10, 10, 50, 40], m: "word/media/image1.png" },
      { k: "p", s: [[0, 1, 1], [1, 9, 1], [2, 9, 5, 5, 9, 1, 5], [3]], fl: { c: "#ffffff", a: 1 }, sc: "#000000", w: 0.75, ds: [3, 1], cp: "butt" },
      { k: "p", s: [[0, 0, 0], [1, 4, 4]], fl: { l: [0, 0, 4, 0], t: [[0, "#000000", 1], [1, "#ffffff", 0.5]] } },
      { k: "p", s: [], fl: { r: [2, 2, 3], t: [[0, "#000000", 1]] } },
      {
        k: "t",
        m: [0, 1, -1, 0, 300, 100],
        d: [{ k: "x", r: [0, 0, 20, 20], d: [{ k: "f", r: [0, 0, 5, 5], c: "#00ff00", a: 1 }] }],
      },
    ],
  };
}

function withItem(item: unknown): Record<string, unknown> {
  return { ...everyKind(), d: [item] };
}

describe("la lista di disegno del ponte dei documenti", () => {
  it("accetta la prima pagina che il ponte scrive per il corpus", () => {
    const page: unknown = fixture;
    expect(isPageDisplay(page)).toBe(true);
    if (!isPageDisplay(page)) return;
    expect(new Set(page.d.map((item) => item.k))).toEqual(new Set(["g", "l"]));
    expect(page.skip).toBe(0);
  });

  it("accetta ogni tipo di voce, anche dentro gruppi trasformati e ritagliati", () => {
    expect(isPageDisplay(everyKind())).toBe(true);
  });

  it.each([
    ["un tipo che non conosce", { k: "z", r: [0, 0, 1, 1] }],
    ["un colore che non è #rrggbb", { k: "f", r: [0, 0, 1, 1], c: "red", a: 1 }],
    ["un'opacità fuori da 0–1", { k: "f", r: [0, 0, 1, 1], c: "#000000", a: 2 }],
    ["una misura che serde scrive null (NaN)", { k: "l", p: [0, null, 1, 1], w: 1, c: "#000000", a: 1 }],
    ["una lettera senza il testo", { k: "g", fi: 0, f: "X", w: 400, i: false, z: 11, c: "#000000", a: 1, cl: [[1, 2]] }],
    ["una lettera senza il numero della faccia", { k: "g", f: "X", w: 400, i: false, z: 11, c: "#000000", a: 1, cl: [] }],
    ["un numero di faccia negativo", { k: "g", fi: -1, f: "X", w: 400, i: false, z: 11, c: "#000000", a: 1, cl: [] }],
    ["un grassetto finto falso invece che assente", { k: "g", fi: 0, f: "X", w: 400, i: false, z: 11, c: "#000000", a: 1, cl: [], sb: false }],
    ["un contorno che non è un tracciato", { k: "o", p: "url(x)", r: [0, 0, 1, 1], m: [1, 0, 0, 1, 0, 0], z: 11, c: "#000000", a: 1 }],
    ["una matrice corta", { k: "t", m: [1, 0, 0, 1], d: [] }],
    ["un'immagine senza la parte", { k: "m", r: [0, 0, 1, 1] }],
    ["un pezzo di tracciato con i numeri sbagliati", { k: "p", s: [[1, 2]] }],
    ["un comando di tracciato che non esiste", { k: "p", s: [[4, 1, 2]] }],
    ["un bordo senza larghezza", { k: "p", s: [], sc: "#000000" }],
    ["una sfumatura senza tappe", { k: "p", s: [], fl: { l: [0, 0, 1, 1], t: [] } }],
    ["una punta del bordo che Canvas2D non conosce", { k: "p", s: [], sc: "#000000", w: 1, cp: "flat" }],
  ])("rifiuta %s", (_name, item) => {
    expect(isPageDisplay(withItem(item))).toBe(false);
  });

  it("rifiuta una pagina senza misure o con skip negativo", () => {
    expect(isPageDisplay({ ...everyKind(), w: "595" })).toBe(false);
    expect(isPageDisplay({ ...everyKind(), skip: -1 })).toBe(false);
    expect(isPageDisplay({ ...everyKind(), d: undefined })).toBe(false);
    expect(isPageDisplay(null)).toBe(false);
  });

  it("si ferma su gruppi annidati oltre il limite invece di scendere senza fine", () => {
    const nest = (depth: number): unknown =>
      depth === 0 ? { k: "f", r: [0, 0, 1, 1], c: "#000000", a: 1 } : { k: "x", r: [0, 0, 1, 1], d: [nest(depth - 1)] };
    expect(isPageDisplay(withItem(nest(MAX_DISPLAY_DEPTH)))).toBe(true);
    expect(isPageDisplay(withItem(nest(MAX_DISPLAY_DEPTH + 1)))).toBe(false);
  });
});
