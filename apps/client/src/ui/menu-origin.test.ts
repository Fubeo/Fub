// @vitest-environment happy-dom
//
// Le due vesti del menu: quello aperto dall'editor è il `.m` del prototipo
// dell'editor (`menu-editor`), quello della cornice il `.context-menu`.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { closeContextMenu, showContextMenu, type MenuItem } from "./menu";

const items: MenuItem[] = [
  { label: "Apri", run: () => {} },
  { label: "Altro", items: [{ label: "Dentro", run: () => {} }] },
];

function openFrom(surface: string | null): HTMLElement {
  const trigger = document.createElement("button");
  if (surface) {
    const host = document.createElement("div");
    host.className = surface;
    host.append(trigger);
    document.body.append(host);
  } else {
    document.body.append(trigger);
  }
  showContextMenu(trigger, items);
  return document.getElementById("context-menu")!;
}

describe("la veste del menu", () => {
  beforeEach(() => document.body.replaceChildren());
  afterEach(() => closeContextMenu());

  it("dal foglio dell'editor prende la veste dell'editor", () => {
    expect(openFrom("pane-editor").classList.contains("menu-editor")).toBe(true);
  });

  it("dalla barra del formato prende la veste dell'editor", () => {
    expect(openFrom("format-bar").classList.contains("menu-editor")).toBe(true);
  });

  it("dalla cornice resta il menu della cornice", () => {
    expect(openFrom("explorer").classList.contains("menu-editor")).toBe(false);
    closeContextMenu();
    expect(openFrom(null).classList.contains("menu-editor")).toBe(false);
  });
});
