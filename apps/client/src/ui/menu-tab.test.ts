// @vitest-environment happy-dom
//
// UX-206: nei menu di `ui/menu.ts` il Tab non faceva niente, il fuoco girava
// fra le voci. Come nei menu WAI-ARIA, Tab e Maiusc+Tab chiudono il menu (e i
// sottomenu) e lasciano al browser il passo dal pulsante che l'aveva aperto al
// controllo dopo. Il menu con il campo della ricerca è un dialogo e resta com'è
// (`menu.test.ts`).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeContextMenu, showContextMenu } from "./menu";

const clickEvent = (): MouseEvent => new MouseEvent("contextmenu", { clientX: 10, clientY: 10 });

function press(target: Element, key: string, shiftKey = false): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key, shiftKey, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
}

function opener(): HTMLButtonElement {
  const button = document.createElement("button");
  document.body.appendChild(button);
  button.focus();
  return button;
}

describe("il Tab nei menu", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.replaceChildren();
  });

  afterEach(() => {
    closeContextMenu();
    vi.useRealTimers();
  });

  it("Tab e Maiusc+Tab chiudono il menu e lasciano andare avanti il fuoco", () => {
    const from = opener();
    for (const shiftKey of [false, true]) {
      from.focus();
      showContextMenu(clickEvent(), [{ label: "Nota", run: () => {} }, { label: "Cartella", run: () => {} }], { pointer: false });
      const item = document.activeElement as HTMLElement;
      expect(item.getAttribute("role")).toBe("menuitem");
      const tab = press(item, "Tab", shiftKey);
      expect(tab.defaultPrevented, "lo spostamento lo fa il browser").toBe(false);
      vi.runAllTimers();
      expect(document.getElementById("context-menu")).toBeNull();
      expect(document.activeElement, "il Tab riparte da chi ha aperto il menu").toBe(from);
    }
  });

  it("Tab nel sottomenu chiude anche il menu da cui parte", async () => {
    const from = opener();
    showContextMenu(clickEvent(), [{ label: "Formato", items: [{ label: "Grassetto", run: () => {} }] }], { pointer: false });
    const parent = document.querySelector<HTMLButtonElement>("#context-menu [role=menuitem]")!;
    press(parent, "ArrowRight");
    await vi.waitFor(() => expect(document.querySelector(".context-submenu")).not.toBeNull());
    const tab = press(document.activeElement!, "Tab");
    expect(tab.defaultPrevented).toBe(false);
    vi.runAllTimers();
    expect(document.querySelector(".context-submenu")).toBeNull();
    expect(document.getElementById("context-menu")).toBeNull();
    expect(document.activeElement).toBe(from);
  });
});
