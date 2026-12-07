// @vitest-environment happy-dom
//
// I commenti a margine della pagina: quali fumetti, dove stanno, il segno
// nello stretto, il commento acceso nei due versi, un segno rotto, e il
// documento che resta quello del file.
import { afterEach, describe, expect, it, vi } from "vitest";
import { EditorState } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import { RichEngine } from "./engine";
import { parseProjection, type Block, type CommentView } from "./projection";
import { anchorsOf } from "./comments";
import { CommentMargin, commentAt, commentMarginPlugin, marginMode, marginNotes, MARGIN_ROOM_PX, NOTE_STEP_PX, stackTops } from "./margin";

let engines: RichEngine[] = [];
let views: EditorView[] = [];
afterEach(() => {
  for (const engine of engines) engine.destroy();
  for (const view of views) view.destroy();
  engines = [];
  views = [];
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

const para = (c: unknown[]): Block => ({ t: "para", role: { kind: "body" }, c }) as Block;
const text = (x: string) => ({ t: "text", x });
const start = (id: number) => ({ t: "atom", k: `s${id}`, kind: "marker", comment: { id } });
const end = (id: number) => ({ t: "atom", k: `e${id}`, kind: "marker", comment: { id, end: true } });

const BEA: CommentView = { id: 1, k: "c1", by: "Bea Neri", at: "2026-10-18T12:00:00Z", text: "Qui serve una fonte." };
const LUCA: CommentView = { id: 2, k: "c2", by: "Luca Sala", at: "2026-10-19T09:30:00Z", text: "Il lago ha un nome." };
const REPLY: CommentView = { id: 3, k: "c3", by: "Bea Neri", at: "2026-10-19T10:00:00Z", parent: 2, text: "Lo aggiungo." };

/// Due paragrafi: il primo commentato da Bea, il secondo da Luca (con una
/// risposta di Bea).
const BLOCKS = [
  para([text("Il campo base sta "), start(1), text("nei pressi del lago"), end(1), text(".")]),
  para([text("Si parte all'alba "), start(2), text("dal rifugio"), end(2), text(" in tre.")]),
];
const COMMENTS = [BEA, LUCA, REPLY];

function engine(blocks: readonly Block[], comments: readonly CommentView[], width = 1400): { e: RichEngine; page: HTMLElement } {
  const page = document.createElement("div");
  page.className = "rich-page";
  // Nel DOM di prova la pagina non ha misure: le si danno.
  Object.defineProperty(page, "clientWidth", { configurable: true, value: width });
  document.body.append(page);
  const e = new RichEngine(page, { label: () => "documento", onChange: () => {}, onSelectionChange: () => {} });
  e.setDoc(JSON.stringify({ format: "fub-rich", version: 1, ...(comments.length > 0 ? { comments } : {}), blocks }));
  engines.push(e);
  return { e, page };
}

const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
const notes = (page: HTMLElement) => [...page.querySelectorAll<HTMLElement>(".rich-margin-note")];
const note = (page: HTMLElement, id: number) => page.querySelector<HTMLElement>(`.rich-margin-note[data-comment="${id}"]`)!;
const sign = (page: HTMLElement, id: number) => page.querySelector<HTMLButtonElement>(`.rich-margin-sign[data-comment="${id}"]`)!;

function at(e: RichEngine, needle: string): number {
  let found = -1;
  e.state.doc.descendants((node, pos) => {
    if (found < 0 && node.isText && node.text!.includes(needle)) found = pos + node.text!.indexOf(needle);
    return found < 0;
  });
  return found;
}

describe("i fumetti del documento", () => {
  it("uno per commento, nell'ordine del testo, con le risposte dentro", () => {
    const { e } = engine(BLOCKS, [LUCA, REPLY, BEA]);
    const read = marginNotes(e.state.doc);
    expect(read.map((each) => each.comment.id)).toEqual([1, 2]);
    expect(read[1]!.replies.map((reply) => reply.comment.id)).toEqual([3]);
    const anchors = anchorsOf(e.state.doc);
    expect(read[0]!.at).toBe(anchors.get(1)!.start);
    expect(e.state.doc.textBetween(read[0]!.range!.from, read[0]!.range!.to)).toBe("nei pressi del lago");
  });

  it("un segno rotto lascia il fumetto all'altro capo, e senza segni in fondo", () => {
    const blocks = [
      para([text("Solo l'inizio "), start(1), text("di un commento.")]),
      para([text("Solo la fine"), end(2), text(".")]),
    ];
    const lost: CommentView = { id: 4, by: "Ada", text: "Senza posto." };
    const { e } = engine(blocks, [lost, BEA, LUCA]);
    const read = marginNotes(e.state.doc);
    const anchors = anchorsOf(e.state.doc);
    expect(read.map((each) => [each.comment.id, each.at, each.range])).toEqual([
      [1, anchors.get(1)!.start, null],
      [2, anchors.get(2)!.end, null],
      [4, null, null],
    ]);
  });

  it("il commento sotto il cursore è il più interno", () => {
    const blocks = [para([text("a "), start(1), text("fuori "), start(2), text("dentro"), end(2), text(" ancora"), end(1)])];
    const { e } = engine(blocks, [BEA, LUCA]);
    expect(commentAt(e.state.doc, at(e, "fuori") + 1)).toBe(1);
    expect(commentAt(e.state.doc, at(e, "dentro") + 2)).toBe(2);
    expect(commentAt(e.state.doc, at(e, "a ") + 1)).toBeNull();
  });

  it("i fumetti che si toccano si spingono in basso", () => {
    expect(stackTops([{ top: 10, height: 50 }, { top: 30, height: 40 }, { top: 200, height: 20 }], 8)).toEqual([10, 68, 200]);
  });

  it("a lato solo se la pagina tiene la carta e il fumetto", () => {
    expect(marginMode(800 + MARGIN_ROOM_PX, 800)).toBe("side");
    expect(marginMode(800 + MARGIN_ROOM_PX - 1, 800)).toBe("sign");
  });
});

describe("il margine sulla pagina", () => {
  it("un file senza commenti non cambia, e il margine spento nemmeno", async () => {
    const plain = engine([para([text("Nessun commento.")])], []);
    plain.e.setCommentMargin(true);
    await frame();
    expect(plain.page.querySelector(".rich-margin")).toBeNull();
    expect(plain.page.hasAttribute("data-rich-margin")).toBe(false);

    const off = engine(BLOCKS, COMMENTS);
    await frame();
    expect(off.page.querySelector(".rich-margin")).toBeNull();
    expect(off.page.hasAttribute("data-rich-margin")).toBe(false);
  });

  it("acceso, dice chi, quando e che cosa; spento, sparisce", async () => {
    const { e, page } = engine(BLOCKS, COMMENTS);
    e.setCommentMargin(true);
    await frame();
    expect(page.dataset.richMargin).toBe("side");
    expect(page.querySelector(".rich-margin")!.getAttribute("aria-label")).toBe("Commenti a margine");
    expect(notes(page).map((each) => each.dataset.comment)).toEqual(["1", "2"]);
    const first = note(page, 1);
    expect(first.tabIndex).toBe(0);
    expect(first.getAttribute("aria-label")).toMatch(/^Commento di Bea Neri, /);
    expect(first.querySelector("strong")!.textContent).toBe("Bea Neri");
    expect(first.querySelector("time")!.getAttribute("datetime")).toBe(BEA.at);
    expect(first.querySelector(".rich-margin-text")!.textContent).toBe("Qui serve una fonte.");
    expect(note(page, 2).querySelector(".rich-margin-reply .rich-margin-text")!.textContent).toBe("Lo aggiungo.");
    // A lato i segni non si vedono.
    expect(sign(page, 1).hidden).toBe(true);

    e.setCommentMargin(false);
    await frame();
    expect(page.querySelector(".rich-margin")).toBeNull();
    expect(page.hasAttribute("data-rich-margin")).toBe(false);
  });

  it("il fumetto accende il suo testo, e il cursore nel testo accende il fumetto", async () => {
    const { e, page } = engine(BLOCKS, COMMENTS);
    e.setCommentMargin(true);
    await frame();
    note(page, 1).dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await frame();
    expect(note(page, 1).hasAttribute("data-active")).toBe(true);
    expect([...page.querySelectorAll(".rich-comment-on")].map((el) => el.textContent).join("")).toBe("nei pressi del lago");

    e.select(at(e, "rifugio") + 2);
    await frame();
    expect(note(page, 1).hasAttribute("data-active")).toBe(false);
    expect(note(page, 2).hasAttribute("data-active")).toBe(true);
    expect([...page.querySelectorAll(".rich-comment-on")].map((el) => el.textContent).join("")).toBe("dal rifugio");

    // Invio sul fumetto seleziona il testo commentato.
    note(page, 1).dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    const { from, to } = e.state.selection;
    expect(e.state.doc.textBetween(from, to)).toBe("nei pressi del lago");
  });

  it("nello stretto il fumetto è un segno che si apre e si richiude", async () => {
    const { e, page } = engine(BLOCKS, COMMENTS, 200);
    e.setCommentMargin(true);
    await frame();
    expect(page.dataset.richMargin).toBe("sign");
    expect(note(page, 1).hidden).toBe(true);
    const mark = sign(page, 1);
    expect(mark.hidden).toBe(false);
    expect(mark.getAttribute("aria-label")).toBe("Leggi il commento di Bea Neri");
    expect(mark.getAttribute("aria-expanded")).toBe("false");
    // Da tastiera (un clic senza puntatore) il fuoco va nel fumetto.
    mark.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 0 }));
    expect(note(page, 1).hidden).toBe(false);
    expect(mark.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(note(page, 1));
    expect(note(page, 2).hidden).toBe(true);
    // Esc lo chiude e riporta il fuoco al segno.
    note(page, 1).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(note(page, 1).hidden).toBe(true);
    expect(document.activeElement).toBe(sign(page, 1));
  });

  it("scrivere nel paragrafo commentato tiene i segni e i commenti del file", async () => {
    const { e, page } = engine(BLOCKS, COMMENTS);
    e.setCommentMargin(true);
    await frame();
    const before = parseProjection(e.getDoc()).comments;
    expect(e.apply((state, dispatch) => {
      dispatch?.(state.tr.insertText(" grande", at(e, "lago") + "lago".length));
      return true;
    })).toBe(true);
    expect(e.apply((state, dispatch) => {
      dispatch?.(state.tr.insertText("Oggi: ", at(e, "Il campo")));
      return true;
    })).toBe(true);
    const after = parseProjection(e.getDoc());
    expect(after.comments).toEqual(before);
    const first = JSON.stringify(after.blocks[0]);
    expect(first).toContain(JSON.stringify(start(1)).slice(0, -1));
    expect(first).toContain('"comment":{"id":1,"end":true}');
    await frame();
    expect(note(page, 1).querySelector(".rich-margin-text")!.textContent).toBe("Qui serve una fonte.");
  });
});

describe("dove stanno i fumetti", () => {
  /// Il margine su una vista di prova, con le righe alte 10 px per posizione
  /// e i fumetti alti 50 px.
  function mounted(blocks: readonly Block[], comments: readonly CommentView[]) {
    const { e } = engine(blocks, comments);
    const page = document.createElement("div");
    Object.defineProperty(page, "clientWidth", { configurable: true, value: 1400 });
    const desk = document.createElement("div");
    page.append(desk);
    document.body.append(page);
    const margin = new CommentMargin({ desk, goTo: () => {} });
    const view = new EditorView(desk, { state: EditorState.create({ doc: e.state.doc, plugins: [commentMarginPlugin(margin)] }) });
    views.push(view);
    view.coordsAtPos = (pos: number) => ({ top: pos * 10, bottom: pos * 10 + 10, left: 0, right: 0 });
    const real = HTMLElement.prototype.getBoundingClientRect;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains("rich-margin-note")) return { top: 0, left: 0, right: 0, bottom: 50, width: 0, height: 50, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
      if (this === view.dom) return { top: 0, left: 0, right: 600, bottom: 9000, width: 600, height: 9000, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
      return real.call(this);
    });
    margin.setEnabled(true);
    margin.draw();
    return { page, view, margin, doc: e.state.doc };
  }
  const top = (page: HTMLElement, id: number) => Number.parseFloat(note(page, id).style.top);
  const left = (page: HTMLElement, id: number) => Number.parseFloat(note(page, id).style.left);

  it("ognuno all'altezza del suo testo, a destra della carta", () => {
    const { page, doc, margin } = mounted(BLOCKS, COMMENTS);
    const anchors = anchorsOf(doc);
    expect(top(page, 1)).toBe(anchors.get(1)!.start! * 10);
    expect(top(page, 2)).toBe(anchors.get(2)!.start! * 10);
    expect(left(page, 1)).toBe(600 + 16);
    margin.destroy();
  });

  it("due commenti vicini: il secondo scende sotto il primo", () => {
    const blocks = [para([text("a "), start(1), text("b"), end(1), start(2), text("c"), end(2)])];
    const { page, doc, margin } = mounted(blocks, [BEA, LUCA]);
    const anchors = anchorsOf(doc);
    expect(top(page, 1)).toBe(anchors.get(1)!.start! * 10);
    expect(top(page, 2)).toBe(top(page, 1) + 50 + NOTE_STEP_PX);
    margin.destroy();
  });

  it("un commento senza segni va in fondo, sotto gli altri, e lo dice", () => {
    const lost: CommentView = { id: 4, by: "Ada", text: "Senza posto." };
    const { page, margin } = mounted(BLOCKS, [...COMMENTS, lost]);
    expect(top(page, 4)).toBeGreaterThan(top(page, 2));
    expect(note(page, 4).querySelector(".rich-margin-lost")!.textContent).toBe("Il file non dice a quale testo va questo commento.");
    expect(note(page, 1).querySelector(".rich-margin-lost")).toBeNull();
    margin.destroy();
    expect(page.querySelector(".rich-margin")).toBeNull();
  });

  it("divide per la scala di un antenato trasformato (es. levitazione)", () => {
    const scale = 0.974;
    const { e } = engine(BLOCKS, COMMENTS);
    const pane = document.createElement("div");
    pane.style.transform = `matrix(${scale}, 0, 0, ${scale}, 0, 11)`;
    const page = document.createElement("div");
    Object.defineProperty(page, "clientWidth", { configurable: true, value: 1400 });
    const desk = document.createElement("div");
    page.append(desk);
    pane.append(page);
    document.body.append(pane);
    const margin = new CommentMargin({ desk, goTo: () => {} });
    const view = new EditorView(desk, { state: EditorState.create({ doc: e.state.doc, plugins: [commentMarginPlugin(margin)] }) });
    views.push(view);
    view.coordsAtPos = (pos: number) => ({ top: 11 + pos * 10 * scale, bottom: 11 + (pos * 10 + 10) * scale, left: 0, right: 0 });
    const real = HTMLElement.prototype.getBoundingClientRect;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      if (this === page) return { top: 11, left: 0, right: 1400 * scale, bottom: 800, width: 1400 * scale, height: 789, x: 0, y: 11, toJSON: () => ({}) } as DOMRect;
      if (this.classList.contains("rich-margin-note")) return { top: 0, left: 0, right: 0, bottom: 50 * scale, width: 0, height: 50 * scale, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
      if (this === view.dom) return { top: 11, left: 0, right: 600 * scale, bottom: 9000 * scale, width: 600 * scale, height: 9000 * scale, x: 0, y: 11, toJSON: () => ({}) } as DOMRect;
      return real.call(this);
    });
    margin.setEnabled(true);
    margin.draw();
    const anchors = anchorsOf(e.state.doc);
    expect(top(page, 1)).toBe(anchors.get(1)!.start! * 10);
    expect(top(page, 2)).toBe(anchors.get(2)!.start! * 10);
    expect(left(page, 1)).toBe(600 + 16);
    margin.destroy();
  });
});
