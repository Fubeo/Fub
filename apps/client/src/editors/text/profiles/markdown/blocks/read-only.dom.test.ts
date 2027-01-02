// @vitest-environment happy-dom
//
// La nota diventa in sola lettura (prestata a un'app, in chiusura) mentre un
// gesto sui blocchi è già cominciato: il rilascio non scrive più niente.
import { afterEach, describe, expect, it, vi } from "vitest";
import { markdown } from "@codemirror/lang-markdown";
import { history } from "@codemirror/commands";
import { Compartment, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { markdownGrammar } from "../grammar";
import { blocksMode } from "./index";
import { handlesView } from "./handles";
import { blockModel } from "./model";
import { parsedView } from "../test-support";

const DOC = "Uno\n\nDue\n\nTre";
const views: EditorView[] = [];
afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
  document.body.replaceChildren();
});

function open() {
  const writing = new Compartment();
  const view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc: DOC,
      extensions: [history(), markdown({ base: markdownGrammar }), writing.of([]), blocksMode({ page: () => "Nota" })],
    }),
  });
  parsedView(view);
  views.push(view);
  // Righe alte 20 px, dove happy-dom non misura niente.
  vi.spyOn(view, "lineBlockAt").mockImplementation((pos: number) => {
    const top = (view.state.doc.lineAt(pos).number - 1) * 20;
    return { from: 0, to: 0, top, bottom: top + 20, height: 20, type: 0, widget: null, widgetLineBreaks: 0 } as ReturnType<EditorView["lineBlockAt"]>;
  });
  const handles = view.plugin(handlesView)!;
  const first = view.state.field(blockModel).blocks[0]!;
  handles.shown = { from: first.from, depth: first.depth };
  return {
    view,
    handles,
    grip: view.dom.querySelector<HTMLElement>(".cm-fub-block-grip")!,
    lock: () => view.dispatch({ effects: writing.reconfigure(EditorState.readOnly.of(true)) }),
  };
}

/// Trascina «Uno» in fondo alla nota; `before` succede prima del rilascio.
function dragDown({ grip }: ReturnType<typeof open>, before: () => void): void {
  const send = (type: string, y: number) =>
    grip.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, clientX: 0, clientY: y }));
  send("pointerdown", 10);
  for (let y = 20; y <= 110; y += 10) send("pointermove", y);
  before();
  send("pointerup", 110);
}

describe("sola lettura arrivata a gesto cominciato", () => {
  it("il blocco lasciato torna a casa, e il testo non cambia", () => {
    const free = open();
    dragDown(free, () => {});
    expect(free.view.state.doc.toString(), "scrivibile, lo stesso gesto sposta").not.toBe(DOC);

    const locked = open();
    dragDown(locked, locked.lock);
    expect(locked.view.state.doc.toString()).toBe(DOC);
    expect(locked.handles.drag).toBeNull();
  });
});
