// @vitest-environment happy-dom
// Le forme del Semplice che fa solo il motore (Piano 8 T4): rettangolo arrotondato,
// poligono e stella. Senza motore restano spente, e sceglierle dice perché.

import { describe, expect, it } from "vitest";
import type { MotoreDelDisegno } from "../motore/gesti";
import { banco, mount, spoken, SOURCE } from "./editor-test-support";

function motoreIn(stato: () => "spento" | "apertura"): MotoreDelDisegno {
  return {
    adesso: () => (stato() === "apertura" ? "apertura" : null),
    pronta: async () => null,
    assente: () => (stato() === "spento" ? { kind: "assente", perche: "spento" } : null),
    riapri: () => {},
    perdite: () => null,
    trovate: () => {},
    quandoCambia: () => () => {},
  } as MotoreDelDisegno;
}

describe("forme del Semplice che vogliono il motore", () => {
  it("col motore spento il poligono non si sceglie, e lo si dice", () => {
    mount(SOURCE, { workspace: "simple", motore: motoreIn(() => "spento") });
    banco.editor.setTool("rect");
    banco.editor.setTool("polygon");
    expect(banco.editor.tool).toBe("rect");
    expect(spoken()).toBe("Poligono è spento: vuole il motore del disegno, che ora non c’è.");
    // Gli strumenti che non vogliono il motore restano quelli di sempre.
    banco.editor.setTool("ellipse");
    expect(banco.editor.tool).toBe("ellipse");
  });

  it("col motore che si apre la stella si sceglie: il primo gesto aspetta lui", () => {
    let stato: "spento" | "apertura" = "spento";
    mount(SOURCE, { workspace: "simple", motore: motoreIn(() => stato) });
    banco.editor.setTool("star");
    expect(banco.editor.tool).not.toBe("star");
    stato = "apertura";
    banco.editor.setTool("star");
    expect(banco.editor.tool).toBe("star");
  });
});
