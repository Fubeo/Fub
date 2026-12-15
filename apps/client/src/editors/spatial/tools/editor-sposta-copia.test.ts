// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";
import { SceneEngine } from "../scene/engine";
import { createDrawEditor, type DrawEditor } from "./editor";
import { toScreen } from "../view";

const SOURCE = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" viewBox="0 0 200 200"><g id="l1" fub:layer="Livello 1"><rect id="r1" x="20" y="20" width="40" height="30" fill="#1f6fd0"/></g></svg>`;

let host: HTMLElement;
let owner: Lifetime;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  owner = openLifetime();
});

afterEach(() => {
  owner.close();
  host.remove();
});

function drag(editor: DrawEditor, from: [number, number], to: [number, number], alt = false, shift = false): void {
  const surface = host.querySelector<HTMLElement>(".draw-surface")!;
  const box = surface.getBoundingClientRect();
  const [sx1, sy1] = toScreen(editor.stage.camera, from);
  const [sx2, sy2] = toScreen(editor.stage.camera, to);
  surface.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, isPrimary: true, pointerId: 1, pointerType: "mouse", button: 0, buttons: 1, clientX: box.left + sx1, clientY: box.top + sy1, altKey: alt, shiftKey: shift }));
  surface.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, isPrimary: true, pointerId: 1, pointerType: "mouse", button: -1, buttons: 1, clientX: box.left + sx2, clientY: box.top + sy2, altKey: alt, shiftKey: shift }));
  surface.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, isPrimary: true, pointerId: 1, pointerType: "mouse", button: 0, buttons: 0, clientX: box.left + sx2, clientY: box.top + sy2, altKey: alt, shiftKey: shift }));
}

function ctrlD(): void {
  const surface = host.querySelector<HTMLElement>(".draw-surface")!;
  surface.focus();
  surface.dispatchEvent(new KeyboardEvent("keydown", { key: "d", ctrlKey: true, bubbles: true, cancelable: true }));
}

const spoken = (): string => (host.querySelector('.draw-editor > .sr-only[role="status"]')?.textContent ?? "").trim().toLowerCase();

describe("Semplice: Alt lascia una copia e Ctrl+D la ripete (Piano 8 T5)", () => {
  it("Alt al rilascio crea una copia in un solo passo di annulla e Ctrl+D la ripete", () => {
    const editor = createDrawEditor(host, SceneEngine.open(SOURCE), owner, { workspace: "simple" });
    editor.stage.setCamera({ scale: 1, tx: 0, ty: 0 });
    editor.setTool("select");
    editor.select(["r1"]);

    drag(editor, [30, 30], [70, 50], true);
    // Originale rimasto + 1 copia nuova
    expect((editor.engine.text.match(/<rect /g) ?? []).length).toBe(2);
    expect(editor.selection).toHaveLength(1);
    expect(editor.selection[0]).not.toBe("r1");

    // Ctrl+D ripete la copia allo stesso passo
    const surface = host.querySelector<HTMLElement>(".draw-surface")!;
    surface.dispatchEvent(new KeyboardEvent("keydown", { key: "d", ctrlKey: true, bubbles: true, cancelable: true }));
    expect((editor.engine.text.match(/<rect /g) ?? []).length).toBe(3);

    // Un Ctrl+Z toglie la seconda copia, un altro toglie la prima copia
    editor.undo();
    expect((editor.engine.text.match(/<rect /g) ?? []).length).toBe(2);
    editor.undo();
    expect((editor.engine.text.match(/<rect /g) ?? []).length).toBe(1);
  });

  it("Ctrl+D dopo una mossa senza Alt la ripete allo stesso passo, in un passo di annulla «Ripetuto lo spostamento»", () => {
    const editor = createDrawEditor(host, SceneEngine.open(SOURCE), owner, { workspace: "simple" });
    editor.stage.setCamera({ scale: 1, tx: 0, ty: 0 });
    editor.setTool("select");
    editor.select(["r1"]);
    drag(editor, [30, 30], [70, 50]);
    expect(editor.engine.text).toContain('transform="matrix(1 0 0 1 40 20)"');
    ctrlD();
    expect((editor.engine.text.match(/<rect /g) ?? []).length).toBe(1);
    expect(editor.engine.text).toContain('transform="matrix(1 0 0 1 80 40)"');
    editor.undo();
    expect(spoken()).toContain("ripetuto lo spostamento");
    expect(editor.engine.text).toContain('transform="matrix(1 0 0 1 40 20)"');
  });

  it("dopo una mossa il pulsante «Duplica» duplica: ripete solo Ctrl+D", () => {
    const editor = createDrawEditor(host, SceneEngine.open(SOURCE), owner, { workspace: "simple" });
    editor.stage.setCamera({ scale: 1, tx: 0, ty: 0 });
    editor.setTool("select");
    editor.select(["r1"]);
    drag(editor, [30, 30], [70, 50]);
    host.querySelector<HTMLButtonElement>('.draw-barretta [data-barretta="dup"]')!.click();
    expect((editor.engine.text.match(/<rect /g) ?? []).length).toBe(2);
    expect(editor.engine.text).not.toContain('transform="matrix(1 0 0 1 80 40)"');
  });

  it("Maiusc sposta dritto, sull'asse più lungo", () => {
    const editor = createDrawEditor(host, SceneEngine.open(SOURCE), owner, { workspace: "simple" });
    editor.stage.setCamera({ scale: 1, tx: 0, ty: 0 });
    editor.setTool("select");
    editor.select(["r1"]);
    drag(editor, [30, 30], [70, 42], false, true);
    expect(editor.engine.text).toContain('transform="matrix(1 0 0 1 40 0)"');
  });

  it("senza un'ultima mossa Ctrl+D nel Semplice duplica, come il prototipo, e un annulla azzera l'ultima mossa", () => {
    const editor = createDrawEditor(host, SceneEngine.open(SOURCE), owner, { workspace: "simple" });
    editor.stage.setCamera({ scale: 1, tx: 0, ty: 0 });
    editor.setTool("select");
    editor.select(["r1"]);
    const prima = editor.engine.text;
    ctrlD();
    expect((editor.engine.text.match(/<rect /g) ?? []).length).toBe(2);
    expect(spoken()).toContain("duplicato");
    editor.undo();
    expect(editor.engine.text).toBe(prima);
    editor.select(["r1"]);
    drag(editor, [30, 30], [70, 50], true);
    expect((editor.engine.text.match(/<rect /g) ?? []).length).toBe(2);
    editor.undo();
    expect(editor.engine.text).toBe(prima);
    // Dopo l'annulla Ctrl+D non ripete la copia spostata: duplica accanto.
    editor.select(["r1"]);
    ctrlD();
    expect(spoken()).toContain("duplicato");
    expect(editor.engine.text).not.toContain("matrix(1 0 0 1 40 20)");
  });

  it("Alt con uno spostamento nullo non copia e non cambia l'ultima mossa; cambiare strumento la azzera", () => {
    const editor = createDrawEditor(host, SceneEngine.open(SOURCE), owner, { workspace: "simple" });
    editor.stage.setCamera({ scale: 1, tx: 0, ty: 0 });
    editor.setTool("select");
    editor.select(["r1"]);
    drag(editor, [30, 30], [70, 50]);
    drag(editor, [70, 50], [70, 50], true);
    expect((editor.engine.text.match(/<rect /g) ?? []).length).toBe(1);
    ctrlD();
    expect(editor.engine.text).toContain('transform="matrix(1 0 0 1 80 40)"');
    editor.setTool("rect");
    editor.setTool("select");
    editor.select(["r1"]);
    ctrlD();
    expect(spoken()).toContain("duplicato");
  });

  it("la pastiglia segue lo spostamento coi valori della mossa e sparisce al rilascio", () => {
    const editor = createDrawEditor(host, SceneEngine.open(SOURCE), owner, { workspace: "simple" });
    editor.stage.setCamera({ scale: 1, tx: 0, ty: 0 });
    editor.setTool("select");
    editor.select(["r1"]);
    const surface = host.querySelector<HTMLElement>(".draw-surface")!;
    const box = surface.getBoundingClientRect();
    const at = (x: number, y: number) => {
      const [sx, sy] = toScreen(editor.stage.camera, [x, y]);
      return { clientX: box.left + sx, clientY: box.top + sy };
    };
    surface.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, isPrimary: true, pointerId: 1, pointerType: "mouse", button: 0, buttons: 1, ...at(30, 30) }));
    surface.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, isPrimary: true, pointerId: 1, pointerType: "mouse", button: -1, buttons: 1, ...at(18, 54.5) }));
    const pill = host.querySelector<HTMLElement>(".draw-move-pill")!;
    expect(pill.hidden).toBe(false);
    expect(pill.textContent).toBe("← 12  ↓ 24,5");
    expect(host.querySelector<HTMLElement>(".draw-move-hint")!.hidden).toBe(false);
    surface.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, isPrimary: true, pointerId: 1, pointerType: "mouse", button: 0, buttons: 0, ...at(18, 54.5) }));
    expect(pill.hidden).toBe(true);
    expect(host.querySelector<HTMLElement>(".draw-move-hint")!.hidden).toBe(true);
  });

  it("monta carta giorno/notte (T19) e invito foglio vuoto (T14) quando senza inchiostro", () => {
    const empty = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" viewBox="0 0 200 200"><g id="l1" fub:layer="Livello 1"></g></svg>`;
    const listeners = new Set<() => void>();
    let night = false;
    const editor = createDrawEditor(host, SceneEngine.open(empty), owner, {
      workspace: "simple",
      paperSource: {
        isNight: () => (night ? { paper: [32, 37, 34], edge: "#3d4640" } : null),
        onChange: (fn) => {
          listeners.add(fn);
          return () => listeners.delete(fn);
        },
      },
    });
    expect(editor.element.dataset.carta).toBe("giorno");
    const invite = host.querySelector<HTMLElement>(".draw-foglio-vuoto")!;
    expect(invite).not.toBeNull();
    expect(invite.hidden).toBe(false);
    expect(invite.textContent).toContain("Il foglio è vuoto");

    night = true;
    for (const fn of listeners) fn();
    expect(editor.element.dataset.carta).toBe("notte");
    expect(editor.element.style.getPropertyValue("--draw-paper")).toBe("rgb(32 37 34)");
  });
});
