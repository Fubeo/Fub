// Il menu del tasto destro di una cartella: la mini-barra di formato sta
// sopra il menu delle celle, non sopra quello di un'intestazione.
import { describe, expect, it } from "vitest";
import type { GridEngine } from "./engine";
import { gridContextMenu, type GridMenuHost } from "./menu";

type Kind = ReturnType<GridEngine["pointAt"]>;

function host(kind: Kind): GridMenuHost {
  const engine = {
    pointAt: () => kind,
    selectedObject: () => null,
    writable: () => true,
    commandable: () => true,
    selectionRefs: () => ({ sheet: "Foglio1", range: "A2:XFD2" }),
    activeCellBox: () => null,
  } as unknown as GridEngine;
  return { engine, ribbon: () => null };
}

describe("il menu del tasto destro di una cartella", () => {
  it("sopra le celle porta la mini-barra di formato", () => {
    expect(gridContextMenu(host("cell"), { x: 100, y: 100 })?.miniBar).toBe(true);
  });

  it.each(["row", "column", "corner"] as const)("sull'intestazione «%s» resta aperto solo il menu", (kind) => {
    const menu = gridContextMenu(host(kind), { x: 10, y: 100 });
    expect(menu?.target.kind).toBe(kind);
    expect(menu?.miniBar).toBe(false);
  });
});
