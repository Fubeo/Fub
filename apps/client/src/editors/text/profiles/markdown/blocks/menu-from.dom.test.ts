// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { markdown } from "@codemirror/lang-markdown";
import { history } from "@codemirror/commands";
import { EditorState, Prec, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { markdownGrammar } from "../grammar";
import { livePreview } from "../livepreview";
import { liveReveal } from "../../../live-reveal";
import { blockIdMarks } from "../block-id";
import { blocksMode } from "./index";
import { blockSelection } from "./selection";
import { openBlockMenu } from "./menu-from";
import { closeContextMenu } from "../../../../../ui/menu";
import { parsedView } from "../test-support";

// «Trasforma» della mini-barra apre il menu del blocco, come nel prototipo
// (`turn`, riga 3213, chiama `blockMenu`): `docs/misure/gesti-editor/
// scrittura.md`, riga 79.

const views: EditorView[] = [];
afterEach(() => {
  closeContextMenu();
  for (const view of views.splice(0)) view.destroy();
  document.body.replaceChildren();
});

function mount(doc: string, blocks = true): EditorView {
  const extensions: Extension[] = [
    history(),
    markdown({ base: markdownGrammar }),
    livePreview({ openWikilink() {}, searchTag() {} }),
    Prec.highest(liveReveal.of("mai")),
    blockIdMarks,
  ];
  if (blocks) extensions.push(blocksMode({ page: () => "Nota", notify: vi.fn() }));
  const view = new EditorView({ parent: document.body, state: EditorState.create({ doc, extensions }) });
  parsedView(view);
  views.push(view);
  return view;
}

const BOX = { left: 40, top: 100, right: 120, bottom: 124 };
const item = (label: string) =>
  [...document.querySelectorAll<HTMLElement>("#context-menu [role^=menuitem]")].find((each) => each.querySelector(".menu-label")?.textContent === label);
const labels = () => [...document.querySelectorAll<HTMLElement>("#context-menu [role^=menuitem] .menu-label")].map((label) => label.textContent);

describe("il menu del blocco aperto da «Trasforma» della mini-barra", () => {
  it("è il menu della maniglia per il blocco della selezione, e aprirlo non tocca il testo", () => {
    const doc = "Uno\n\nDue parole\n\nTre";
    const view = mount(doc);
    const at = doc.indexOf("parole");
    view.dispatch({ selection: { anchor: at, head: at + "parole".length } });
    const closed = vi.fn();
    const spy = vi.spyOn(view, "dispatch");
    expect(openBlockMenu(view, BOX, closed)).toBe(true);
    expect(spy, "nessuna transazione all'apertura").not.toHaveBeenCalled();
    spy.mockRestore();
    expect(labels().slice(0, 2)).toEqual(["Trasforma in", "Colore"]);
    expect(labels()).toContain("Elimina");
    // La selezione resta quella scelta: niente blocchi presi.
    expect(view.state.selection.main.from).toBe(at);
    expect(view.state.field(blockSelection)).toBeNull();
    closeContextMenu();
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it("le voci agiscono sul blocco della selezione, byte per byte", () => {
    const doc = "Uno\n\nDue parole\n\nTre";
    const view = mount(doc);
    const at = doc.indexOf("parole");
    view.dispatch({ selection: { anchor: at, head: at + 3 } });
    const closed = vi.fn();
    expect(openBlockMenu(view, BOX, closed)).toBe(true);
    item("Duplica")!.click();
    expect(view.state.doc.toString()).toBe("Uno\n\nDue parole\n\nDue parole\n\nTre");
    expect(closed).toHaveBeenCalled();
    view.dispatch({ selection: { anchor: doc.indexOf("Tre") + 1 + "Due parole\n\n".length } });
    expect(openBlockMenu(view, BOX, vi.fn())).toBe(true);
    item("Elimina")!.click();
    expect(view.state.doc.toString()).toBe("Uno\n\nDue parole\n\nDue parole");
  });

  it("coi blocchi spenti non apre niente e lo dice: chi chiama apre il suo menu", () => {
    const view = mount("Uno\n\nDue", false);
    view.dispatch({ selection: { anchor: 6 } });
    const closed = vi.fn();
    expect(openBlockMenu(view, BOX, closed)).toBe(false);
    expect(document.querySelector("#context-menu")).toBeNull();
    expect(closed).not.toHaveBeenCalled();
  });
});
