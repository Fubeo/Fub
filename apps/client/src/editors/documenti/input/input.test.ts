import { describe, expect, it } from "vitest";
import type { PageDisplay } from "../engine/display";
import type { DocPos, DocSelection } from "../engine/protocol";
import { DX_GAP } from "../attrs";
import { countClick, headerZoneAt, pointAt, visiblePages } from "../geometry";
import { pageLines } from "./a11y";
import { copyResult } from "./clipboard";
import { inputAction, keyAction, type KeyLike } from "./keys";
import { comparePos, contains, isCollapsed, ordered } from "./selection";

const key = (k: string, mods: Partial<KeyLike> = {}): KeyLike => ({ key: k, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...mods });
const at = (off: number, path: number[] = [0], story: DocPos["story"] = "body"): DocPos => ({ story, path, off });
const sel = (a: DocPos, f: DocPos): DocSelection => ({ anchor: a, focus: f });

describe("i tasti del documento (T24)", () => {
  it("le lettere speciali scrivono, le frecce muovono, col Maiuscolo estendono, col Ctrl saltano", () => {
    expect(keyAction(key("Enter"), false, 500)).toEqual({ kind: "cmd", command: "text.newParagraph", edit: true });
    expect(keyAction(key("Enter", { shiftKey: true }), false, 500)).toMatchObject({ command: "text.lineBreak" });
    expect(keyAction(key("Backspace", { ctrlKey: true }), false, 500)).toMatchObject({ command: "text.deleteWordBack", edit: true });
    // Maiusc+Tab senza nome, come lo passa WebKitGTK.
    expect(keyAction(key("Unidentified", { code: "Tab", shiftKey: true }), false, 500)).toMatchObject({ command: "text.backTab" });
    expect(keyAction(key("ArrowLeft"), false, 500)).toEqual({ kind: "cmd", command: "caret.left", params: { extend: false }, edit: false });
    expect(keyAction(key("ArrowRight", { shiftKey: true, ctrlKey: true }), false, 500)).toMatchObject({ command: "caret.wordRight", params: { extend: true } });
    expect(keyAction(key("End", { metaKey: true }), false, 500)).toMatchObject({ command: "caret.docEnd" });
    expect(keyAction(key("a", { ctrlKey: true }), false, 500)).toMatchObject({ command: "select.all", edit: false });
  });

  it("Annulla e Ripeti: Ctrl+Z, Ctrl+Y e Ctrl+Maiuscolo+Z", () => {
    expect(keyAction(key("z", { ctrlKey: true }), false, 500)).toEqual({ kind: "undo", step: -1 });
    expect(keyAction(key("Z", { ctrlKey: true, shiftKey: true }), false, 500)).toEqual({ kind: "undo", step: 1 });
    expect(keyAction(key("y", { metaKey: true }), true, 500)).toEqual({ kind: "undo", step: 1 });
  });

  it("le lettere e le scorciatoie degli altri restano fuori", () => {
    expect(keyAction(key("x"), false, 500)).toBeNull();
    expect(keyAction(key("b", { ctrlKey: true }), false, 500)).toBeNull();
    expect(keyAction(key("ArrowLeft", { altKey: true }), false, 500)).toBeNull();
    // Ctrl Alt M commenta; sul Mac ⌥M scrive un altro segno, e vale il tasto.
    expect(keyAction(key("m", { ctrlKey: true, altKey: true }), false, 500)).toEqual({ kind: "comment" });
    expect(keyAction(key("µ", { metaKey: true, altKey: true, code: "KeyM" }), false, 500)).toEqual({ kind: "comment" });
    expect(keyAction(key("m", { altKey: true }), false, 500)).toBeNull();
  });

  it("in Lettura le frecce e lo spazio scorrono, Inizio e Fine vanno ai capi, Invio non scrive", () => {
    expect(keyAction(key("ArrowDown"), true, 500)).toEqual({ kind: "scroll", by: 48 });
    expect(keyAction(key(" ", { shiftKey: true }), true, 500)).toEqual({ kind: "scroll", by: -500 });
    expect(keyAction(key("PageDown"), true, 500)).toEqual({ kind: "scroll", by: 500 });
    expect(keyAction(key("Home"), true, 500)).toEqual({ kind: "scroll", to: "start" });
    expect(keyAction(key("Enter"), true, 500)).toBeNull();
  });

  it("le intenzioni: il testo scritto o dettato, gli a capo, le cancellazioni; la composizione resta al browser", () => {
    expect(inputAction("insertText", "ciao")).toEqual({ kind: "cmd", command: "text.insert", params: { text: "ciao" }, edit: true });
    expect(inputAction("insertReplacementText", "a\r\nb")).toMatchObject({ params: { text: "a\nb" } });
    expect(inputAction("insertText", "")).toBeNull();
    expect(inputAction("insertCompositionText", "か")).toBeUndefined();
    expect(inputAction("deleteWordBackward", null)).toMatchObject({ command: "text.deleteWordBack" });
    expect(inputAction("deleteContentForward", null)).toMatchObject({ command: "text.delete" });
    expect(inputAction("historyUndo", null)).toEqual({ kind: "undo", step: -1 });
    expect(inputAction("insertFromPaste", "x")).toBeNull();
  });
});

describe("le zone dell'intestazione e del piè di pagina (T25)", () => {
  const view = (header: readonly [number, number], body: readonly [number, number]) => ({
    u: 1, tops: [0], widths: [595], heights: [842],
    pages: [{ widthPt: 595, heightPt: 842, section: 0, margins: [72, 72, 72, 72] as const, body, header: { story: null, y: header }, footer: { story: 3, y: [790, 806] as const } }],
  });
  const zone = (v: ReturnType<typeof view>, y: number) => headerZoneAt(v, { page: 0, x: 300, y });

  it("va da poco sopra la riga fino al testo, e il testo resta fuori", () => {
    const v = view([36, 50], [72, 770]);
    expect([10, 30, 66, 70, 400].map((y) => zone(v, y))).toEqual([null, "hdr", "hdr", null, null]);
    expect([772, 776, 815, 830].map((y) => zone(v, y))).toEqual([null, "ftr", "ftr", null]);
  });

  it("un'intestazione più alta del suo margine vale fino alla sua fine", () => {
    expect(zone(view([36, 120], [121, 770]), 123)).toBe("hdr");
    expect(headerZoneAt({ u: 1, tops: [0], widths: [595], heights: [842] }, { page: 0, x: 0, y: 40 })).toBeNull();
  });
});

describe("la selezione vista dal client (T24)", () => {
  it("ordina per cammino e poi per scarto; fra storie diverse non c'è ordine", () => {
    expect(comparePos(at(3), at(5))).toBeLessThan(0);
    expect(comparePos(at(9, [0]), at(0, [1]))).toBeLessThan(0);
    expect(comparePos(at(0, [1]), at(0, [1, 0]))).toBeLessThan(0);
    expect(comparePos(at(2, [0], { part: 1 }), at(2, [0], { part: 1 }))).toBe(0);
    expect(comparePos(at(0), at(0, [0], { part: 1 }))).toBeNull();
  });

  it("un cursore non contiene niente; una scelta all'indietro contiene i suoi estremi", () => {
    expect(isCollapsed(null)).toBe(true);
    expect(isCollapsed(sel(at(4), at(4)))).toBe(true);
    expect(contains(sel(at(4), at(4)), at(4))).toBe(false);
    const back = sel(at(8), at(2));
    expect(contains(back, at(2))).toBe(true);
    expect(contains(back, at(8))).toBe(true);
    expect(contains(back, at(9))).toBe(false);
    expect(ordered(back)).toEqual([at(2), at(8)]);
  });
});

describe("il puntatore sulla carta (T24)", () => {
  const view = { u: 1, tops: [0, 100 + DX_GAP], widths: [100, 100], heights: [100, 100] };

  it("a metà dello spazio fra due pagine si passa alla seguente", () => {
    expect(pointAt(view, 10, 50)).toEqual({ page: 0, x: 10, y: 50 });
    expect(pointAt(view, 10, 100 + DX_GAP / 2 - 1).page).toBe(0);
    expect(pointAt(view, 10, 100 + DX_GAP / 2 + 1)).toEqual({ page: 1, x: 10, y: DX_GAP / 2 + 1 - DX_GAP });
    expect(pointAt(view, 10, 999).page).toBe(1);
  });

  it("i clic si contano entro mezzo secondo, cinque px e lo stesso tasto", () => {
    const e = (t: number, x = 0, button = 0) => ({ timeStamp: t, clientX: x, clientY: 0, button });
    const one = countClick(null, e(0));
    const two = countClick(one, e(200, 3));
    expect([one.n, two.n, countClick(two, e(400)).n]).toEqual([1, 2, 3]);
    expect(countClick(two, e(800)).n).toBe(1);
    expect(countClick(one, e(100, 9)).n).toBe(1);
    expect(countClick(one, e(100, 0, 2)).n).toBe(1);
  });
});

describe("la copia per i lettori di schermo (T24)", () => {
  const glyphs = (text: string, x: number, y: number) => ({
    k: "g" as const, fi: 0, f: "Carlito", w: 400, i: false, z: 11, c: "#000", a: 1,
    cl: [...text].map((ch, i) => [x + i * 5, y, ch] as const),
  });

  it("le righe vanno dall'alto in basso e da sinistra a destra, anche dentro i gruppi trasformati", () => {
    const list: PageDisplay = {
      w: 595, h: 842, skip: 0,
      d: [
        glyphs("seconda", 72, 100),
        glyphs("mondo", 120, 84),
        { k: "t", m: [1, 0, 0, 1, 0, 50], d: [glyphs("in   un  gruppo", 72, 100)] },
        { k: "x", r: { x: 0, y: 0, w: 10, h: 10 }, d: [glyphs("Ciao ", 72, 84)] },
        glyphs("￼", 72, 200),
      ],
    } as unknown as PageDisplay;
    expect(pageLines(list)).toEqual(["Ciao mondo", "seconda", "in un gruppo"]);
  });

  it("le pagine in vista, con una di margine sopra e sotto", () => {
    const view = { u: 2, tops: [0, 110, 220, 330], widths: [100, 100, 100, 100], heights: [100, 100, 100, 100] };
    expect(visiblePages(view, 460, 100, 4)).toEqual([1, 2, 3]);
    expect(visiblePages(view, 0, 50, 4)).toEqual([0, 1]);
    expect(visiblePages(view, 5000, 50, 4)).toEqual([]);
  });
});

describe("gli appunti (T24)", () => {
  it("il testo senza gli oggetti, il vestito solo se il motore lo dà", () => {
    expect(copyResult({ text: "a￼b", html: "<p>ab</p>" })).toEqual({ text: "ab", html: "<p>ab</p>" });
    expect(copyResult({ text: "x", html: "" })).toEqual({ text: "x", html: null });
    expect(copyResult(null)).toEqual({ text: "", html: null });
  });
});
