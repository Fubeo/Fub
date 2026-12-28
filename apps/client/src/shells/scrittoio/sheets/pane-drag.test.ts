// @vitest-environment happy-dom
//
// Prendere e posare i riquadri dalla testata (T15): scambio al centro,
// spostamento sui quattro lati, annullamento con Esc e un riquadro solo.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Layout, PaneState } from "../../../state/layout";
import type { PaneEdge } from "../../../state/layout-moves";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";

const world = vi.hoisted(() => ({
  swaps: [] as [string, string][],
  moves: [] as [string, string, string][],
  outerMoves: [] as [string, PaneEdge][],
  synced: 0,
  paneCount: 2,
  layout: null as Layout | null,
}));

vi.mock("../../../i18n/strings", () => ({
  t: (key: string) => key,
}));

vi.mock("../../../state/document-controller", () => ({
  synchronize: () => {
    world.synced++;
  },
}));

vi.mock("../../../state/layout", async (importOriginal) => ({
  flatten: (await importOriginal<typeof import("../../../state/layout")>()).flatten,
  layout: {
    get panes() {
      if (world.layout) return world.layout.panes;
      return world.paneCount === 1 ? { p1: {} } : { p1: {}, p2: {} };
    },
  },
}));

vi.mock("../../../state/layout-moves", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../state/layout-moves")>();
  return {
    swapPanes: (a: string, b: string) => {
      world.swaps.push([a, b]);
      return world.layout ? actual.swapPanes(a, b, world.layout) : true;
    },
    movePane: (id: string, target: string, edge: PaneEdge) => {
      world.moves.push([id, target, edge]);
      return world.layout ? actual.movePane(id, target, edge, world.layout) : true;
    },
    movePaneOuter: (id: string, edge: PaneEdge) => {
      world.outerMoves.push([id, edge]);
      return world.layout ? actual.movePaneOuter(id, edge, world.layout) : true;
    },
  };
});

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
  world.outerMoves = [];
  world.synced = 0;
  world.paneCount = 2;
  world.layout = null;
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

  it("rilascio sulla fascia esterna con tre riquadri costruisce l'albero sull'intero lato", () => {
    const emptyPane = (): PaneState => ({ tabs: [], active: -1, modes: {} });
    const treeLayout: Layout = {
      tree: {
        k: "split",
        dir: "row",
        children: [
          { k: "leaf", pane: "p1" },
          {
            k: "split",
            dir: "col",
            children: [
              { k: "leaf", pane: "p2" },
              { k: "leaf", pane: "p3" },
            ],
          },
        ],
      },
      panes: { p1: emptyPane(), p2: emptyPane(), p3: emptyPane() },
      focus: "p3",
    };
    world.layout = treeLayout;

    const panes = document.getElementById("panes")!;
    panes.innerHTML = `
      <section class="pane" data-pane="p1">
        <header class="pane-head"><span class="ph-l"><span class="ph-name">Uno</span></span><span class="ph-r"><button type="button">x</button></span></header>
      </section>
      <section class="pane" data-pane="p2">
        <header class="pane-head"><span class="ph-l"><span class="ph-name">Due</span></span><span class="ph-r"><button type="button">x</button></span></header>
      </section>
      <section class="pane" data-pane="p3">
        <header class="pane-head"><span class="ph-l"><span class="ph-name">Tre</span></span><span class="ph-r"><button type="button">x</button></span></header>
      </section>`;
    const p1 = panes.querySelector<HTMLElement>('[data-pane="p1"]')!;
    const p2 = panes.querySelector<HTMLElement>('[data-pane="p2"]')!;
    const p3 = panes.querySelector<HTMLElement>('[data-pane="p3"]')!;
    p1.getBoundingClientRect = () => box(0, 0, 400, 600);
    p2.getBoundingClientRect = () => box(400, 0, 400, 300);
    p3.getBoundingClientRect = () => box(400, 300, 400, 300);
    p1.querySelector<HTMLElement>(".pane-head")!.getBoundingClientRect = () => box(0, 0, 400, 32);
    p2.querySelector<HTMLElement>(".pane-head")!.getBoundingClientRect = () => box(400, 0, 400, 32);
    p3.querySelector<HTMLElement>(".pane-head")!.getBoundingClientRect = () => box(400, 300, 400, 32);

    mountPaneDrag(life);
    const head3 = p3.querySelector<HTMLElement>(".pane-head")!;
    head3.dispatchEvent(pointer("pointerdown", 450, 316));
    // Entro la fascia esterna in basso (DZ_OUT = 18 px) e fuori da p3.
    window.dispatchEvent(pointer("pointermove", 200, 590));
    window.dispatchEvent(pointer("pointerup", 200, 590));

    expect(world.outerMoves).toEqual([["p3", "bottom"]]);
    expect(world.moves).toEqual([]);
    expect(world.synced).toBe(1);
    expect(treeLayout.tree).toEqual({
      k: "split",
      dir: "col",
      children: [
        {
          k: "split",
          dir: "row",
          children: [
            { k: "leaf", pane: "p1" },
            { k: "leaf", pane: "p2" },
          ],
        },
        { k: "leaf", pane: "p3" },
      ],
    });
    expect(treeLayout.focus).toBe("p3");
  });

  it("un secondo trascinamento chiude quello rimasto aperto e lascia una sola anteprima", () => {
    mountPaneDrag(life);
    const head1 = document.querySelector<HTMLElement>('[data-pane="p1"] .pane-head')!;
    const head2 = document.querySelector<HTMLElement>('[data-pane="p2"] .pane-head')!;

    // Primo trascinamento avviato oltre 5 px ma senza rilascio.
    head1.dispatchEvent(pointer("pointerdown", 50, 16));
    window.dispatchEvent(pointer("pointermove", 600, 300));
    expect(document.querySelectorAll(".dz-tag")).toHaveLength(1);
    expect(document.querySelectorAll(".dz-prev")).toHaveLength(1);

    // Secondo trascinamento su un'altra testata.
    head2.dispatchEvent(pointer("pointerdown", 450, 16));
    window.dispatchEvent(pointer("pointermove", 200, 300));
    expect(document.querySelectorAll(".dz-tag")).toHaveLength(1);
    expect(document.querySelectorAll(".dz-prev")).toHaveLength(1);

    window.dispatchEvent(pointer("pointerup", 200, 300));
    expect(document.querySelectorAll(".dz-tag")).toHaveLength(0);
    expect(document.querySelectorAll(".dz-prev")).toHaveLength(0);
    expect(world.swaps).toEqual([["p2", "p1"]]);
  });

  it("il blur della finestra durante il trascinamento pulisce lo stato e non cambia il layout", () => {
    mountPaneDrag(life);
    const head = document.querySelector<HTMLElement>('[data-pane="p1"] .pane-head')!;
    head.dispatchEvent(pointer("pointerdown", 50, 16));
    window.dispatchEvent(pointer("pointermove", 600, 300));
    expect(document.querySelector(".dz-tag")).not.toBeNull();

    window.dispatchEvent(new Event("blur"));
    expect(document.querySelector(".dz-tag")).toBeNull();
    expect(document.querySelector(".dz-prev")).toBeNull();
    expect(document.getElementById("app")!.hasAttribute("data-dragging")).toBe(false);

    window.dispatchEvent(pointer("pointerup", 600, 300));
    expect(world.swaps).toEqual([]);
    expect(world.moves).toEqual([]);
    expect(world.outerMoves).toEqual([]);
    expect(world.synced).toBe(0);
  });
});
