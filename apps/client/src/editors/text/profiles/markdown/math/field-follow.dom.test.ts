// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { markdown } from "@codemirror/lang-markdown";
import { history, redo, undo } from "@codemirror/commands";
import { EditorState, Prec, StateEffect } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { liveReveal, mathSource, type RevealPolicy } from "../../../live-reveal";
import { markdownKeymap } from "../commands";
import { markdownGrammar } from "../grammar";
import { livePreview } from "../livepreview";
import { editFormulaAt } from "../math-live";
import { runSlashAction } from "../slash";
import { parsedView } from "../test-support";
import { MATH_READY_MS, mathReady } from "./test-drawn";

// Il campo della formula e la nota che gli cambia sotto: i filtri che
// aggiungono qualcosa alla sua battuta, un altro riquadro o il disco,
// Annulla e Ripeti. Il campo scrive soltanto nella formula che ha aperto.

const said: { text: string; action?: { label: string; run(): unknown } }[] = [];
vi.mock("../../../../../ui/notify", () => ({
  notify: (text: string, _tone: string, action?: { label: string; run(): unknown }) => { said.push({ text, ...(action ? { action } : {}) }); return { withdraw() {}, rewrite() {} }; },
}));
const copied: string[] = [];
vi.mock("../../../../../platform/clipboard", async (original) => ({
  ...await original<object>(), writeClipboardText: async (text: string) => { copied.push(text); },
}));

beforeAll(mathReady, MATH_READY_MS);
const views: EditorView[] = [];
const faults: unknown[] = [];
beforeEach(() => {
  Object.defineProperty(document, "compatMode", { configurable: true, value: "CSS1Compat" });
  said.length = 0; copied.length = 0; faults.length = 0;
});
afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
  document.body.replaceChildren();
  Reflect.deleteProperty(document, "compatMode");
  expect(faults).toEqual([]);
});

function mount(marked: string, policy: RevealPolicy = "elemento", breaks = "\n"): EditorView {
  const anchor = marked.indexOf("|");
  const view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc: marked.replace("|", "").split("\n").join(breaks), selection: { anchor },
      extensions: [
        EditorState.lineSeparator.of(breaks), EditorView.exceptionSink.of((fault) => faults.push(fault)),
        history(), markdown({ base: markdownGrammar }), keymap.of(markdownKeymap),
        livePreview({ openWikilink() {}, searchTag() {} }), Prec.highest(liveReveal.of(policy)),
      ],
    }),
  });
  parsedView(view);
  views.push(view);
  view.focus();
  return view;
}
const settle = () => new Promise((done) => setTimeout(done, 40));
const input = () => document.querySelector<HTMLTextAreaElement>(".cm-fub-mx-input");
const text = (view: EditorView) => view.state.doc.toString();
async function type(...keys: string[]): Promise<void> {
  await vi.waitFor(() => expect(input()).not.toBeNull());
  input()!.focus();
  for (const key of keys) input()!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  await settle();
}
async function open(view: EditorView, pos = view.state.selection.main.head): Promise<void> {
  editFormulaAt(view, pos);
  await settle();
}
/// Una modifica di un altro riquadro o del disco.
const elsewhere = (view: EditorView, from: number, to: number, insert = "") => view.dispatch({ changes: { from, to, insert } });

describe.each<[RevealPolicy, string, string]>([["elemento", "LF", "\n"], ["elemento", "CRLF", "\r\n"], ["mai", "LF", "\n"], ["mai", "CRLF", "\r\n"]])("%s, %s", (policy, _name, breaks) => {
  it.each([
    ["**area $x|$** fine", "**area $y$** fine"],
    ["~~area $x|$~~ fine", "~~area $y$~~ fine"],
    ["*area $x|$* fine", "*area $y$* fine"],
    ["prima\n**$x|$** fine", "prima\n**$y$** fine"],
  ])("svuotata e riscritta in %j, resta nel suo formato", async (from, to) => {
    const view = mount(from, policy, breaks);
    await open(view);
    await type("End", "Backspace");
    await type("y");
    expect(text(view).replace(/<\/?(?:strong|em|s|del)>/g, (tag) => ({ strong: "**", em: "*", s: "~~", del: "~~" })[tag.replace(/[</>]/g, "")]!)).toBe(to);
    await type("z");
    expect(text(view)).toContain("$yz$");
  });

  it("scrive in un blocco e in mezzo a un paragrafo su più righe", async () => {
    const view = mount("$$\nx|\n$$", policy, breaks);
    await open(view);
    await type("End", "+", "2");
    expect(text(view)).toBe("$$\nx+2\n$$");
    const other = mount("uno\ndue $x|$ ed\naltro", policy, breaks);
    await open(other);
    await vi.waitFor(() => expect(document.querySelectorAll(".cm-fub-mx-input").length).toBe(2));
    const fields = document.querySelectorAll<HTMLTextAreaElement>(".cm-fub-mx-input");
    const field = fields[fields.length - 1]!;
    field.focus();
    for (const key of ["End", "3"]) field.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    expect(text(other)).toBe("uno\ndue $x3$ ed\naltro");
  });

  it("tolta altrove, il campo si chiude e non scrive più niente; ciò che si scriveva si può copiare", async () => {
    const view = mount("uno $x|$ due", policy, breaks);
    await open(view);
    await type("End", "y");
    expect(text(view)).toBe("uno $xy$ due");
    elsewhere(view, 4, 8);
    await settle();
    expect(input()).toBeNull();
    expect(text(view)).toBe("uno  due");
    expect(said).toHaveLength(1);
    await said[0]!.action!.run();
    expect(copied).toEqual(["xy"]);
  });

  it("una barra in fondo, di un comando appena cominciato, non protegge il dollaro di chiusura", async () => {
    const view = mount("uno $x|$ due $z$", policy, breaks);
    view.dispatch({ effects: StateEffect.appendConfig.of(mathSource.of(true)) });
    await open(view);
    const field = () => document.querySelector<HTMLTextAreaElement>("textarea.cm-fub-mx-latex");
    await vi.waitFor(() => expect(field()).not.toBeNull());
    const source = field()!;
    const put = async (value: string) => {
      source.focus();
      source.value = value;
      source.setSelectionRange(value.length, value.length);
      source.dispatchEvent(new InputEvent("input", { bubbles: true }));
      await settle();
    };
    await put("x\\");
    expect(text(view)).toBe("uno $x$ due $z$");
    await put("x\\pi");
    expect(text(view)).toBe("uno $x\\pi$ due $z$");
  });

  it("cambiata altrove, il TeX di là resta", async () => {
    const view = mount("uno $x|$ due", policy, breaks);
    await open(view);
    await type("End", "y");
    elsewhere(view, 5, 7, "a+b");
    await settle();
    expect(input()).toBeNull();
    expect(text(view)).toBe("uno $a+b$ due");
    // Ciò che si batte ancora non finisce nel TeX di un altro.
    expect(view.state.selection.main.head).toBe(9);
    expect(said).toHaveLength(1);
  });

  it("aperta soltanto a leggerla, si chiude senza avvisi", async () => {
    const view = mount("uno $x|$ due", policy, breaks);
    await open(view);
    elsewhere(view, 5, 6, "a");
    await settle();
    expect(input()).toBeNull();
    expect(said).toEqual([]);
  });

  it("col testo intorno che cambia resta aperto e scrive al suo posto", async () => {
    const view = mount("uno $x|$ due", policy, breaks);
    await open(view);
    elsewhere(view, 0, 3, "una riga\npiù lunga");
    elsewhere(view, view.state.doc.length - 4, view.state.doc.length, "!");
    await settle();
    await type("End", "y");
    expect(text(view)).toBe("una riga\npiù lunga $xy$!");
  });

  it("svuotata, e il suo posto tolto altrove: si chiude", async () => {
    const view = mount("uno $x|$ due", policy, breaks);
    await open(view);
    await type("End", "Backspace");
    expect(text(view)).toBe("uno  due");
    elsewhere(view, 2, 6);
    await settle();
    expect(input()).toBeNull();
    expect(text(view)).toBe("unue");
  });

  it("un blocco cambiato altrove mostra il TeX nuovo, e si continua da lì", async () => {
    const view = mount("uno\n\n$$\nx|\n$$\n\ndue", policy, breaks);
    await open(view);
    await type("End", "y");
    elsewhere(view, 8, 10, "a+b");
    await settle();
    expect(text(view)).toBe("uno\n\n$$\na+b\n$$\n\ndue");
    expect(said).toHaveLength(1);
    await said[0]!.action!.run();
    expect(copied).toEqual(["xy"]);
    if (input()) {
      await type("End", "c");
      expect(text(view)).toBe("uno\n\n$$\na+bc\n$$\n\ndue");
    }
  });

  it("un blocco tolto altrove chiude il campo", async () => {
    const view = mount("uno\n\n$$\nx|\n$$\n\ndue", policy, breaks);
    await open(view);
    await type("End", "y");
    elsewhere(view, 5, 13);
    await settle();
    expect(input()).toBeNull();
    expect(text(view)).toBe("uno\n\n\n\ndue");
    expect(said).toHaveLength(1);
  });

  it("annulla e ripeti tornano esatti, fino in fondo", async () => {
    const view = mount("uno $x|$ due", policy, breaks);
    await open(view);
    await type("End", "y");
    await type("z");
    const last = text(view);
    while (undo(view)) await settle();
    expect(text(view)).toBe("uno $x$ due");
    while (redo(view)) await settle();
    expect(text(view)).toBe(last);
  });

  it("un blocco nuovo in fondo alla nota: annulla tutto e ripeti", async () => {
    const view = mount("uno\n\n/formula|", policy, breaks);
    runSlashAction(view, "markdown.mathblock", 5, 13);
    await type("a", "+", "b");
    const written = text(view);
    expect(written).toContain("a+b");
    while (undo(view)) await settle();
    expect(text(view)).toBe("uno\n\n/formula");
    while (redo(view)) await settle();
    expect(text(view)).toBe(written);
  });

  it("un esponente in fondo a una riga del blocco non è un indirizzo", async () => {
    const view = mount("$$\nx ^2|\n$$", policy, breaks);
    await open(view);
    await type("End", "+");
    await type("1");
    expect(text(view)).toBe("$$\nx ^2+1\n$$");
    expect(said).toEqual([]);
    expect(input()).not.toBeNull();
  });

  it("svuotata e riscritta, l'indirizzo del suo blocco torna", async () => {
    const view = mount("$x|$ ^ia", policy, breaks);
    await open(view);
    await type("End", "Backspace");
    await type("y");
    expect(text(view)).toBe("$y$ ^ia");
    await type("z");
    expect(text(view)).toBe("$yz$ ^ia");
  });
});
