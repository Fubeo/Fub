// @vitest-environment happy-dom
//
// UX-200: un menu aperto dall'albero (tasto destro su una cartella, «Nuovo»,
// «Ordina», il menu del vault) restava appeso dopo un clic fuori che qualcuno
// fermava (la freccia di una cartella fa `stopPropagation`), o dopo una
// scorciatoia che cambia la vista (Ctrl+N, Ctrl+W, Ctrl+Z). Si chiudeva solo
// con Esc.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeContextMenu, showContextMenu } from "./menu";
import { mountKeyboard } from "./keyboard";
import { registerShellCommand, resetShellCommands } from "./commands";
import { openLifetime, type Lifetime } from "./lifetime";

const menuOpen = (): boolean => document.getElementById("context-menu") !== null;

/// Un gesto del puntatore come lo fa il browser: premuto, rilasciato, clic.
/// `stopped` è chi ferma il clic prima del documento, come la freccia.
function pointerClick(target: Element, release: Element = target): void {
  target.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, composed: true }));
  release.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, composed: true }));
  if (release === target) target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
}

function stoppingButton(): HTMLButtonElement {
  const button = document.createElement("button");
  button.addEventListener("click", (event) => event.stopPropagation());
  document.body.append(button);
  return button;
}

describe("il menu contestuale e il clic fuori fermato", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.replaceChildren();
  });

  afterEach(() => {
    closeContextMenu();
    vi.useRealTimers();
  });

  it("un clic su chi ferma il suo clic (la freccia di una cartella) chiude il menu", () => {
    const chevron = stoppingButton();
    showContextMenu(new MouseEvent("contextmenu", { clientX: 10, clientY: 10 }), [{ label: "Rinomina", run: () => {} }]);
    vi.runAllTimers();
    pointerClick(chevron);
    expect(menuOpen()).toBe(false);
  });

  it("premuto fuori e rilasciato dentro non chiude, come un clic", () => {
    const outside = stoppingButton();
    showContextMenu(new MouseEvent("contextmenu", { clientX: 10, clientY: 10 }), [{ label: "Rinomina", run: () => {} }]);
    vi.runAllTimers();
    pointerClick(outside, document.getElementById("context-menu")!);
    expect(menuOpen()).toBe(true);
  });

  it("il gesto dentro il menu non lo chiude", () => {
    showContextMenu(new MouseEvent("contextmenu", { clientX: 10, clientY: 10 }), [{ label: "Rinomina", run: () => {} }]);
    vi.runAllTimers();
    const menu = document.getElementById("context-menu")!;
    menu.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    menu.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
    expect(menuOpen()).toBe(true);
  });

  it("il pulsante che l'ha aperto lo richiude col suo clic, non col puntatore: non lo riapre", () => {
    const opener = document.createElement("button");
    document.body.append(opener);
    let opens = 0;
    // Il pulsante a interruttore come «Ordina» (`toggleButtonMenu`).
    opener.addEventListener("click", () => {
      if (opener.getAttribute("aria-expanded") === "true") {
        closeContextMenu();
        return;
      }
      opens++;
      opener.setAttribute("aria-expanded", "true");
      showContextMenu(opener, [{ label: "Per nome", run: () => {} }], { onClose: () => opener.setAttribute("aria-expanded", "false") });
    });
    opener.click();
    vi.runAllTimers();
    expect(menuOpen()).toBe(true);
    pointerClick(opener);
    expect(menuOpen()).toBe(false);
    expect(opens).toBe(1);
  });

  it("chiuso prima del giro dopo, non lascia ascoltatori che chiudono il menu seguente", () => {
    const outside = stoppingButton();
    showContextMenu(new MouseEvent("contextmenu", { clientX: 10, clientY: 10 }), [{ label: "Uno", run: () => {} }]);
    closeContextMenu();
    vi.runAllTimers();
    showContextMenu(new MouseEvent("contextmenu", { clientX: 10, clientY: 10 }), [{ label: "Due", run: () => {} }]);
    pointerClick(outside);
    expect(menuOpen()).toBe(true);
  });
});

describe("il menu contestuale e le scorciatoie", () => {
  const lifetimes: Lifetime[] = [];
  let executed: string[];

  beforeEach(() => {
    document.body.replaceChildren();
    resetShellCommands();
    registerShellCommand({ id: "shell.note.new", title: "commands.palette", description: "commands.palette.desc", layer: "global", run: () => {} });
    executed = [];
    const lifetime = openLifetime();
    lifetimes.push(lifetime);
    mountKeyboard(lifetime, (entry) => {
      executed.push(entry.id);
      // Quando il comando parte il menu è già chiuso.
      expect(menuOpen()).toBe(false);
    });
  });

  afterEach(() => {
    closeContextMenu();
    for (const lifetime of lifetimes) lifetime.close();
    lifetimes.length = 0;
    resetShellCommands();
  });

  const ctrl = (key: string): KeyboardEvent => {
    const event = new KeyboardEvent("keydown", { key, ctrlKey: true, bubbles: true, cancelable: true });
    (document.activeElement ?? document.body).dispatchEvent(event);
    return event;
  };

  it("Ctrl+N col menu aperto chiude il menu e crea la nota", () => {
    showContextMenu(new MouseEvent("contextmenu", { clientX: 10, clientY: 10 }), [{ label: "Nuova cartella", run: () => {} }]);
    expect(menuOpen()).toBe(true);
    ctrl("n");
    expect(executed).toEqual(["shell.note.new"]);
    expect(menuOpen()).toBe(false);
  });

  it("un accordo che nessun comando prende lascia il menu aperto", () => {
    showContextMenu(new MouseEvent("contextmenu", { clientX: 10, clientY: 10 }), [{ label: "Nuova cartella", run: () => {} }]);
    ctrl("j");
    expect(executed).toEqual([]);
    expect(menuOpen()).toBe(true);
  });
});
