// @vitest-environment happy-dom
// I tasti battuti in un campo di testo o di numero dentro la radice dell'editor
// non comandano il disegno: Canc, Backspace, le lettere degli strumenti, +,
// Ctrl+Z e Ctrl+A restano al campo, mentre Esc toglie ancora la selezione.

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";
import { SceneEngine } from "../scene/engine";
import { doc } from "../scene/test-support";
import { createDrawEditor, type DrawEditor } from "./editor";
import { toolSpec } from "./registry";
import { LAYER } from "./test-support";

const SOURCE = doc(
  `${LAYER}<rect id="oa1a1a1a1" x="10" y="10" width="40" height="30" fill="#3366aa"/>` +
    `<rect id="ob2b2b2b2" x="60" y="10" width="30" height="30" fill="#e69f00"/></g>`,
);

let host: HTMLElement;
let owner: Lifetime;
let editor: DrawEditor;
let field: HTMLInputElement;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  owner = openLifetime();
  editor = createDrawEditor(host, SceneEngine.open(SOURCE), owner);
  editor.setTool("select");
  editor.select(["oa1a1a1a1"]);
  field = document.createElement("input");
  field.type = "number";
  editor.element.append(field);
});

afterEach(() => {
  owner.close();
  host.remove();
});

function press(target: HTMLElement, key: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

describe("tasti battuti in un campo dentro l'editor", () => {
  it("Canc, Backspace, una lettera di strumento, +, Ctrl+Z e Ctrl+A non agiscono sul disegno", () => {
    // Una modifica al disegno, così Ctrl+Z avrebbe un passo da annullare.
    expect(editor.perform("draw.action.move", { op: "set", id: "oa1a1a1a1", attrs: { x: "20" } })).toBe(true);
    expect(editor.canUndo).toBe(true);
    expect(editor.selection).toEqual(["oa1a1a1a1"]);

    const textBefore = editor.engine.text;
    const toolBefore = editor.tool;
    const selectionBefore = [...editor.selection];
    const scaleBefore = editor.stage.camera.scale;
    const rectKey = toolSpec("rect").shortcut;

    const events = [
      press(field, "Delete"),
      press(field, "Backspace"),
      press(field, rectKey),
      press(field, "+"),
      press(field, "z", { ctrlKey: true }),
      press(field, "a", { ctrlKey: true }),
    ];

    for (const event of events) expect(event.defaultPrevented).toBe(false);
    expect(editor.engine.text).toBe(textBefore);
    expect(editor.tool).toBe(toolBefore);
    expect(editor.selection).toEqual(selectionBefore);
    expect(editor.stage.camera.scale).toBe(scaleBefore);
    expect(editor.canUndo).toBe(true);
  });

  it("lo stesso Canc dal foglio elimina ancora l'oggetto scelto", () => {
    const surface = host.querySelector<HTMLElement>(".draw-surface")!;
    const event = press(surface, "Delete");
    expect(event.defaultPrevented).toBe(true);
    expect(editor.engine.text).not.toContain("oa1a1a1a1");
    expect(editor.engine.text).toContain("ob2b2b2b2");
    expect(editor.selection).toEqual([]);
  });

  it("Esc dal campo toglie ancora la selezione", () => {
    const event = press(field, "Escape");
    expect(event.defaultPrevented).toBe(true);
    expect(editor.selection).toEqual([]);
  });

  it("una scorciatoia che toglie il campo dalla pagina passa al disegno", () => {
    const textBefore = editor.engine.text;
    expect(editor.perform("draw.action.move", { op: "set", id: "oa1a1a1a1", attrs: { x: "20" } })).toBe(true);
    expect(editor.engine.text).not.toBe(textBefore);

    const textarea = document.createElement("textarea");
    textarea.addEventListener("keydown", function () {
      this.remove();
    });
    editor.element.append(textarea);

    const event = press(textarea, "z", { ctrlKey: true });
    expect(event.defaultPrevented).toBe(true);
    expect(editor.engine.text).toBe(textBefore);
  });
});
