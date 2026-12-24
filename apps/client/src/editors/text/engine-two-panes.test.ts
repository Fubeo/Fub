// @vitest-environment happy-dom
// La stessa nota in due riquadri: l'annulla di uno non porta via ciò che
// l'altro ha scritto, e resta intero per ciò che l'altro non tocca.
import { afterEach, describe, expect, it } from "vitest";
import { EditorView } from "@codemirror/view";
import { createTextEngine, type TextEngine } from "./engine";

interface Pane {
  readonly ed: TextEngine;
  /// Una modifica come la fa la persona, un passo d'annulla per volta.
  type(from: number, to: number, insert: string): void;
}

const open: TextEngine[] = [];

afterEach(() => {
  for (const ed of open.splice(0)) ed.destroy();
  document.body.replaceChildren();
});

function panes(text: string): [Pane, Pane] {
  const made: Pane[] = [];
  for (const other of [1, 0]) {
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const ed = createTextEngine(parent, {
      onChange: (change) => made[other]!.ed.syncDoc({ text: change.text, operation: change.operation }),
      onSelectionChange: () => {},
    });
    open.push(ed);
    made.push({
      ed,
      type: (from, to, insert) => EditorView.findFromDOM(parent)!.dispatch({ changes: { from, to, insert } }),
    });
  }
  for (const pane of made) pane.ed.setDoc(text);
  return [made[0]!, made[1]!];
}

describe("annulla e ripeti con la stessa nota in due riquadri", () => {
  it("il testo scritto dentro ciò che un ripeti ha rimesso resta", () => {
    const [a, b] = panes("hello ");
    a.type(6, 6, "world");
    a.ed.undo();
    a.ed.redo();
    expect(b.ed.getDoc()).toBe("hello world");
    b.type(8, 8, "X");
    a.ed.undo();
    expect(a.ed.getDoc()).toBe("hello woXrld");
    expect(b.ed.getDoc()).toBe("hello woXrld");
  });

  it("il testo scritto dentro ciò che un annulla ha rimesso resta", () => {
    const [a, b] = panes("hello world");
    a.type(6, 11, "");
    a.ed.undo();
    b.type(8, 8, "X");
    a.ed.redo();
    expect(a.ed.getDoc()).toBe("hello woXrld");
    expect(b.ed.getDoc()).toBe("hello woXrld");
  });

  it("lo stesso quando il ripeti sostituisce, invece di togliere", () => {
    const [a, b] = panes("hello world");
    a.type(6, 11, "mondo");
    a.ed.undo();
    b.type(8, 8, "X");
    a.ed.redo();
    expect(a.ed.getDoc()).toContain("X");
    expect(b.ed.getDoc()).toBe(a.ed.getDoc());
  });

  it("una modifica dell'altro lontana lascia tutta la storia, annullata e ripetuta", () => {
    const [a, b] = panes("uno due tre");
    a.type(0, 3, "UNO");
    a.type(8, 11, "");
    a.type(4, 7, "DUE");
    for (let step = 0; step < 3; step += 1) expect(a.ed.undo()).toBe(true);
    for (let step = 0; step < 3; step += 1) expect(a.ed.redo()).toBe(true);
    expect(a.ed.getDoc()).toBe("UNO DUE ");
    b.type(0, 0, "> ");
    for (let step = 0; step < 3; step += 1) expect(a.ed.undo()).toBe(true);
    expect(a.ed.getDoc()).toBe("> uno due tre");
    for (let step = 0; step < 3; step += 1) expect(a.ed.redo()).toBe(true);
    expect(b.ed.getDoc()).toBe("> UNO DUE ");
  });

  it("dove non c'è più niente da ripetere, l'altro scrive senza togliere l'annulla", () => {
    const [a, b] = panes("uno due tre");
    a.type(8, 11, "");
    a.ed.undo();
    a.type(0, 0, "> ");
    b.type(12, 12, "X");
    expect(b.ed.getDoc()).toBe("> uno due trXe");
    expect(a.ed.undo()).toBe(true);
    expect(b.ed.getDoc()).toBe("uno due trXe");
  });

  it("nessuna sequenza di annulla e ripeti toglie una lettera dell'altro", () => {
    let seed = 7;
    const upTo = (max: number) => {
      seed = (Math.imul(seed, 1_103_515_245) + 12_345) >>> 0;
      return (seed >>> 8) % (max + 1);
    };
    for (let round = 0; round < 60; round += 1) {
      const [a, b] = panes("uno due tre quattro");
      let written = 0;
      for (let step = 0; step < 25; step += 1) {
        const text = a.ed.getDoc();
        const at = upTo(text.length);
        const move = upTo(5);
        if (move === 0) {
          b.type(at, at, "X");
          written += 1;
        } else if (move === 1) {
          a.type(at, at, "abc");
        } else if (move === 2) {
          const to = Math.min(text.length, at + 4);
          // Una X la toglie soltanto chi la cancella di sua mano.
          if (!text.slice(at, to).includes("X")) a.type(at, to, upTo(1) === 0 ? "" : "zz");
        } else if (move === 3) {
          a.ed.redo();
        } else {
          a.ed.undo();
        }
        expect(a.ed.getDoc()).toBe(b.ed.getDoc());
        expect(a.ed.getDoc().split("X").length - 1).toBe(written);
      }
    }
  });
});
