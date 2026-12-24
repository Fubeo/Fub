// @vitest-environment happy-dom
// L'incolla con la formattazione quando il convertitore non è ancora arrivato:
// il testo entra dopo, e nel frattempo la nota può essere cambiata di stato.
import { expect, it, vi } from "vitest";
import { EditorView } from "@codemirror/view";
import { createTextEngine } from "../../engine";
import { markdownPaste } from "./paste";

const gate = vi.hoisted(() => {
  let open = () => {};
  const opened = new Promise<void>((resolve) => { open = resolve; });
  return { opened, open: () => open() };
});
vi.mock("turndown", async (actual) => {
  await gate.opened;
  return actual();
});

function pasted(doc: string) {
  const parent = document.createElement("div");
  document.body.append(parent);
  const changes: string[] = [];
  const engine = createTextEngine(parent, {
    onChange: (change) => changes.push(change.text),
    onSelectionChange() {},
    extensions: () => [markdownPaste],
  });
  engine.setDoc(doc);
  const view = EditorView.findFromDOM(parent)!;
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", {
    value: { getData: (type: string) => (type === "text/html" ? "<b>nuovo</b>" : type === "text/plain" ? "nuovo" : "") },
  });
  view.contentDOM.dispatchEvent(event);
  return { engine, view, changes, event };
}

it("il testo che arriva tardi entra solo in un editor montato e che si può scrivere", async () => {
  const open = pasted("");
  const locked = pasted("scritto");
  const closed = pasted("scritto");
  expect(open.event.defaultPrevented).toBe(true);
  locked.engine.setReadOnly(true);
  closed.engine.destroy();
  gate.open();
  await vi.waitFor(() => expect(open.engine.getDoc()).toBe("**nuovo**"));
  expect(locked.engine.getDoc()).toBe("scritto");
  expect(locked.changes).toEqual([]);
  expect(closed.view.state.doc.toString()).toBe("scritto");
  expect(closed.changes).toEqual([]);
  open.engine.destroy();
  locked.engine.destroy();
  document.body.replaceChildren();
});
