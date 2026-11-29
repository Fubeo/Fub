// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { markdown } from "@codemirror/lang-markdown";
import { history } from "@codemirror/commands";
import { EditorState } from "@codemirror/state";
import { EditorView, runScopeHandlers } from "@codemirror/view";
import { markdownGrammar } from "../grammar";
import { blocksMode } from "./index";
import { parsedView } from "../test-support";

// Eliminare un blocco (blocchi #31, #47, #48): il blocco va via con un avviso
// «Eliminato» che ha «Annulla», come nel prototipo (2898, 2901–2907, 4416).

const notices = vi.hoisted(() => ({ calls: [] as { message: string; action?: { label: string; run: () => void } }[] }));
vi.mock("../../../../../ui/notify", () => ({
  notify: (message: string, _tone: string, action?: { label: string; run: () => void }) => notices.calls.push({ message, action }),
}));

const views: EditorView[] = [];
beforeEach(() => { notices.calls.length = 0; });
afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
  document.body.replaceChildren();
});

function mount(doc: string, anchor: number): EditorView {
  const view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc,
      selection: { anchor },
      extensions: [history(), markdown({ base: markdownGrammar }), blocksMode({ page: () => "Nota" })],
    }),
  });
  parsedView(view);
  views.push(view);
  return view;
}

const press = (view: EditorView, key: string) => runScopeHandlers(view, new KeyboardEvent("keydown", { key }), "editor");
const last = () => notices.calls[notices.calls.length - 1]!;

describe("eliminare un blocco dice «Eliminato» con «Annulla»", () => {
  const DOC = "Primo.\n\nSecondo.\n\nTerzo.";

  it.each(["Delete", "Backspace"])("%s sul blocco scelto: avviso col nome del blocco, e «Annulla» lo rimette", (key) => {
    const view = mount(DOC, DOC.indexOf("Secondo"));
    expect(press(view, "Escape")).toBe(true);
    expect(press(view, key)).toBe(true);
    expect(view.state.doc.toString()).toBe("Primo.\n\nTerzo.");
    expect(last().message).toBe("Eliminato: Testo.");
    expect(last().action?.label).toBe("Annulla");
    last().action!.run();
    expect(view.state.doc.toString()).toBe(DOC);
  });

  it("l'ultimo blocco della nota torna con le sue righe vuote", () => {
    const view = mount(DOC, DOC.indexOf("Terzo"));
    press(view, "Escape");
    press(view, "Delete");
    expect(view.state.doc.toString()).toBe("Primo.\n\nSecondo.");
    last().action!.run();
    expect(view.state.doc.toString()).toBe(DOC);
  });

  it("l'unico blocco della nota: la nota resta vuota e «Annulla» la riporta", () => {
    const view = mount("Solo.", 0);
    press(view, "Escape");
    press(view, "Delete");
    expect(view.state.doc.toString()).toBe("");
    last().action!.run();
    expect(view.state.doc.toString()).toBe("Solo.");
  });

  it("«Annulla» dopo aver scritto altro rimette il blocco al suo posto e non tocca il testo nuovo", () => {
    const view = mount(DOC, DOC.indexOf("Secondo"));
    press(view, "Escape");
    press(view, "Delete");
    view.dispatch({ changes: { from: 0, insert: "Nuovo. " }, userEvent: "input.type" });
    view.dispatch({ changes: { from: view.state.doc.length, insert: " Fine." }, userEvent: "input.type" });
    last().action!.run();
    expect(view.state.doc.toString()).toBe("Nuovo. Primo.\n\nSecondo.\n\nTerzo. Fine.");
  });

  it("«Annulla» premuto due volte rimette il blocco una volta sola", () => {
    const view = mount(DOC, DOC.indexOf("Secondo"));
    press(view, "Escape");
    press(view, "Delete");
    const action = last().action!;
    action.run();
    action.run();
    expect(view.state.doc.toString()).toBe(DOC);
  });

  it("due blocchi scelti: «Eliminati 2 blocchi.»", () => {
    const view = mount(DOC, DOC.indexOf("Primo"));
    press(view, "Escape");
    runScopeHandlers(view, new KeyboardEvent("keydown", { key: "ArrowDown", shiftKey: true }), "editor");
    press(view, "Delete");
    expect(view.state.doc.toString()).toBe("Terzo.");
    expect(last().message).toBe("Eliminati 2 blocchi.");
    last().action!.run();
    expect(view.state.doc.toString()).toBe(DOC);
  });
});
