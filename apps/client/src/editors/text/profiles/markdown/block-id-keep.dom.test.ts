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
    // Due righe incollate sono lo stesso paragrafo: l'indirizzo va in fondo.
    expect(after("due ^id|", (view) => write(view, "a\nb", "input.paste"))).toBe("duea\nb| ^id");
    expect(after("due ^id|", (view) => write(view, "a\n\nb", "input.paste"))).toBe("duea ^id\n\nb|");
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

  it("una tabella tagliata a metà diventa testo del paragrafo, e lui va in fondo", () => {
    const view = mount("due ^id\n\n| a | b |\n| --- | --- |\n| 1 | 2 |", "mai", [8, 30]);
    back(view);
    expect(view.state.doc.toString()).toBe("due\n |\n| 1 | 2 | ^id");
  });

  it("una tabella che perde i trattini è un paragrafo, e il suo indirizzo ne va in fondo", () => {
    const view = mount("| a | b |\n| --- | --- |\n| 1 | 2 |\n\n^id\n\nuno\ndue", "mai", [16, 39]);
    write(view, "Z", "input.paste");
    expect(view.state.doc.toString()).toBe("| a | b |\n| --- Z\nuno\ndue\n\n^id");
  });

  it("se ne va col suo blocco, e non passa a un altro", () => {
    expect(after("⟦due ^id\n⟧uno", back)).toBe("|uno");
    expect(after("uno\n\nx| ^id", (view) => { back(view); back(view); back(view); })).toBe("uno|");
    // Riscritto, il blocco tiene il suo.
    expect(after("⟦due ^id⟧\nuno", z)).toBe("Z| ^id\nuno");
  });

  it("aspetta anche se un altro indirizzo allunga la nota rimasta", () => {
    const view = mount("- il solex\n⟦riga0 ^i0\n\nmarey ^i1⟧");
    canc(view);
    expect(show(view)).toBe("- il solex ^i0\n|");
    z(view);
    expect(show(view)).toBe("- il solex\nZ| ^i0");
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

  it("riunito il testo, passa in coda all'ultima riga del blocco", () => {
    expect(after("due\n\n^id\n\n|uno", back)).toBe("due\n|uno ^id");
    expect(after("due|\n\n^id\n\nuno", canc)).toBe("due|\nuno ^id");
    expect(after("du⟦e\n\n^id\n\nun⟧o", back)).toBe("du|o ^id");
    expect(after("du⟦e\n\n^id\n\nun⟧o", z)).toBe("duZ|o ^id");
  });

  it("sotto una tabella o un recinto resta una riga sua", () => {
    const end = TABLE.length;
    const inTable = (from: number, to: number, act: (view: EditorView) => void) => { const view = mount(TABLE, "mai", [from, to]); act(view); return view.state.doc.toString(); };
    expect(inTable(end - 3, end - 3, back)).toBe("| a |\n| - |\n| b |\nuno\n\n^id");
    expect(inTable(end - 2, end - 1, back)).toBe(TABLE.replace("uno", "uo"));
    expect(inTable(TABLE.indexOf("\n\n^id") + 1, end - 1, z)).toBe(TABLE.replace("uno", "Zo"));
    expect(after("```\nx\n```\n\n^id\n\n|uno", back)).toBe("```\nx\n```\n\n^id\n\n|uno");
    // Dalla riga vuota in mezzo si apre un paragrafo, staccato da tutti e due.
    for (const at of [0, 1]) expect(inTable(TABLE.indexOf("\n\n^id") + 5 + at, TABLE.indexOf("\n\n^id") + 5 + at, z)).toBe(TABLE.replace("uno", "Z\n\nuno"));
  });

  it("se ne va col suo blocco", () => {
    expect(after("⟦due\n\n^id\n\n⟧uno", back)).toBe("|uno");
    expect(after("prima\n\n⟦due\n\n^id⟧\n\nuno", back)).toBe("prima\n\n|\n\nuno");
  });
});

describe("ciò che si scrive arriva nella nota com'è", () => {
  const letters = (text: string) => (view: EditorView) => { for (const char of text) write(view, char); };
  const paste = (text: string) => (view: EditorView) => write(view, text, "input.paste");

  it("un indirizzo scritto a mano, lettera per lettera", () => {
    expect(after("casa|", letters(" ^25"))).toBe("casa ^25|");
    expect(after("casa|", letters(" ^iab"))).toBe("casa ^iab|");
    // Accanto a quello che c'è già: non se ne perde uno.
    expect(after("casa| ^ia", letters(" ^x"))).toBe("casa ^x| ^ia");
  });

  it("lo si vede finché il cursore non lascia la riga", () => {
    const view = mount("casa|\n\nmare");
    letters(" ^25")(view);
    expect(view.contentDOM.textContent).toContain("^25");
    back(view);
    write(view, "7");
    expect(show(view)).toBe("casa ^27|\n\nmare");
    view.dispatch({ selection: { anchor: 11 } });
    expect(view.contentDOM.textContent).not.toContain("^27");
    view.dispatch({ selection: { anchor: 4 } });
    z(view);
    expect(show(view)).toBe("casaZ| ^27\n\nmare");
  });

  it("incollato in mezzo a una riga perde soltanto l'indirizzo in coda", () => {
    expect(after("ca|sa ^ia", paste("nuovo ^ib"))).toBe("canuovo|sa ^ia");
    expect(after("ca|sa bella ^ia", paste("nuovo ^ib"))).toBe("canuovo|sa bella ^ia");
    expect(after("casa| ^ia", paste("uno ^ib"))).toBe("casauno| ^ia");
    expect(after("casa|", paste(" uno ^ib"))).toBe("casa uno ^ib|");
    expect(after("casa ^2\n\nmare|", paste(" dieci ^2"))).toBe("casa ^2\n\nmare dieci ^2|");
  });

  it("nel recinto che ciò che si incolla richiude resta sotto", () => {
    const code = (text: string) => `\`\`\`\nuno\n${text}`;
    expect(after(`${code("du⟦e\n\`\`\`⟧")}\n\n^ia\n\ntre`, paste("o\n```"))).toBe(`${code("duo\n\`\`\`|")}\n\n^ia\n\ntre`);
  });

  it("davanti a una tabella che gli si attacca resta al suo testo", () => {
    const view = mount("aaa aa\naaaa ^r1\n\n| bb | bbb |\n| --- | --- |\n| b | bb |", "mai", [7, 22]);
    write(view, "x = Q", "input.paste");
    expect(view.state.doc.toString()).toBe("aaa aa ^r1\nx = Q| bbb |\n| --- | --- |\n| b | bb |");
  });

  it("sotto un titolo ancora vuoto resta, se si scrive altrove", () => {
    expect(after("|casa\n\n#  ^t2", z)).toBe("Z|casa\n\n#  ^t2");
  });

  it("nemmeno nella formula che ciò che si incolla apre", () => {
    const block = "ccc\n\n$$\ndd ^u";
    expect(after(`⟦${block}⟧4\n$$`, paste(block))).toBe(`${block}|4\n$$`);
    expect(after("costo ⟦n⟧+1$", paste("$x ^2"))).toBe("costo $x ^2|+1$");
    expect(after("|4 dopo", paste("casa ^ia"))).toBe("casa|4 dopo");
  });

  it("nel codice e nelle formule non è un indirizzo", () => {
    expect(after("```\nx = a ^b|\n```", paste("\nx = a ^b"))).toBe("```\nx = a ^b\nx = a ^b|\n```");
    expect(after("```\nx = a ^b|\n```", z)).toBe("```\nx = a ^bZ|\n```");
    expect(after("$$\nx ^2|\n$$", (view) => write(view, "+"))).toBe("$$\nx ^2+|\n$$");
    expect(after("casa `a ^b|`", z)).toBe("casa `a ^bZ|`");
  });

  it("nemmeno se il parser non ci è ancora arrivato", () => {
    const before = "parola *corsiva* e **grassetta**\n\n".repeat(40_000);
    const view = mount("casa|");
    view.dispatch({ changes: { from: 0, to: 4, insert: `${before}\`\`\`\nx = a ^b\n\`\`\`` } });
    const at = view.state.doc.length - 4;
    view.dispatch({ selection: { anchor: at } });
    view.dispatch(view.state.update({ ...view.state.replaceSelection("Z"), userEvent: "input.type" }));
    expect(view.state.doc.sliceString(at - 8)).toBe("x = a ^bZ\n```");
  });

  it("sopra una scelta: gli indirizzi dei blocchi coperti se ne vanno con loro", () => {
    const note = "uno ^ia\n\ndue ^ib\n\ntre ^ic";
    expect(after(`⟦${note}⟧`, paste(note))).toBe(`${note}|`);
    expect(after(`⟦${note}⟧`, paste("a\n\nb"))).toBe("a\n\nb|");
    expect(after("un⟦o ^ia\n\ndue ^ib\n\ntr⟧e ^ic", paste("a\n\nb"))).toBe("una ^ia\n\nb|e ^ic");
  });

  it("un comando che scrive sa che cosa scrive", () => {
    expect(after("casa| ^ia", (view) => write(view, "\ncasa ^ia", "input"))).toBe("casa\ncasa ^ia| ^ia");
  });
});

it("un `^id` sotto un altro non è un indirizzo", () => {
  expect(after("casa\n\n^ia\n\n^ib|", z)).toBe("casa\n\n^ia\n\n^ibZ|");
});

it("da solo sull'ultima riga del paragrafo resta dov'è", () => {
  expect(after("ca|sa\n ^id\n\nmare", z)).toBe("caZ|sa\n ^id\n\nmare");
});

it("a vista è testo come il resto", () => {
  const view = mount("due ^id|", "elemento");
  z(view);
  expect(show(view)).toBe("due ^idZ|");
});
