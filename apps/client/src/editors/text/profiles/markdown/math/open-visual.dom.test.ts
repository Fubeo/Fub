// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { markdown } from "@codemirror/lang-markdown";
import { history, undo } from "@codemirror/commands";
import { EditorState, Prec } from "@codemirror/state";
import { EditorView, keymap, runScopeHandlers } from "@codemirror/view";
import { markdownGrammar } from "../grammar";
import { livePreview } from "../livepreview";
import { liveReveal, mathClassic, mathDollar, type RevealPolicy } from "../../../live-reveal";
import { markdownKeymap } from "../commands";
import { MARKDOWN_ACTIONS, markdownActionState } from "../actions";
import { editFormulaAt, runWithFormula } from "../math-live";
import { runSlashAction } from "../slash";
import { MATH_READY_MS, mathReady } from "./test-drawn";
import { parsedView } from "../test-support";

// Il campo visuale coi segni al cursore (il valore di serie): il clic e le
// frecce mostrano il LaTeX, e il campo si apre chiedendolo. Con KaTeX vero,
// come `touch.dom.test.ts`; i punti sullo schermo li prova il banco.

beforeAll(mathReady, MATH_READY_MS);
beforeEach(() => {
  Object.defineProperty(document, "compatMode", { configurable: true, value: "CSS1Compat" });
});
const views: EditorView[] = [];
afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
  document.body.replaceChildren();
  Reflect.deleteProperty(document, "compatMode");
});

interface Mount { readonly policy?: RevealPolicy; readonly classic?: boolean; readonly readOnly?: boolean; readonly dollar?: boolean }

/// Il doc col cursore dove sta la barra.
function mount(marked: string, options: Mount = {}): EditorView {
  const anchor = marked.indexOf("|");
  const view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc: marked.replace("|", ""),
      selection: { anchor },
      extensions: [
        history(), markdown({ base: markdownGrammar }), keymap.of(markdownKeymap), livePreview({ openWikilink() {}, searchTag() {} }),
        Prec.highest(liveReveal.of(options.policy ?? "elemento")),
        mathClassic.of(options.classic ?? false), mathDollar.of(options.dollar ?? false),
        EditorState.readOnly.of(options.readOnly ?? false),
      ],
    }),
  });
  parsedView(view);
  views.push(view);
  view.focus();
  view.dispatch({ selection: view.state.selection });
  return view;
}
const settle = () => new Promise((done) => setTimeout(done, 40));
const input = () => document.querySelector<HTMLTextAreaElement>(".cm-fub-mx-input");
const popover = () => document.querySelector(".cm-fub-mx-popover");
const block = () => document.querySelector(".cm-fub-mx-block");
const button = () => document.querySelector<HTMLButtonElement>(".cm-fub-math-edit");
const text = (view: EditorView) => view.state.doc.toString();
const marked = (view: EditorView) => {
  const { head } = view.state.selection.main;
  return `${text(view).slice(0, head)}|${text(view).slice(head)}`;
};
async function type(keys: readonly string[], options: KeyboardEventInit = {}): Promise<void> {
  await vi.waitFor(() => expect(input()).not.toBeNull());
  // happy-dom non porta la selezione dentro un widget: il fuoco lo dà la prova.
  input()!.focus();
  for (const key of keys) input()!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...options }));
}
const chord = (view: EditorView) => runScopeHandlers(view, new KeyboardEvent("keydown", { key: "x", ctrlKey: true, altKey: true }), "editor");
const run = (view: EditorView, id: string) => runWithFormula(view, id, MARKDOWN_ACTIONS.get(id)!.run, (command) => command(view));

describe("il clic e le frecce mostrano il LaTeX", () => {
  it("in riga e a blocco: nessun campo si apre da sé", async () => {
    const view = mount("|x $a+b$ y\n\n$$\nE\n$$\n\nz");
    for (const at of [3, 4, 7, 13, 14]) {
      view.dispatch({ selection: { anchor: at }, userEvent: "select.pointer" });
      await settle();
      expect(input(), String(at)).toBeNull();
    }
  });
});

describe("il pulsante «Modifica»", () => {
  it("sta sulla resa sopra la riga e apre la formula; alla fine il cursore è subito dopo", async () => {
    const view = mount("x $a|+b$ y");
    await settle();
    expect(button()?.getAttribute("aria-label")).toBe("Modifica la formula");
    button()!.click();
    await settle();
    expect(popover()).not.toBeNull();
    // Finché è aperta si vede disegnata, col suo segno, anche col cursore dentro.
    expect(view.contentDOM.querySelector(".cm-fub-math.cm-fub-math-on")).not.toBeNull();
    expect(document.querySelector(".cm-fub-math-popover-preview")).toBeNull();
    await type(["c"]);
    expect(text(view)).toBe("x $a+bc$ y");
    expect(view.contentDOM.querySelector(".cm-fub-math.cm-fub-math-on")).not.toBeNull();
    await type(["Escape"]);
    expect(marked(view)).toBe("x $a+bc$| y");
    expect(popover()).toBeNull();
    // Il cursore la tocca: il LaTeX torna a vista.
    expect(view.contentDOM.textContent).toContain("$a+bc$");
  });

  it("sta sulla resa di un blocco, e lo apre sul posto", async () => {
    const view = mount("a\n\n$$\nE| = mc^2\n$$\n\nb");
    await settle();
    expect(document.querySelector(".cm-fub-math-live .cm-fub-math-edit")?.getAttribute("aria-label")).toBe("Modifica la formula");
    button()!.click();
    await settle();
    expect(block()).not.toBeNull();
    expect(view.contentDOM.textContent).not.toContain("E = mc^2");
    await type(["End", "+", "1", "Escape"]);
    expect(marked(view)).toBe("a\n\n$$\nE = mc^2+1\n$$\n|\nb");
    expect(block()).toBeNull();
  });

  it("c'è anche su una formula con un errore, e la apre col suo LaTeX", async () => {
    mount("x $\\frac{a}|$ y");
    await settle();
    button()!.click();
    await settle();
    expect(document.querySelector<HTMLTextAreaElement>(".cm-fub-mx-latex")?.value).toBe("\\frac{a}");
  });

  it("Tab dal testo lo raggiunge, Esc torna al testo", async () => {
    const view = mount("x $a|$ y");
    await settle();
    view.contentDOM.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(button());
    await settle();
    expect(button()).not.toBeNull();
    button()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    expect(view.hasFocus).toBe(true);
  });

  it("non c'è coi tasti di Vim, in sola lettura, e su un blocco dentro una citazione", async () => {
    for (const [doc, options] of [
      ["$$\nx|\n$$\n", { classic: true }], ["$$\nx|\n$$\n", { readOnly: true }], ["> $$\n> x|\n> $$\n", {}], ["a $x|$ b", { classic: true }],
    ] as const) {
      const view = mount(doc, options);
      await settle();
      expect(button(), doc).toBeNull();
      expect(chord(view), doc).toBe(false);
      view.destroy();
    }
  });
});

describe("il comando e il tasto destro", () => {
  it("Ctrl Alt X apre la formula del cursore; fuori da una formula non fa niente", async () => {
    const view = mount("x $a$| y");
    expect(chord(view)).toBe(true);
    await settle();
    expect(popover()).not.toBeNull();
    await type(["Escape"]);
    expect(chord(mount("x| $a$ y"))).toBe(false);
  });

  it("l'azione della tavolozza vale solo sul cursore di una formula", async () => {
    const action = MARKDOWN_ACTIONS.get("markdown.math.edit")!;
    expect(markdownActionState(action, mount("x| $a$ y").state).enabled).toBe(false);
    const view = mount("$$\nx|\n$$\n");
    expect(markdownActionState(action, view.state).enabled).toBe(true);
    action.run(view);
    await settle();
    expect(block()).not.toBeNull();
  });

  it("«Modifica la formula» apre il campo, col cursore altrove", async () => {
    const view = mount("|x $a$ y\n\n$$\nb\n$$\n");
    expect(editFormulaAt(view, 3)).toBe(true);
    expect(popover()).not.toBeNull();
    await type(["Escape"]);
    expect(editFormulaAt(view, 11)).toBe(true);
    await settle();
    expect(block()).not.toBeNull();
  });
});

describe("il file", () => {
  it("aperta e chiusa resta com'è, anche in fondo alla nota", async () => {
    for (const [doc, after] of [
      ["x $\\frac{a}{b}|$", "x $\\frac{a}{b}$|"], ["a\n\n$$\nx|\n$$", "a\n\n$$\nx\n$$|"], ["$$ x| $$\n\ntesto", "$$ x $$\n|\ntesto"],
    ] as const) {
      const view = mount(doc);
      const before = view.state.doc;
      expect(chord(view)).toBe(true);
      await type(["End", "Home", "End", "Escape"]);
      expect(view.state.doc).toBe(before);
      expect(marked(view)).toBe(after);
      view.destroy();
    }
  });

  it("cambiata in fondo alla nota, si continua su una riga nuova", async () => {
    const view = mount("a\n\n$$\nx|\n$$");
    chord(view);
    await type(["End", "+", "Escape"]);
    expect(marked(view)).toBe("a\n\n$$\nx+\n$$\n|");
  });

  it("un gesto altrove la chiude senza LaTeX sotto il puntatore; le modifiche restano", async () => {
    const view = mount("x $a|$ y e altro");
    chord(view);
    await type(["End", "b"]);
    document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    expect(popover()).toBeNull();
    expect(view.contentDOM.querySelector(".cm-fub-math")).not.toBeNull();
    view.dispatch({ selection: { anchor: 12 }, userEvent: "select.pointer" });
    await settle();
    view.dispatch({ selection: { anchor: 4 }, userEvent: "select.pointer" });
    expect(view.contentDOM.querySelector(".cm-fub-math")).toBeNull();
    expect(text(view)).toBe("x $ab$ y e altro");
  });
});

describe("una formula nuova", () => {
  it("«/formula» apre il campo a blocco", async () => {
    const view = mount("/formula|");
    expect(runSlashAction(view, "markdown.mathblock", 0, 8)).toBe(true);
    await settle();
    expect(block()).not.toBeNull();
    await type(["x", "Escape"]);
    expect(marked(view)).toBe("$$\nx\n$$\n|");
    while (undo(view)) { /* fino a prima */ }
    expect(text(view)).toBe("/formula");
  });

  it("«Formula in riga» apre il campo nella frase, e vuota non lascia niente", async () => {
    const view = mount("Area /f|");
    expect(runSlashAction(view, "markdown.math", 5, 7)).toBe(true);
    await type(["x", "^", "2"]);
    expect(text(view)).toBe("Area $x^{2}$");
    expect(view.contentDOM.querySelector(".cm-fub-math")).not.toBeNull();
    await type(["Escape"]);
    expect(marked(view)).toBe("Area $x^{2}$|");
    const empty = mount("Area |");
    expect(run(empty, "markdown.math")).toBe(true);
    await type(["Escape"]);
    expect(marked(empty)).toBe("Area |");
  });

  it("dalla barra e da Inserisci: vuota si apre, con del testo lo racchiude", async () => {
    const view = mount("|");
    expect(run(view, "markdown.mathblock")).toBe(true);
    await settle();
    expect(block()).not.toBeNull();
    view.destroy();
    const wrapped = mount("a+b|");
    expect(run(wrapped, "markdown.mathblock")).toBe(true);
    await settle();
    expect(text(wrapped)).toBe("$$\na+b\n$$");
    expect(block()).toBeNull();
  });

  it("il dollaro battuto a mano resta testo, anche con «Il dollaro apre una formula»", () => {
    const view = mount("Costa |", { dollar: true });
    const insert = () => view.state.update({ changes: { from: 6, insert: "$" } });
    expect(view.state.facet(EditorView.inputHandler).some((handler) => handler(view, 6, 6, "$", insert))).toBe(false);
  });
});
