// @vitest-environment happy-dom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { markdown } from "@codemirror/lang-markdown";
import { history } from "@codemirror/commands";
import { EditorState, type Extension } from "@codemirror/state";
import { EditorView, runScopeHandlers } from "@codemirror/view";
import { markdownGrammar } from "./grammar";
import { livePreview } from "./livepreview";
import { blocksMode } from "./blocks/index";
import { blockSelection } from "./blocks/selection";
import { parsedView } from "./test-support";
import { loadLazyParts } from "../../../../ui/lazy-part";

// Diagramma #164/165 (gesti-editor D-31, D-32): coi Blocchi il clic sul
// disegno sceglie il blocco (prototipo 3908), e allora Invio apre il sorgente
// e lo Spazio ingrandisce (4417) senza scrivere nel recinto. Su un paragrafo
// scelto lo Spazio non ne cancella il testo.

vi.mock("mermaid", () => ({
  default: {
    initialize() {},
    render: async () => ({ svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"></svg>' }),
  },
}));

beforeAll(loadLazyParts);

const DOC = "Testo\n\n```mermaid\nflowchart TD\nA-->B\n```\n\nDopo la tabella.";
const views: EditorView[] = [];
afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
  document.body.replaceChildren();
});

function mount(options: { blocks?: boolean; readOnly?: boolean; anchor?: number } = {}): EditorView {
  const extensions: Extension[] = [
    history(),
    markdown({ base: markdownGrammar }),
    livePreview({ openWikilink() {}, searchTag() {} }),
    EditorState.readOnly.of(options.readOnly === true),
  ];
  if (options.blocks !== false) extensions.push(blocksMode({ page: () => "Nota" }));
  const view = new EditorView({ parent: document.body, state: EditorState.create({ doc: DOC, selection: { anchor: options.anchor ?? 0 }, extensions }) });
  parsedView(view);
  views.push(view);
  return view;
}

const drawing = (view: EditorView) => view.dom.querySelector<HTMLElement>(".mermaid-diagram")!;
const press = (view: EditorView, key: string) => runScopeHandlers(view, new KeyboardEvent("keydown", { key }), "editor");
/// Una battuta come la manda CodeMirror: prima ai gestori dell'input, poi al testo.
function type(view: EditorView, text: string): void {
  const { from, to } = view.state.selection.main;
  const insert = () => view.state.update({ changes: { from, to, insert: text }, selection: { anchor: from + text.length }, userEvent: "input.type" });
  if (view.state.facet(EditorView.inputHandler).some((handler) => handler(view, from, to, text, insert))) return;
  view.dispatch(insert());
}
function mousedown(view: EditorView, detail = 1, extra: MouseEventInit = {}): boolean {
  const event = new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0, detail, clientX: 20, clientY: 20, ...extra });
  drawing(view).dispatchEvent(event);
  return event.defaultPrevented;
}

describe("il clic sul disegno di un diagramma", () => {
  it("coi Blocchi sceglie il blocco, e Invio apre il sorgente senza spezzare «flowchart TD»", () => {
    const view = mount();
    expect(drawing(view)).not.toBeNull();
    expect(mousedown(view)).toBe(true);
    const chosen = view.state.field(blockSelection);
    expect(chosen?.anchor).toBe(DOC.indexOf("```mermaid"));
    expect(press(view, "Enter")).toBe(true);
    expect(view.state.doc.toString()).toBe(DOC);
    expect(view.state.field(blockSelection)).toBeNull();
    expect(view.state.selection.main.head).toBe(DOC.indexOf("flowchart"));
  });

  it("lo Spazio dopo il clic ingrandisce e non scrive nel recinto", () => {
    const view = mount();
    mousedown(view);
    press(view, " ");
    type(view, " ");
    expect(view.state.doc.toString()).toBe(DOC);
    document.querySelectorAll(".diagram-full, [role=dialog]").forEach((node) => node.remove());
  });

  it("anche con le frecce da un blocco vicino il diagramma si sceglie, e Invio apre il sorgente", () => {
    const view = mount({ anchor: 2 });
    press(view, "Escape");
    press(view, "ArrowDown");
    expect(view.state.field(blockSelection)?.anchor).toBe(DOC.indexOf("```mermaid"));
    expect(press(view, "Enter")).toBe(true);
    expect(view.state.selection.main.head).toBe(DOC.indexOf("flowchart"));
    expect(view.state.doc.toString()).toBe(DOC);
  });

  it("anche da sotto, con Esc e la freccia in su", () => {
    const view = mount({ anchor: DOC.length });
    press(view, "Escape");
    expect(view.state.field(blockSelection)?.anchor).toBe(DOC.indexOf("Dopo"));
    press(view, "ArrowUp");
    expect(view.state.field(blockSelection)?.anchor).toBe(DOC.indexOf("```mermaid"));
  });

  it("il doppio clic apre il sorgente", () => {
    const view = mount();
    mousedown(view, 1);
    mousedown(view, 2);
    expect(view.state.field(blockSelection)).toBeNull();
    expect(view.state.selection.main.head).toBe(DOC.indexOf("flowchart"));
    expect(view.state.doc.toString()).toBe(DOC);
  });

  it("senza Blocchi, in sola lettura o con Maiuscolo il clic non sceglie il blocco", () => {
    const plain = mount({ blocks: false });
    mousedown(plain);
    expect(plain.state.field(blockSelection, false)).toBeUndefined();
    const reading = mount({ readOnly: true });
    mousedown(reading);
    expect(reading.state.field(blockSelection)).toBeNull();
    const extend = mount();
    mousedown(extend, 1, { shiftKey: true });
    expect(extend.state.field(blockSelection)).toBeNull();
  });

  it("coi Blocchi il clic che segue non apre il diagramma a tutta finestra; con Maiuscolo, sì", async () => {
    const view = mount();
    const image = () => vi.waitFor(() => {
      expect(drawing(view)?.dataset.state).toBe("ready");
      return drawing(view).querySelector("img")!;
    }, { timeout: 3000 });
    const click = async (extra: MouseEventInit = {}): Promise<void> => {
      // Il disegno di adesso: scegliere il blocco può ridisegnarlo.
      (await image()).dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, detail: 1, ...extra }));
    };
    // Il clic con Maiuscolo non è dei Blocchi: il disegno ingrandisce, ed è la
    // prova che il clic gli arriva (e la lightbox caricata per il caso dopo).
    await click({ shiftKey: true });
    await vi.waitFor(() => expect(document.querySelector(".lightbox")).not.toBeNull(), { timeout: 5000 });
    document.querySelector(".lightbox")!.remove();
    await image();
    mousedown(view);
    await click();
    expect(view.state.field(blockSelection)?.anchor).toBe(DOC.indexOf("```mermaid"));
    await new Promise((done) => setTimeout(done, 300));
    expect(document.querySelector(".lightbox")).toBeNull();
  });
});

describe("le battute su dei blocchi scelti", () => {
  it("lo Spazio e le lettere non cancellano il paragrafo scelto", () => {
    const view = mount({ anchor: DOC.indexOf("Dopo") });
    expect(press(view, "Escape")).toBe(true);
    expect(view.state.field(blockSelection)).not.toBeNull();
    type(view, " ");
    type(view, "x");
    expect(view.state.doc.toString()).toBe(DOC);
    expect(view.state.field(blockSelection)).not.toBeNull();
    expect(press(view, "Enter")).toBe(true);
    type(view, "!");
    expect(view.state.doc.toString()).toBe(`${DOC}!`);
  });

  it("senza blocchi scelti la battuta scrive come sempre", () => {
    const view = mount({ anchor: DOC.indexOf("Testo") + 5 });
    type(view, " sì");
    expect(view.state.doc.toString()).toBe(DOC.replace("Testo", "Testo sì"));
  });
});
