// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { BLOCK_MAX, BLOCK_SIZE, FLAT_LIMIT, placeInBlocks } from "./blocks";

const SVG = "http://www.w3.org/2000/svg";

const shapes = (n: number, from = 0): Element[] =>
  Array.from({ length: n }, (_, i) => {
    const el = document.createElementNS(SVG, "rect");
    el.setAttribute("data-i", String(from + i));
    return el;
  });

/// Le forme sotto `parent` nell'ordine del documento, blocchi attraversati.
const order = (parent: Element): Element[] => [...parent.querySelectorAll("rect")];

/// I nodi che `run` aggiunge o toglie, per contenitore toccato.
const touched = (parent: Element, run: () => void): Set<Node> => {
  const observer = new MutationObserver(() => undefined);
  observer.observe(parent, { childList: true, subtree: true });
  run();
  const records = observer.takeRecords();
  observer.disconnect();
  return new Set(records.map((record) => record.target));
};

describe("figli di un gruppo grande in blocchi", () => {
  it("un gruppo piccolo resta piatto", () => {
    const parent = document.createElementNS(SVG, "g");
    const blocks = new WeakSet<Element>();
    const kids = shapes(FLAT_LIMIT);
    placeInBlocks(parent, kids, blocks);
    expect([...parent.children]).toEqual(kids);
  });

  it("un gruppo grande va in blocchi senza attributi, nell'ordine dato", () => {
    const parent = document.createElementNS(SVG, "g");
    const blocks = new WeakSet<Element>();
    const kids = shapes(1000);
    placeInBlocks(parent, kids, blocks);
    expect(parent.children.length).toBe(Math.ceil(1000 / BLOCK_SIZE));
    for (const block of parent.children) {
      expect(block.localName).toBe("g");
      expect(block.attributes.length).toBe(0);
      expect(blocks.has(block)).toBe(true);
    }
    expect(order(parent)).toEqual(kids);
  });

  it("gli stessi figli non spostano niente", () => {
    const parent = document.createElementNS(SVG, "g");
    const blocks = new WeakSet<Element>();
    const kids = shapes(2000);
    placeInBlocks(parent, kids, blocks);
    expect(touched(parent, () => placeInBlocks(parent, kids, blocks)).size).toBe(0);
  });

  it("una forma in fondo tocca solo l'ultimo blocco", () => {
    const parent = document.createElementNS(SVG, "g");
    const blocks = new WeakSet<Element>();
    const kids = shapes(2000);
    placeInBlocks(parent, kids, blocks);
    const last = parent.lastElementChild!;
    const next = [...kids, ...shapes(1, 2000)];
    expect([...touched(parent, () => placeInBlocks(parent, next, blocks))]).toEqual([last]);
    expect(order(parent)).toEqual(next);
  });

  it("una forma in mezzo entra nel blocco del vicino, e una che esce lascia il suo", () => {
    const parent = document.createElementNS(SVG, "g");
    const blocks = new WeakSet<Element>();
    const kids = shapes(2000);
    placeInBlocks(parent, kids, blocks);
    const added = shapes(1, 9000)[0]!;
    const next = [...kids.slice(0, 700), added, ...kids.slice(700)];
    const home = kids[699]!.parentElement;
    expect([...touched(parent, () => placeInBlocks(parent, next, blocks))]).toEqual([home]);
    expect(order(parent)).toEqual(next);
    const gone = next.filter((el) => el !== kids[1500]);
    kids[1500]!.remove();
    placeInBlocks(parent, gone, blocks);
    expect(order(parent)).toEqual(gone);
  });

  it("un blocco troppo pieno si divide e i blocchi vuoti escono", () => {
    const parent = document.createElementNS(SVG, "g");
    const blocks = new WeakSet<Element>();
    const kids = shapes(1000);
    placeInBlocks(parent, kids, blocks);
    // Tante forme nuove dopo la prima: tutte nel suo blocco, fino al tetto.
    const many = shapes(BLOCK_MAX, 5000);
    const next = [kids[0]!, ...many, ...kids.slice(1)];
    placeInBlocks(parent, next, blocks);
    expect(order(parent)).toEqual(next);
    for (const block of parent.children) {
      expect(block.children.length).toBeGreaterThan(0);
      expect(block.children.length).toBeLessThanOrEqual(BLOCK_MAX);
    }
    // Tolte quasi tutte, il gruppo torna piatto.
    const few = next.slice(0, 10);
    for (const el of next.slice(10)) el.remove();
    placeInBlocks(parent, few, blocks);
    expect([...parent.children]).toEqual(few);
  });

  it("un ordine nuovo resta giusto", () => {
    const parent = document.createElementNS(SVG, "g");
    const blocks = new WeakSet<Element>();
    const kids = shapes(1500);
    placeInBlocks(parent, kids, blocks);
    const next = [...kids.slice(1200), ...kids.slice(0, 300).reverse(), ...kids.slice(300, 1200)];
    placeInBlocks(parent, next, blocks);
    expect(order(parent)).toEqual(next);
  });
});
