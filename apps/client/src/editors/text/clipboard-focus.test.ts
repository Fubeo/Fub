// @vitest-environment happy-dom
// Taglia e incolla quando la selezione di testo è rimasta nell'editor ma il
// fuoco è altrove: il testo non cambia, e l'evento arriva a chi ha il fuoco.

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { EditorView } from "@codemirror/view";
import { EditorState } from "@codemirror/state";
import { clipboardNeedsFocus } from "./clipboard-focus";

let view: EditorView;
let drawing: HTMLElement;
let reached: string[];
const heard = (event: Event): void => void reached.push(event.type);

/// Un evento degli appunti come lo manda il browser (`trusted`) o l'app.
function send(type: "cut" | "paste", trusted: boolean): void {
  const data = new DataTransfer();
  if (type === "paste") data.setData("text/plain", "<svg/>");
  const event = new ClipboardEvent(type, { clipboardData: data, bubbles: true, cancelable: true });
  Object.defineProperty(event, "isTrusted", { value: trusted });
  view.contentDOM.dispatchEvent(event);
}

beforeEach(() => {
  reached = [];
  drawing = document.createElement("div");
  drawing.tabIndex = 0;
  document.body.append(drawing);
  view = new EditorView({
    state: EditorState.create({ doc: "testo", selection: { anchor: 5 }, extensions: [clipboardNeedsFocus()] }),
    parent: document.body,
  });
  document.addEventListener("cut", heard);
  document.addEventListener("paste", heard);
});

afterEach(() => {
  document.removeEventListener("cut", heard);
  document.removeEventListener("paste", heard);
  view.destroy();
  drawing.remove();
});

describe("taglia e incolla col fuoco altrove", () => {
  it("non scrive l'incolla di un altro, che arriva alla pagina", () => {
    drawing.focus();
    send("paste", true);
    expect(view.state.doc.toString()).toBe("testo");
    expect(reached).toEqual(["paste"]);
  });

  it("non taglia per un altro", () => {
    view.contentDOM.focus();
    view.dispatch({ selection: { anchor: 0, head: 5 } });
    drawing.focus();
    send("cut", true);
    expect(view.state.doc.toString()).toBe("testo");
    expect(reached).toEqual(["cut"]);
  });

  it("incolla col fuoco nell'editor, o senza fuoco da nessuna parte", () => {
    view.contentDOM.focus();
    send("paste", true);
    expect(view.state.doc.toString()).toBe("testo<svg/>");
    view.contentDOM.blur();
    send("paste", true);
    expect(view.state.doc.toString()).toBe("testo<svg/><svg/>");
  });

  it("incolla quando lo chiede l'app, anche col fuoco in un menu", () => {
    drawing.focus();
    send("paste", false);
    expect(view.state.doc.toString()).toBe("testo<svg/>");
  });
});
