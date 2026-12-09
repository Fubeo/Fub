// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openLifetime } from "../lifetime";
import { mountMarginBoxes } from "./boxes";
import { BOX_MIN, defaultLayout, type MarginLayout, type MarginView } from "./model";

function makeBoxEl(viewId: string, height = 160): HTMLElement {
  const el = document.createElement("section");
  el.className = "box";
  el.dataset.box = viewId;
  Object.defineProperty(el, "offsetHeight", { value: height, configurable: true });
  const h = document.createElement("header");
  h.className = "box-h";
  const grip = document.createElement("button");
  grip.className = "box-grip";
  h.append(grip);
  const body = document.createElement("div");
  body.className = "box-b";
  const input = document.createElement("input");
  body.append(input);
  const size = document.createElement("i");
  size.className = "box-size";
  size.tabIndex = 0;
  el.append(h, body, size);
  return el;
}

describe("ui/margin/boxes (T11)", () => {
  let pane: HTMLElement;
  let stackBox: HTMLElement;
  let stack: HTMLElement;
  let mtabs: HTMLElement;
  let guide: HTMLElement;
  let addBtn: HTMLButtonElement;

  beforeEach(() => {
    pane = document.createElement("aside");
    mtabs = document.createElement("div");
    stackBox = document.createElement("div");
    stack = document.createElement("div");
    guide = document.createElement("div");
    guide.hidden = true;
    guide.append(document.createElement("i"), document.createElement("span"));
    addBtn = document.createElement("button");
    stackBox.append(stack);
    pane.append(mtabs, addBtn, stackBox, guide);
    document.body.append(pane);
  });

  afterEach(() => {
    pane.remove();
  });

  it("handles setHeight(fill), stepBox, keyboard resize on .box-size, ignores Ctrl+Shift+Arrow in <input>, and moveBox", () => {
    const life = openLifetime();
    let layout: MarginLayout = defaultLayout();
    const outline = makeBoxEl("outline", 120);
    const history = makeBoxEl("history", 260);
    stack.append(outline, history);

    const views: MarginView[] = [
      { id: "outline", kind: "document" },
      { id: "history", kind: "document" },
      { id: "properties", kind: "document" },
      { id: "tasks", kind: "vault" },
    ];

    const boxes = mountMarginBoxes({
      pane,
      stack,
      stackBox,
      mtabs,
      guide,
      addBtn,
      lifetime: life,
      views,
      titleOf: (id) => id,
      iconOf: () => undefined,
      getLayout: () => layout,
      setLayout: (next) => {
        layout = next;
      },
      getFileGroup: () => "nota",
      onNewTab: vi.fn(),
    });

    // setHeight("fill") su outline converte il vecchio fill (history) alla sua altezza misurata (260).
    boxes.setHeight("outline", "fill");
    const n1 = layout.tabs.find((t) => t.id === "n1")!;
    expect(n1.boxes).toEqual([
      { view: "outline", h: "fill" },
      { view: "history", h: 260 },
    ]);

    // Ctrl+Shift+ArrowDown dentro <input> NON sposta il riquadro.
    const input = outline.querySelector("input")!;
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowDown", ctrlKey: true, shiftKey: true, bubbles: true }),
    );
    expect(layout.tabs.find((t) => t.id === "n1")!.boxes.map((b) => b.view)).toEqual([
      "outline",
      "history",
    ]);

    // Ctrl+Shift+ArrowDown sulla maniglia sposta outline giù.
    outline.querySelector<HTMLElement>(".box-grip")!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowDown", ctrlKey: true, shiftKey: true, bubbles: true }),
    );
    expect(layout.tabs.find((t) => t.id === "n1")!.boxes.map((b) => b.view)).toEqual([
      "history",
      "outline",
    ]);

    // Home e End su .box-size portano a BOX_MIN e "fit".
    const size = outline.querySelector<HTMLElement>(".box-size")!;
    size.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }));
    expect(layout.tabs.find((t) => t.id === "n1")!.boxes.find((b) => b.view === "outline")?.h).toBe(
      BOX_MIN,
    );
    size.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
    expect(layout.tabs.find((t) => t.id === "n1")!.boxes.find((b) => b.view === "outline")?.h).toBe(
      "fit",
    );

    // moveBox sposta outline in n2.
    boxes.moveBox("outline", "n2");
    expect(layout.tabs.find((t) => t.id === "n1")!.boxes.some((b) => b.view === "outline")).toBe(false);
    expect(layout.tabs.find((t) => t.id === "n2")!.boxes.some((b) => b.view === "outline")).toBe(true);

    life.close();
  });
  it("il menu «+» è quello del simulatore: titolo del gruppo, figura e descrizione, schede nuove, aria-expanded", async () => {
    const { closeContextMenu } = await import("../menu");
    const life = openLifetime();
    let layout: MarginLayout = defaultLayout();
    addBtn.setAttribute("aria-haspopup", "menu");
    addBtn.setAttribute("aria-expanded", "false");
    let group: "nota" | null = "nota";
    const boxes = mountMarginBoxes({
      pane,
      stack,
      stackBox,
      mtabs,
      guide,
      addBtn,
      lifetime: life,
      views: [
        { id: "outline", kind: "document" },
        { id: "tasks", kind: "vault" },
      ],
      titleOf: (id) => (id === "outline" ? "Struttura" : id),
      iconOf: (id) => (id === "outline" ? "outline" : undefined),
      getLayout: () => layout,
      setLayout: () => {},
      getFileGroup: () => group,
      onNewTab: () => {},
    });

    boxes.openAddMenu(addBtn, false);
    expect(addBtn.getAttribute("aria-expanded")).toBe("true");
    const menu = document.querySelector<HTMLElement>(".context-menu")!;
    expect(menu.querySelector(".menu-group-label")?.textContent).toBe("Riquadri per le note");
    const row = [...menu.querySelectorAll<HTMLElement>("[role^=menuitem]")].find((b) => b.textContent?.includes("Struttura"))!;
    expect(row.querySelector(".menu-description")?.textContent).toBe("I titoli della nota: un clic porta al punto");
    expect(row.querySelector(".menu-icon")).not.toBeNull();
    expect(row.getAttribute("aria-checked")).toBe("true");
    const labels = [...menu.querySelectorAll(".menu-label")].map((x) => x.textContent);
    expect(labels).not.toContain("tasks");
    expect(labels.slice(-2)).toEqual(["Nuova scheda per le note…", "Nuova scheda del Vault…"]);
    closeContextMenu();
    expect(addBtn.getAttribute("aria-expanded")).toBe("false");

    group = null;
    layout = { ...layout, side: "file" };
    boxes.openAddMenu(addBtn, false);
    const labels2 = [...document.querySelectorAll(".context-menu .menu-label")].map((x) => x.textContent);
    expect(labels2).toEqual(["Nessun file a fuoco: le schede del file compaiono quando ne guardi uno.", "Nuova scheda del Vault…"]);
    closeContextMenu();
    life.close();
  });
});
