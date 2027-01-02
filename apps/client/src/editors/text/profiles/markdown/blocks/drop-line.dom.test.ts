// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { markdown } from "@codemirror/lang-markdown";
import { history, redo, undo } from "@codemirror/commands";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { markdownGrammar } from "../grammar";
import { blocksMode } from "./index";
import { handlesView } from "./handles";
import { blockModel } from "./model";
import { parsedView } from "../test-support";

// Trascinare un blocco con la maniglia (IMP-614): il blocco cade dove si apre
// il posto, e gli altri blocchi restano byte per byte. Il documento è quello
// del tester, com'era prima del gesto: le tre righe sotto il titolo sono
// scritte senza riga vuota fra loro, quindi nel file sono già un paragrafo
// solo (tre a capo morbidi) e la maniglia le prende insieme.

const DOC = [
  "Paragrafo normale: *grassetto* qui.",
  "Testo con **grassetto da tastiera** e poi *corsivo*.",
  "## Titolo secondo",
  "",
  "Riga uno del blocco",
  "Riga due da spostare",
  "Riga tre finale",
  "",
  "- elemento a",
  "- elemento b",
  "",
].join("\n");

const PARAGRAPH = "Riga uno del blocco\nRiga due da spostare\nRiga tre finale";

const views: EditorView[] = [];
afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
  document.body.replaceChildren();
});

function mount(doc: string): EditorView {
  const view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc,
      extensions: [history(), markdown({ base: markdownGrammar }), blocksMode({ page: () => "Nota" })],
    }),
  });
  parsedView(view);
  views.push(view);
  // happy-dom non impagina: ogni riga è alta 20 px, così il posto lo
  // decidono le righe vere della nota.
  vi.spyOn(view, "lineBlockAt").mockImplementation((pos: number) => {
    const top = (view.state.doc.lineAt(pos).number - 1) * 20;
    return { from: 0, to: 0, top, bottom: top + 20, height: 20, type: 0, widget: null, widgetLineBreaks: 0 } as ReturnType<EditorView["lineBlockAt"]>;
  });
  return view;
}

/// Prende la maniglia del blocco che comincia con `text`, col puntatore in `y`.
function grab(view: EditorView, text: string, y: number) {
  const handles = view.plugin(handlesView)!;
  const block = view.state.field(blockModel).blocks.find((b) => view.state.sliceDoc(b.from, b.to).startsWith(text))!;
  handles.shown = { from: block.from, depth: block.depth };
  const grip = view.dom.querySelector<HTMLElement>(".cm-fub-block-grip")!;
  grip.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 1, clientX: 0, clientY: y }));
  return {
    // A passi, come una mano: ogni passo è un `pointermove`.
    move(toY: number, from = y) {
      const steps = 8;
      for (let k = 1; k <= steps; k++) {
        const at = from + ((toY - from) * k) / steps;
        grip.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, clientX: 0, clientY: at }));
      }
    },
    up: (toY: number) => grip.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1, clientX: 0, clientY: toY })),
    /// Un altro dito sulla stessa presa.
    other: (type: string) => grip.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 2, clientX: 0, clientY: y })),
    slot: () => view.scrollDOM.querySelector<HTMLElement>(".cm-fub-block-slot"),
  };
}

/// I blocchi della nota come testo, in ordine.
const chunks = (view: EditorView) => view.state.field(blockModel).blocks.map((b) => view.state.sliceDoc(b.from, b.to));

describe("trascinare un blocco: cade dove si apre il posto (IMP-614)", () => {
  // Righe da 20 px: il paragrafo va da 80 a 140, «elemento a» da 160 a 180.

  it("le tre righe scritte di seguito sono un blocco solo, come nel file", () => {
    const view = mount(DOC);
    expect(chunks(view)).toContain(PARAGRAPH);
    expect(chunks(view).filter((c) => c.startsWith("Riga"))).toHaveLength(1);
  });

  it("portato appena sotto la sua ultima riga, il posto resta a casa e il file non cambia", () => {
    const view = mount(DOC);
    // Preso dalla prima riga (y 90), lasciato poco sotto «Riga tre finale».
    const hand = grab(view, "Riga uno", 90);
    hand.move(148);
    expect(hand.slot()?.dataset.home, "il posto è quello d'origine").toBe("true");
    hand.up(148);
    expect(view.state.doc.toString()).toBe(DOC);
  });

  it.each(["pointerup", "pointercancel", "lostpointercapture"])("un secondo dito (%s) non posa e non interrompe il blocco in mano", (type) => {
    const view = mount(DOC);
    const hand = grab(view, "Riga uno", 90);
    hand.move(170);
    hand.other(type);
    expect(view.state.doc.toString(), "niente è ancora caduto").toBe(DOC);
    expect(hand.slot(), "il blocco è ancora in mano").not.toBeNull();
    hand.up(170);
    expect(view.state.doc.toString()).not.toBe(DOC);
  });

  it("il posto conta le righe vuote quanto sono alte nella nota, non quanto dice CodeMirror", () => {
    const view = mount(DOC);
    // Nella nota vera 20 px contro 29.
    vi.spyOn(view, "viewportLineBlocks", "get").mockReturnValue([{ length: 0, height: 0 }, { length: 4, height: 40 }, { length: 0, height: 29 }] as never);
    const hand = grab(view, "Riga uno", 90);
    hand.move(170);
    expect(hand.slot()?.style.top).toBe("129px");
    hand.up(170);
  });

  it("portato oltre il centro di «elemento a», cade dove si è aperto il posto, in un passo d'annullamento", () => {
    const view = mount(DOC);
    const hand = grab(view, "Riga uno", 90);
    hand.move(170);
    const slot = hand.slot()!;
    expect(slot.dataset.home, "il posto si è spostato").toBeUndefined();
    // Il posto si apre subito sotto «elemento a», che sale dove stava il
    // paragrafo (80–100): il paragrafo cadrà lì sotto, dopo la riga vuota che
    // lo stacca dalla voce, e il posto sta dove cadrà (analisi 1.1).
    expect(slot.style.top).toBe(`${100 + view.defaultLineHeight}px`);
    hand.up(170);
    const after = view.state.doc.toString();
    // Il paragrafo resta il suo paragrafo, byte per byte; i blocchi che non
    // si spostano sono quelli di prima, nello stesso ordine; fra la voce e il
    // paragrafo servono le righe vuote, o la riga si attaccherebbe alla voce.
    expect(after).toBe([
      "Paragrafo normale: *grassetto* qui.",
      "Testo con **grassetto da tastiera** e poi *corsivo*.",
      "## Titolo secondo",
      "",
      "- elemento a",
      "",
      "Riga uno del blocco",
      "Riga due da spostare",
      "Riga tre finale",
      "",
      "- elemento b",
      "",
    ].join("\n"));
    expect(chunks(view).filter((c) => c !== PARAGRAPH)).toEqual(chunks(mount(DOC)).filter((c) => c !== PARAGRAPH));
    expect(chunks(view)).toContain(PARAGRAPH);
    undo(view);
    expect(view.state.doc.toString(), "un Ctrl+Z e torna tutto, byte per byte").toBe(DOC);
    redo(view);
    expect(view.state.doc.toString()).toBe(after);
  });

  it("riportato su, sopra la lista, il file torna a byte esatti: la lista si richiude stretta", () => {
    const view = mount(DOC);
    let hand = grab(view, "Riga uno", 90);
    hand.move(170);
    hand.up(170);
    // Ora il paragrafo sta da 120 a 180; «elemento a» da 80 a 100: preso
    // dalla prima riga e portato oltre il centro di «elemento a».
    hand = grab(view, "Riga uno", 130);
    hand.move(60, 130);
    hand.up(60);
    expect(view.state.doc.toString()).toBe(DOC);
  });

  it("una sola riga staccata dalle altre è un blocco suo, e si sposta da sola", () => {
    const doc = DOC.replace("Riga uno del blocco\n", "Riga uno del blocco\n\n");
    const view = mount(doc);
    // «Riga uno» (80–100) portata appena oltre il centro del paragrafo sotto.
    const hand = grab(view, "Riga uno", 90);
    hand.move(160);
    hand.up(160);
    expect(view.state.doc.toString()).toBe(doc.replace(
      "Riga uno del blocco\n\nRiga due da spostare\nRiga tre finale\n",
      "Riga due da spostare\nRiga tre finale\n\nRiga uno del blocco\n",
    ));
  });

  // Riga 92 di `docs/misure/gesti-editor/blocchi.md`: dopo lo scorrimento al
  // bordo, il rilascio riportava la pagina al cursore, in cima alla nota. Nel
  // prototipo (`endDrag`) la pagina resta dov'è: il blocco è sotto il puntatore.
  it("il rilascio non fa scorrere la vista verso il cursore rimasto in cima", () => {
    const view = mount(DOC);
    view.dispatch({ selection: { anchor: 0 } });
    const scrolled: boolean[] = [];
    const dispatch = view.dispatch.bind(view);
    vi.spyOn(view, "dispatch").mockImplementation((...specs: Parameters<EditorView["dispatch"]>) => {
      const tr = specs.length === 1 && "startState" in (specs[0] as object) ? specs[0] as { scrollIntoView: boolean } : view.state.update(...(specs as never[]));
      scrolled.push(tr.scrollIntoView);
      dispatch(tr as never);
    });
    const hand = grab(view, "Riga uno", 90);
    hand.move(170);
    hand.up(170);
    expect(view.state.doc.toString(), "il blocco si è spostato").not.toBe(DOC);
    expect(view.state.selection.main.head, "il cursore resta dov'era").toBe(0);
    expect(scrolled.some(Boolean), "nessuna transazione chiede di scorrere").toBe(false);
  });
});
