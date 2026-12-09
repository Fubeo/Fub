// @vitest-environment happy-dom
// La spiegazione di una voce: sotto il nome dove non c'è una scorciatoia,
// come il prototipo; con la scorciatoia la sente soltanto chi ascolta.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeContextMenu, showContextMenu } from "./menu";

const at = (): MouseEvent => new MouseEvent("contextmenu", { clientX: 10, clientY: 10 });
const buttons = (): HTMLButtonElement[] => [...document.querySelectorAll<HTMLButtonElement>("#context-menu button")];

describe("la spiegazione di una voce", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.replaceChildren();
  });

  afterEach(() => {
    closeContextMenu();
    vi.useRealTimers();
  });

  it("va sotto il nome solo dove non c'è una scorciatoia, una striscia o un percorso", () => {
    showContextMenu(at(), [
      { label: "Blocco sincronizzato", description: "lo stesso blocco in più note", run: () => {} },
      { label: "Commenta", description: "apre la discussione", hint: "Ctrl+Alt+M", run: () => {} },
      { label: "Aurora", description: "Colori vivi", swatches: ["#15122c"], run: () => {} },
      { label: "Spenta", description: "Prima seleziona una cella", hint: "Ctrl+B", disabled: true },
    ]);
    const items = buttons();
    // Nome e spiegazione in una griglia, figlia della voce: la voce resta una riga.
    expect(items.map((item) => item.querySelector(":scope > .menu-text") !== null)).toEqual([true, false, false, false]);
    expect([...items[0]!.querySelector(".menu-text")!.children].map((part) => part.textContent))
      .toEqual(["Blocco sincronizzato", "lo stesso blocco in più note"]);
    // Con la scorciatoia la spiegazione la sente soltanto chi ascolta; spenta, si vede sempre.
    expect(items.map((item) => item.querySelector(".menu-description")!.classList.contains("menu-quiet")))
      .toEqual([false, true, false, false]);
  });

  it("su una scelta, la spunta resta in fondo alla voce e il nome accessibile non cambia", () => {
    showContextMenu(at(), [{ label: "Lettura", description: "senza le maniglie", choice: "radio", checked: true, run: () => {} }]);
    const item = buttons()[0]!;
    expect([...item.children].map((part) => part.className.split(" ").find((name) => name.startsWith("menu-"))))
      .toEqual(["menu-text", "menu-check"]);
    expect(item.textContent).toBe("Letturasenza le maniglie✓");
  });

  it("una nota è testo grigio in cima: non è una voce, le frecce la saltano, sparisce mentre si cerca", () => {
    const run = vi.fn();
    showContextMenu(at(), [
      { label: "12 parole · Salvato", note: true },
      { label: "Dividi a destra", separator: true, run },
    ], { search: true });
    const note = document.querySelector("#context-menu .menu-note");
    expect(note?.textContent).toBe("12 parole · Salvato");
    expect(note?.tagName).toBe("DIV");
    expect(buttons().map((item) => item.textContent)).toEqual(["Dividi a destra"]);
    expect(document.querySelector("#context-menu .menu-separator")).not.toBeNull();
    const described = document.querySelector('#context-menu[role="menu"], #context-menu [role="menu"]');
    expect(described?.getAttribute("aria-describedby")).toBe(note?.id);
  });

  it("la ricerca non trova la nota: cercarne le parole dice che non c'è nulla", () => {
    showContextMenu(at(), [
      { label: "12 parole · Salvato", note: true },
      { label: "Dividi a destra", run: vi.fn() },
    ], { search: true });
    for (const ch of "parole") {
      (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key: ch, bubbles: true, cancelable: true }));
    }
    expect(document.querySelector("#context-menu .menu-note")).toBeNull();
    expect(buttons().map((item) => item.textContent)).not.toContain("12 parole · Salvato");
    expect(document.querySelector("#context-menu .menu-empty")).not.toBeNull();
  });
});
