// @vitest-environment happy-dom
// I suggerimenti del documento (T28): le situazioni nell'ordine del
// prototipo, nessuna voce senza il fuoco, la fonte chiusa allo smontaggio e
// un avviso per cambio di situazione, non per ogni cambio dello stato.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { currentHints, onHintsChanged, resetHintSources } from "../../core/hints";
import { INITIAL, viewsFixture, type ViewsFixture } from "./context.test-data";
import { DOC_HINTS, docHints, mountHints } from "./suggerimenti";

const keysOf = (state: Partial<typeof INITIAL>): string[] =>
  docHints({ ...INITIAL, ...state }).items.map((item) => ("command" in item ? item.command : item.keys.join("+")));

let fx: ViewsFixture;
beforeEach(() => {
  resetHintSources();
  fx = viewsFixture();
});
afterEach(() => fx.close());

describe("docHints", () => {
  it("un attrezzo in mano vince su tutto, poi Lettura, poi l'intestazione aperta", () => {
    expect(keysOf({ tool: "pen", mode: "lettura", hf: true })).toEqual(["p", "Shift-p", "e", "Shift-v", "Escape"]);
    expect(keysOf({ mode: "lettura", hf: true })).toEqual(["shell.doc.search", "Mod"]);
    expect(keysOf({ hf: true })).toEqual(["Escape"]);
    expect(keysOf({})).toEqual(["shell.doc.search"]);
    expect(docHints(INITIAL).id).toBe(DOC_HINTS);
  });
});

describe("mountHints", () => {
  it("senza il fuoco il documento non dice niente; col fuoco, le sue voci", () => {
    mountHints(fx.context);
    expect(currentHints()).toBeNull();
    fx.focus(true);
    fx.chrome.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    expect(currentHints()?.id).toBe(DOC_HINTS);
  });

  it("avvisa quando cambia la situazione, non per ogni cambio dello stato", () => {
    mountHints(fx.context);
    let told = 0;
    const off = onHintsChanged(() => told++);
    fx.context.state.set({ zoom: 1.5 });
    fx.context.state.set({ ink: "dark" });
    expect(told).toBe(0);
    fx.context.state.set({ mode: "lettura" });
    expect(told).toBe(1);
    off();
  });

  it("smontata chiude la sua fonte", () => {
    const dispose = mountHints(fx.context);
    fx.focus(true);
    expect(currentHints()?.id).toBe(DOC_HINTS);
    dispose();
    expect(currentHints()).toBeNull();
  });
});
