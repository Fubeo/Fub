// @vitest-environment happy-dom
//
// Prendere e posare i riquadri dalla testata (T15): scambio al centro,
// spostamento sui quattro lati, annullamento con Esc e un riquadro solo.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";

const world = vi.hoisted(() => ({
  swaps: [] as [string, string][],
  moves: [] as [string, string, string][],
  synced: 0,
  paneCount: 2,
}));

vi.mock("../../../i18n/strings", () => ({
  t: (key: string) => key,
}));

vi.mock("../../../state/document-controller", () => ({
  synchronize: () => {
    world.synced++;
  },
}));

vi.mock("../../../state/layout", () => ({
  layout: {
    get panes() {
      return world.paneCount === 1 ? { p1: {} } : { p1: {}, p2: {} };
    },
  },
}));

vi.mock("../../../state/layout-moves", () => ({
  swapPanes: (a: string, b: string) => {
    world.swaps.push([a, b]);
    return true;
  },
  movePane: (id: string, target: string, edge: string) => {
    world.moves.push([id, target, edge]);
    return true;
  },
}));

vi.mock("../../../ui/menu", () => ({
  closeContextMenu: () => {},
}));

import { computePaneDrop, mountPaneDrag } from "./pane-drag";

let life: Lifetime;

function box(left: number, top: number, width: number, height: number): DOMRect {
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON: () => ({}),
  } as DOMRect;
}

function pointer(type: string, clientX: number, clientY: number): PointerEvent {
  const ev = new Event(type, { bubbles: true, cancelable: true }) as PointerEvent;
  Object.defineProperties(ev, {
    button: { value: 0 },
    isPrimary: { value: true },
    pointerId: { value: 1 },
    clientX: { value: clientX },
    clientY: { value: clientY },
  });
  return ev;
}

beforeEach(() => {
  document.body.innerHTML = `
    <div id="app">
      <section id="panes">
        <section class="pane" data-pane="p1">
          <header class="pane-head"><span class="ph-l"><span class="ph-name">Uno</span></span><span class="ph-r"><button type="button">x</button></span></header>
        </section>
        <section class="pane" data-pane="p2">
          <header class="pane-head"><span class="ph-l"><span class="ph-name">Due</span></span><span class="ph-r"><button type="button">x</button></span></header>
        </section>
      </section>
    </div>`;
  const panes = document.getElementById("panes")!;
  const p1 = panes.querySelector<HTMLElement>('[data-pane="p1"]')!;
  const p2 = panes.querySelector<HTMLElement>('[data-pane="p2"]')!;
  panes.getBoundingClientRect = () => box(0, 0, 800, 600);
  p1.getBoundingClientRect = () => box(0, 0, 400, 600);
  p2.getBoundingClientRect = () => box(400, 0, 400, 600);
  p1.querySelector<HTMLElement>(".pane-head")!.getBoundingClientRect = () => box(0, 0, 400, 32);
  p2.querySelector<HTMLElement>(".pane-head")!.getBoundingClientRect = () => box(400, 0, 400, 32);

  world.swaps = [];
  world.moves = [];
  world.synced = 0;
  world.paneCount = 2;
  life = openLifetime();
});

afterEach(() => {
  life.close();
  document.body.replaceChildren();
});

describe("pane-drag (T15)", () => {
  it("calcola scambio al centro e spostamento sui quattro lati", () => {
    const panesRect = box(0, 0, 800, 600);
    const entries = [
      { id: "p1", rect: box(0, 0, 400, 600), headHeight: 32 },
      { id: "p2", rect: box(400, 0, 400, 600), headHeight: 32 },
    ];
    // Centro di p2 -> scambio
    expect(computePaneDrop(600, 300, "p1", panesRect, entries)?.kind).toBe("swap");
    // Sinistra di p2 -> sposta a sinistra
    expect(computePaneDrop(420, 300, "p1", panesRect, entries)).toMatchObject({ kind: "move", edge: "left" });
    // Destra di p2 (entro 25% ma fuori DZ_OUT=18) -> sposta a destra
    expect(computePaneDrop(750, 300, "p1", panesRect, entries)).toMatchObject({ kind: "move", edge: "right" });
    // Alto di p2 (sotto la testata, entro 25%) -> sposta in alto
    expect(computePaneDrop(600, 50, "p1", panesRect, entries)).toMatchObject({ kind: "move", edge: "top" });
    // Basso di p2 -> sposta in basso
    expect(computePaneDrop(600, 560, "p1", panesRect, entries)).toMatchObject({ kind: "move", edge: "bottom" });
    // Sul proprio riquadro -> null
    expect(computePaneDrop(200, 300, "p1", panesRect, entries)).toBeNull();
  });

  it("scambia due riquadri rilasciando al centro dell'altro", () => {
    mountPaneDrag(life);
    const head = document.querySelector<HTMLElement>('[data-pane="p1"] .pane-head')!;
    head.dispatchEvent(pointer("pointerdown", 50, 16));
    window.dispatchEvent(pointer("pointermove", 600, 300));
    expect(document.querySelector(".dz-prev")).not.toBeNull();
    expect(document.querySelector(".dz-tag")).not.toBeNull();
    window.dispatchEvent(pointer("pointerup", 600, 300));
    expect(world.swaps).toEqual([["p1", "p2"]]);
    expect(world.synced).toBe(1);
    expect(document.querySelector(".dz-prev")).toBeNull();
  });

  it("sposta un riquadro sui quattro lati rilasciando sul bordo", () => {
    mountPaneDrag(life);
    const head = document.querySelector<HTMLElement>('[data-pane="p1"] .pane-head')!;
    head.dispatchEvent(pointer("pointerdown", 50, 16));
    window.dispatchEvent(pointer("pointermove", 600, 560));
    window.dispatchEvent(pointer("pointerup", 600, 560));
    expect(world.moves).toEqual([["p1", "p2", "bottom"]]);
    expect(world.synced).toBe(1);
  });

  it("Esc annulla il trascinamento senza cambiare il layout", () => {
    mountPaneDrag(life);
    const head = document.querySelector<HTMLElement>('[data-pane="p1"] .pane-head')!;
    head.dispatchEvent(pointer("pointerdown", 50, 16));
    window.dispatchEvent(pointer("pointermove", 600, 300));
    expect(document.getElementById("app")!.hasAttribute("data-dragging")).toBe(true);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    expect(document.getElementById("app")!.hasAttribute("data-dragging")).toBe(false);
    expect(document.querySelector(".dz-prev")).toBeNull();
    window.dispatchEvent(pointer("pointerup", 600, 300));
    expect(world.swaps).toEqual([]);
    expect(world.moves).toEqual([]);
    expect(world.synced).toBe(0);
  });

  it("con un riquadro solo non avvia il trascinamento", () => {
    world.paneCount = 1;
    mountPaneDrag(life);
    const head = document.querySelector<HTMLElement>('[data-pane="p1"] .pane-head')!;
    head.dispatchEvent(pointer("pointerdown", 50, 16));
    window.dispatchEvent(pointer("pointermove", 600, 300));
    expect(document.querySelector(".dz-prev")).toBeNull();
  });
});
