// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { cursorLineEnd, deleteCharBackward, deleteCharForward, insertNewlineAndIndent, undo } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { EditorSelection, Prec } from "@codemirror/state";
import { type EditorView, runScopeHandlers } from "@codemirror/view";
import { createTextEngine } from "../../engine";
import { liveReveal, type RevealPolicy } from "../../live-reveal";
import { blockIdMarks } from "./block-id";
import { markdownGrammar } from "./grammar";
import { livePreview } from "./livepreview";
import { parsedView } from "./test-support";

// L'indirizzo nascosto di un blocco quando si scrive e si cancella lì accanto.
// `|` è il cursore, `⟦…⟧` una scelta.

const done: (() => void)[] = [];
afterEach(() => { for (const close of done.splice(0)) close(); });

/// `at` dà il cursore a parte, dove le barre sono di una tabella.
function mount(spec: string, policy: RevealPolicy = "mai", at?: readonly [number, number]): EditorView {
  const parent = document.createElement("div");
  document.body.append(parent);
  const engine = createTextEngine(parent, {
    onChange() {}, onSelectionChange() {},
    extensions: () => [markdown({ base: markdownGrammar }), Prec.highest(liveReveal.of(policy)), livePreview({ openWikilink() {}, searchTag() {} }), blockIdMarks],
  });
  done.push(() => { engine.destroy(); parent.remove(); });
  const from = at?.[0] ?? spec.search(/[|⟦]/);
  const to = at?.[1] ?? (spec.includes("⟧") ? spec.indexOf("⟧") - 1 : from);
  engine.setDoc(at ? spec : spec.replace(/[|⟦⟧]/g, ""));
  const view = parsedView(parent);
  view.dispatch({ selection: EditorSelection.single(from, to) });
  return view;
}
function show(view: EditorView): string {
  const { head } = view.state.selection.main;
  const text = view.state.doc.toString();
  return `${text.slice(0, head)}|${text.slice(head)}`;
}
function press(view: EditorView, key: "Backspace" | "Delete"): void {
  if (!runScopeHandlers(view, new KeyboardEvent("keydown", { key }), "editor")) (key === "Delete" ? deleteCharForward : deleteCharBackward)(view);
  parsedView(view);
}
function write(view: EditorView, text: string, userEvent = "input.type"): void {
  view.dispatch(view.state.update({ ...view.state.replaceSelection(text), userEvent }));
  parsedView(view);
}
const after = (spec: string, act: (view: EditorView) => void) => { const view = mount(spec); act(view); return show(view); };
const back = (view: EditorView) => press(view, "Backspace");
const canc = (view: EditorView) => press(view, "Delete");
const z = (view: EditorView) => write(view, "Z");

describe("in coda alla riga", () => {
  it("si scrive in fondo al testo, prima o dopo l'indirizzo che non si vede", () => {
    expect(after("due| ^id\nsotto", z)).toBe("dueZ| ^id\nsotto");
    expect(after("due ^id|\nsotto", z)).toBe("dueZ| ^id\nsotto");
    expect(after("du|e ^id\nsotto", (view) => { cursorLineEnd(view); z(view); z(view); })).toBe("dueZZ| ^id\nsotto");
    expect(after("due ^id|", (view) => write(view, "a\nb", "input.paste"))).toBe("duea ^id\nb|");
  });

  it("Invio in fondo lo lascia al blocco finito, in mezzo alla seconda metà", () => {
    expect(after("due| ^id\n\nuno", insertNewlineAndIndent)).toBe("due ^id\n|\n\nuno");
    expect(after("due ^id|\n\nuno", insertNewlineAndIndent)).toBe("due ^id\n|\n\nuno");
    expect(after("du|e ^id", insertNewlineAndIndent)).toBe("du\n|e ^id");
    expect(after("- due| ^id", (view) => write(view, "\n- ", "input"))).toBe("- due ^id\n- |");
  });

  it("segue la riga tirata su e ciò che resta di una scelta", () => {
    expect(after("due ^id\n|uno", back)).toBe("due|uno ^id");
    expect(after("due| ^id\nuno", canc)).toBe("due|uno ^id");
    expect(after("du⟦e ^id\nun⟧o", back)).toBe("du|o ^id");
    expect(after("du⟦e ^id\nun⟧o", z)).toBe("duZ|o ^id");
    expect(after("du⟦e ^id⟧\nuno", back)).toBe("du| ^id\nuno");
  });

  it("se ne va col suo blocco, e non passa a un altro", () => {
    expect(after("⟦due ^id\n⟧uno", back)).toBe("|uno");
    expect(after("uno\n\nx| ^id", (view) => { back(view); back(view); back(view); })).toBe("uno|");
    // Riscritto, il blocco tiene il suo.
    expect(after("⟦due ^id⟧\nuno", z)).toBe("Z| ^id\nuno");
  });

  it("due indirizzi: un tasto non ne perde uno; una scelta tiene l'ultimo", () => {
    expect(after("due ^id\n|uno ^b", back)).toBe("due ^id\n|uno ^b");
    expect(after("du⟦e ^id\nun⟧o ^b", back)).toBe("du|o ^b");
    expect(after("du⟦e ^id\nun⟧o ^b", z)).toBe("duZ|o ^b");
  });

  it("si annulla in un passo", () => {
    const view = mount("due ^id\n|uno");
    back(view);
    undo(view);
    expect(view.state.doc.toString()).toBe("due ^id\nuno");
  });
});

describe("su una riga sua", () => {
  const TABLE = "| a |\n| - |\n| b |\n\n^id\n\nuno";
  it("ciò che si scrive accanto è il paragrafo dopo, senza perdere una lettera", () => {
    for (const spec of ["due\n\n^id|\n\nuno", "due\n|\n^id\n\nuno", "due\n\n|^id\n\nuno"]) {
      expect(after(spec, (view) => { z(view); z(view); })).toBe("due\n\n^id\n\nZZ|\n\nuno");
      expect(after(spec, (view) => { write(view, "\n", "input"); z(view); }), spec).toBe("due\n\n^id\n\nZ|\n\nuno");
    }
  });

  it("riunito il testo, passa in coda alla riga del blocco", () => {
    expect(after("due\n\n^id\n\n|uno", back)).toBe("due ^id\n|uno");
    expect(after("due|\n\n^id\n\nuno", canc)).toBe("due| ^id\n\nuno");
    expect(after("du⟦e\n\n^id\n\nun⟧o", back)).toBe("du|o ^id");
    expect(after("du⟦e\n\n^id\n\nun⟧o", z)).toBe("duZ|o ^id");
  });

  it("sotto una tabella o un recinto resta una riga sua", () => {
    const end = TABLE.length;
    const inTable = (from: number, to: number, act: (view: EditorView) => void) => { const view = mount(TABLE, "mai", [from, to]); act(view); return view.state.doc.toString(); };
    expect(inTable(end - 3, end - 3, back)).toBe(TABLE);
    expect(inTable(end - 2, end - 1, back)).toBe(TABLE.replace("uno", "uo"));
    expect(inTable(TABLE.indexOf("\n\n^id") + 1, end - 1, z)).toBe(TABLE.replace("uno", "Zo"));
    expect(after("```\nx\n```\n\n^id\n\n|uno", back)).toBe("```\nx\n```\n\n^id\n\n|uno");
  });

  it("se ne va col suo blocco", () => {
    expect(after("⟦due\n\n^id\n\n⟧uno", back)).toBe("|uno");
    expect(after("prima\n\n⟦due\n\n^id⟧\n\nuno", back)).toBe("prima\n\n|\n\nuno");
  });
});

it("a vista è testo come il resto", () => {
  const view = mount("due ^id|", "elemento");
  z(view);
  expect(show(view)).toBe("due ^idZ|");
});
