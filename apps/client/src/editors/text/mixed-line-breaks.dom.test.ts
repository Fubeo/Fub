// @vitest-environment happy-dom
// Una nota con a capo misti (CRLF e LF nello stesso file): finché non la si
// tocca il file resta com'è, e le posizioni che l'editor dà ai comandi si
// contano sui suoi byte.
import { afterEach, describe, expect, it } from "vitest";
import { EditorView } from "@codemirror/view";
import { createTextEngine, type TextEngine } from "./engine";

const open: TextEngine[] = [];
afterEach(() => {
  for (const ed of open.splice(0)) ed.destroy();
  document.body.replaceChildren();
});

function engine(text: string): { ed: TextEngine; view: EditorView; written: string[] } {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const written: string[] = [];
  const ed = createTextEngine(parent, { onChange: (change) => written.push(change.text), onSelectionChange: () => {} });
  open.push(ed);
  ed.setDoc(text);
  return { ed, view: EditorView.findFromDOM(parent)!, written };
}

const MIXED = "è uno\r\ndue\ntre\r\nquattro\n";
const bytes = (text: string) => new TextEncoder().encode(text).length;
const select = (view: EditorView, words: string) => {
  const from = view.state.doc.toString().indexOf(words);
  view.dispatch({ selection: { anchor: from, head: from + words.length } });
};

describe("una nota con a capo misti", () => {
  it("la selezione dice i byte e le parole del file", () => {
    const { ed, view } = engine(MIXED);
    select(view, "tre\nquattro");
    const start = bytes(MIXED.slice(0, MIXED.indexOf("tre")));
    expect(ed.selections().primary).toEqual({ start, end: start + bytes("tre\r\nquattro"), text: "tre\r\nquattro" });
    expect(ed.getDoc()).toBe(MIXED);
  });

  it("un salto a un byte del file arriva alla sua riga", () => {
    const { ed, view } = engine(MIXED);
    ed.revealByteOffset(bytes(MIXED.slice(0, MIXED.indexOf("quattro"))));
    expect(view.state.selection.main.head).toBe(view.state.doc.toString().indexOf("quattro"));
  });

  it("dopo una modifica il testo è tutto LF, e così le posizioni", () => {
    const { ed, view, written } = engine(MIXED);
    view.dispatch({ changes: { from: 0, insert: "X" } });
    const now = `X${MIXED.replace(/\r\n/g, "\n")}`;
    expect(written).toEqual([now]);
    expect(ed.getDoc()).toBe(now);
    select(view, "quattro");
    expect(ed.selections().primary.start).toBe(bytes(now.slice(0, now.indexOf("quattro"))));
  });

  it("segue il file che cambia da fuori, anche nei soli a capo", () => {
    const { ed, view } = engine("uno\ndue\n");
    ed.syncDoc(MIXED);
    select(view, "quattro");
    expect(ed.selections().primary.start).toBe(bytes(MIXED.slice(0, MIXED.indexOf("quattro"))));
    const plain = MIXED.replace(/\r\n/g, "\n");
    ed.syncDoc(plain);
    expect(ed.getDoc()).toBe(plain);
    expect(ed.selections().primary.start).toBe(bytes(plain.slice(0, plain.indexOf("quattro"))));
    const windows = plain.replace(/\n/g, "\r\n");
    ed.syncDoc(windows);
    expect(ed.selections().primary).toMatchObject({ start: bytes(windows.slice(0, windows.indexOf("quattro"))), text: "quattro" });
  });

  it("tutta CRLF che diventa mista: il testo e le posizioni sono quelli del file", () => {
    const { ed, view } = engine("uno\r\ndue\r\ntre");
    ed.syncDoc("uno\r\ndue\ntre");
    select(view, "tre");
    expect(ed.getDoc()).toBe("uno\r\ndue\ntre");
    expect(ed.selections().primary.start).toBe(9);
  });
});
