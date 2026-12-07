// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createManualDriver, setMotionDriver, setMotionPreference } from "../moto";
import { markOpenRows, mountExplorerVeil, type ExplorerVeilHandle } from "./explorer-veil";

function makeFolder(path: string, expanded: boolean, top: number, height: number, children: HTMLElement[] = []): HTMLLIElement {
  const li = document.createElement("li");
  li.setAttribute("role", "treeitem");
  li.dataset.path = path;
  li.setAttribute("aria-expanded", String(expanded));
  Object.defineProperty(li, "offsetTop", { configurable: true, value: top });
  Object.defineProperty(li, "offsetHeight", { configurable: true, value: height });
  const row = document.createElement("div");
  row.className = "tree-row folder";
  const name = document.createElement("span");
  name.className = "row-name";
  name.textContent = path;
  row.append(name);
  li.append(row);
  if (children.length > 0) {
    const ul = document.createElement("ul");
    ul.className = "tree-children";
    ul.append(...children);
    li.append(ul);
  }
  return li;
}

function makeNote(path: string, top: number): HTMLLIElement {
  const li = document.createElement("li");
  li.setAttribute("role", "treeitem");
  li.dataset.path = path;
  Object.defineProperty(li, "offsetTop", { configurable: true, value: top });
  Object.defineProperty(li, "offsetHeight", { configurable: true, value: 28 });
  const row = document.createElement("div");
  row.className = "tree-row note";
  row.dataset.path = path;
  const name = document.createElement("span");
  name.className = "row-name";
  name.textContent = path;
  row.append(name);
  li.append(row);
  return li;
}

describe("explorer-veil", () => {
  let list: HTMLUListElement;
  let handle: ExplorerVeilHandle;

  beforeEach(() => {
    document.body.innerHTML = "";
    list = document.createElement("ul");
    list.className = "plain-list";
    Object.defineProperty(list, "clientWidth", { configurable: true, value: 220 });
    document.body.append(list);
    setMotionPreference("system");
  });

  afterEach(() => {
    handle?.destroy();
    setMotionDriver(null);
    setMotionPreference("system");
  });

  it("cresce dalla cartella figlia alla madre e si stringe al ritorno", () => {
    const driver = createManualDriver();
    setMotionDriver(driver);

    const childNote = makeNote("A/B/Nota.md", 56);
    const childDir = makeFolder("A/B", true, 28, 56, [childNote]);
    const parentDir = makeFolder("A", true, 0, 112, [childDir]);
    list.append(parentDir);

    handle = mountExplorerVeil(list, { openDocs: () => ({ open: new Set(), visible: new Set() }) });
    expect(handle.veilEl.hasAttribute("data-on")).toBe(false);

    // Passaggio sulla cartella figlia: si accende subito alla sua misura.
    childDir.querySelector(".tree-row")!.dispatchEvent(new Event("pointerover", { bubbles: true }));
    expect(handle.veilEl.hasAttribute("data-on")).toBe(true);
    expect(handle.activeFolder()).toBe(childDir);
    expect(parseFloat(handle.veilEl.style.height)).toBe(56);

    // Passaggio sulla cartella madre: cresce verso 112 px con la molla GLIDE.
    parentDir.querySelector(".tree-row")!.dispatchEvent(new Event("pointerover", { bubbles: true }));
    expect(handle.activeFolder()).toBe(parentDir);
    driver.advance(500);
    expect(parseFloat(handle.veilEl.style.height)).toBeCloseTo(112, 0);

    // Ritorno sulla figlia: si stringe a 56 px.
    childDir.querySelector(".tree-row")!.dispatchEvent(new Event("pointerover", { bubbles: true }));
    driver.advance(500);
    expect(parseFloat(handle.veilEl.style.height)).toBeCloseTo(56, 0);
  });

  it("si spegne quando la cartella sotto il puntatore viene chiusa", () => {
    const dir = makeFolder("Progetti", true, 0, 84, [makeNote("Progetti/Uno.md", 28)]);
    list.append(dir);

    handle = mountExplorerVeil(list, { openDocs: () => ({ open: new Set(), visible: new Set() }) });
    dir.querySelector(".tree-row")!.dispatchEvent(new Event("pointerover", { bubbles: true }));
    expect(handle.veilEl.hasAttribute("data-on")).toBe(true);

    dir.setAttribute("aria-expanded", "false");
    handle.sync(true);
    expect(handle.veilEl.hasAttribute("data-on")).toBe(false);
    expect(handle.activeFolder()).toBeNull();
  });

  it("col moto ridotto salta subito senza aspettare fotogrammi", () => {
    const driver = createManualDriver();
    setMotionDriver(driver);
    setMotionPreference("reduced");

    const childDir = makeFolder("A/B", true, 28, 56, [makeNote("A/B/Nota.md", 56)]);
    const parentDir = makeFolder("A", true, 0, 112, [childDir]);
    list.append(parentDir);

    handle = mountExplorerVeil(list, { openDocs: () => ({ open: new Set(), visible: new Set() }) });
    childDir.querySelector(".tree-row")!.dispatchEvent(new Event("pointerover", { bubbles: true }));
    parentDir.querySelector(".tree-row")!.dispatchEvent(new Event("pointerover", { bubbles: true }));
    expect(parseFloat(handle.veilEl.style.height)).toBe(112);
  });

  it("segna i file aperti col puntino tenue e quelli visibili col puntino d'accento", () => {
    const n1 = makeNote("Uno.md", 0);
    const n2 = makeNote("Due.md", 28);
    const n3 = makeNote("Tre.md", 56);
    list.append(n1, n2, n3);

    markOpenRows(list, {
      open: new Set(["Uno.md", "Due.md"]),
      visible: new Set(["Uno.md"]),
    });

    const m1 = n1.querySelector(".row-open");
    const m2 = n2.querySelector(".row-open");
    const m3 = n3.querySelector(".row-open");
    expect(m1?.hasAttribute("data-vis")).toBe(true);
    expect(m2?.hasAttribute("data-vis")).toBe(false);
    expect(m3).toBeNull();
  });
});
