// @vitest-environment happy-dom
//
// I gesti del «/» di `docs/misure/gesti-editor/scrittura.md` che nascono da
// `runSlashAction` su un editor vero con la Live: l'avviso dopo una voce
// (righe 10-11), «/formula» col campo del LaTeX a fuoco (22), «Formula in
// riga» (23), «/data» che scrive «@» (31) e il dollaro che apre una formula,
// dietro la sua impostazione (41).
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { markdown } from "@codemirror/lang-markdown";
import { EditorState, Prec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { history, undo } from "@codemirror/commands";
import { liveReveal, mathDollar } from "../../live-reveal";
import { markdownGrammar } from "./grammar";
import { livePreview } from "./livepreview";
import { runSlashAction } from "./slash";
import { MATH_READY_MS, mathReady } from "./math/test-drawn";
import { parsedView } from "./test-support";
import type { NoticeMessage } from "../../../../ui/notify";

const notified = vi.hoisted(() => [] as NoticeMessage[]);
vi.mock("../../../../ui/notify", async (actual) => ({
  ...(await actual<typeof import("../../../../ui/notify")>()),
  notify: (message: NoticeMessage) => {
    notified.push(message);
    return { close() {} };
  },
}));

beforeAll(mathReady, MATH_READY_MS);

// KaTeX non disegna in quirks mode, e happy-dom non dice il suo modo.
beforeEach(() => {
  Object.defineProperty(document, "compatMode", { configurable: true, value: "CSS1Compat" });
  notified.length = 0;
});

const views: EditorView[] = [];
afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
  document.body.replaceChildren();
  Reflect.deleteProperty(document, "compatMode");
});

function mount(doc: string, anchor = doc.length, dollar = false): EditorView {
  const view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc,
      selection: { anchor },
      extensions: [
        markdown({ base: markdownGrammar }),
        livePreview({ openWikilink() {}, searchTag() {} }),
        Prec.highest(liveReveal.of("mai")),
        mathDollar.of(dollar),
        history(),
      ],
    }),
  });
  parsedView(view);
  views.push(view);
  view.focus();
  return view;
}

const input = () => document.querySelector<HTMLTextAreaElement>(".cm-fub-mx-input");
const ready = () => vi.waitFor(() => expect(document.querySelector(".cm-fub-mx-surface")?.getAttribute("data-state")).toBe("ready"));
function type(keys: readonly string[]): void {
  for (const key of keys) input()!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
}

/// Un carattere scritto come lo scrive la tastiera: prima i gestori
/// dell'input (la regola del dollaro), poi, se nessuno lo prende, il testo.
function typeText(view: EditorView, text: string): void {
  const at = view.state.selection.main.head;
  const insert = () => view.state.update({ changes: { from: at, insert: text }, selection: { anchor: at + text.length }, userEvent: "input.type" });
  if (!view.state.facet(EditorView.inputHandler).some((handler) => handler(view, at, at, text, insert))) view.dispatch(insert());
}

describe("l'avviso dopo una voce del «/» (righe 10-11)", () => {
  it("su una riga vuota: «al posto della riga vuota», con la scorciatoia", () => {
    const view = mount("/cit");
    runSlashAction(view, "markdown.quote", 0, 4, {}, false, { label: "Citazione", hint: ">" });
    expect(view.state.doc.toString()).toBe("> ");
    // La scorciatoia è un pezzo di codice, come `<code>` nel prototipo.
    expect(notified).toEqual([["«Citazione» al posto della riga vuota. Senza menu: ", { code: ">" }]]);
  });

  it("dopo del testo: «sotto il testo»; una voce che non è un blocco di testo tace", () => {
    const view = mount("Pane /tit");
    runSlashAction(view, "markdown.heading.2", 5, 9, {}, false, { label: "Titolo 2", hint: "##" });
    expect(view.state.doc.toString()).toBe("Pane\n## ");
    expect(notified).toEqual([["«Titolo 2» sotto il testo. Senza menu: ", { code: "##" }]]);
    const other = mount("/lin");
    runSlashAction(other, "markdown.rule", 0, 4, {}, false, { label: "Linea", hint: "---" });
    expect(notified).toHaveLength(1);
  });
});

describe("le formule dal «/»", () => {
  it("«/formula» fa un blocco col campo del LaTeX a fuoco; gli Annulla tornano al «/formula» senza passi di mezzo (riga 22)", async () => {
    const view = mount("/formula");
    expect(runSlashAction(view, "markdown.mathblock", 0, 8)).toBe(true);
    expect(view.state.doc.toString()).toBe("$$\n$$");
    await ready();
    expect(document.activeElement).toBe(input());
    type(["x"]);
    expect(view.state.doc.toString()).toBe("$$\nx\n$$");
    type(["Escape"]);
    // Esc in fondo alla nota lascia una riga sotto il blocco, per scrivere.
    const seen = [view.state.doc.toString()];
    for (let i = 0; i < 6 && undo(view); i++) seen.push(view.state.doc.toString());
    // Mai i due paragrafi `$$\n\n$$` da cui il blocco nasce.
    expect(seen).toEqual(["$$\nx\n$$\n", "$$\nx\n$$", "$$\n$$", "/formula"]);
  });

  it("«Formula in riga» apre una formula vuota col campo a fuoco; scrivere la mette nella frase (riga 23)", async () => {
    const view = mount("Area /formula in riga", 21);
    expect(runSlashAction(view, "markdown.math", 5, 21)).toBe(true);
    expect(view.state.doc.toString()).toBe("Area ");
    await ready();
    expect(document.querySelector(".cm-fub-mx-popover")).not.toBeNull();
    expect(document.activeElement).toBe(input());
    type(["x"]);
    expect(view.state.doc.toString()).toBe("Area $x$");
  });

  it("«/data» scrive «@», che apre le proposte di persone e date (riga 31)", () => {
    const view = mount("/data");
    expect(runSlashAction(view, "markdown.date", 0, 5)).toBe(true);
    expect(view.state.doc.toString()).toBe("@");
  });
});

describe("il dollaro che apre una formula (riga 41, `editor.math.dollar`)", () => {
  it("spento di serie: il dollaro resta testo", () => {
    const view = mount("Costa ");
    typeText(view, "$");
    expect(view.state.doc.toString()).toBe("Costa $");
    expect(document.querySelector(".cm-fub-mx-popover")).toBeNull();
  });

  it("acceso: a inizio riga o dopo uno spazio apre la formula, senza tavolozza", async () => {
    const view = mount("Area ", 5, true);
    typeText(view, "$");
    expect(view.state.doc.toString()).toBe("Area ");
    await ready();
    expect(document.activeElement).toBe(input());
    type(["x"]);
    expect(view.state.doc.toString()).toBe("Area $x$");
  });

  it("acceso, dentro una parola resta testo; chiusa vuota, il dollaro torna", async () => {
    const view = mount("US", 2, true);
    typeText(view, "$");
    expect(view.state.doc.toString()).toBe("US$");
    const empty = mount("", 0, true);
    typeText(empty, "$");
    await ready();
    type(["Escape"]);
    await vi.waitFor(() => expect(empty.state.doc.toString()).toBe("$"));
    expect(empty.state.selection.main.head).toBe(1);
  });
});
