import { describe, expect, it } from "vitest";
import { barrettaSpot } from "../bar";
import { barrettaEntries, barrettaVisible, type BarrettaInput } from "./barretta";

const BASE: BarrettaInput = {
  workspace: "simple",
  mode: "draw",
  tool: "select",
  healthy: true,
  dragging: false,
  selectionCount: 1,
  singleEditableShape: false,
  singleText: false,
  locked: false,
  readOnly: false,
  nodesMode: false,
};

const idsOf = (input: BarrettaInput) =>
  barrettaEntries(input).map((e) => (e === "|" ? "|" : e.id));

describe("tools/editor/barretta & barrettaSpot (Piano 8 T13)", () => {
  it("sceglie i pulsanti corretti per forma, testo, gruppo, punti, bloccato e sola lettura", () => {
    expect(barrettaVisible({ ...BASE, workspace: "full" })).toBe(false);
    expect(barrettaVisible({ ...BASE, dragging: true })).toBe(false);
    expect(barrettaVisible({ ...BASE, mode: "read" })).toBe(false);

    expect(idsOf({ ...BASE, singleEditableShape: true })).toEqual(["nodes", "dup", "rot", "lock", "del", "|", "more"]);
    expect(idsOf({ ...BASE, singleText: true })).toEqual(["text", "dup", "rot", "lock", "del", "|", "more"]);
    expect(idsOf({ ...BASE, selectionCount: 2, singleEditableShape: true, singleText: true })).toEqual(["dup", "rot", "lock", "del", "|", "more"]);

    // Oggetto bloccato: solo Sblocca e Altro vivi.
    const locked = barrettaEntries({ ...BASE, locked: true });
    const byId = new Map(locked.filter((e) => e !== "|").map((b) => [b.id, b]));
    expect(byId.get("dup")?.disabled).toBe(true);
    expect(byId.get("unlock")?.disabled).toBe(false);
    expect(byId.get("more")?.disabled).toBeUndefined();

    // Sola lettura: tutte le mutazioni spente.
    const ro = barrettaEntries({ ...BASE, readOnly: true });
    expect(ro.filter((e): e is Exclude<typeof e, "|"> => e !== "|" && e.id !== "more").every((b) => b.disabled)).toBe(true);

    // Modalità punti (Nodi): Rendi curvo/spigolo, Togli il punto, |, Fine.
    expect(idsOf({ ...BASE, nodesMode: true, selectedNodesCount: 1, activeNodeKind: "corner" })).toEqual(["smooth", "rem", "|", "done"]);
    expect(idsOf({ ...BASE, nodesMode: true, selectedNodesCount: 1, activeNodeKind: "smooth" })).toEqual(["corner", "rem", "|", "done"]);
  });

  it("dice le voci con le parole del catalogo, e perché una voce è spenta", () => {
    const labels = barrettaEntries({ ...BASE, singleEditableShape: true }).map((e) => (e === "|" ? "|" : e.label));
    expect(labels).toEqual(["Punti", "Duplica", "Ruota di 90°", "Blocca", "Elimina", "|", "Altro"]);

    const locked = barrettaEntries({ ...BASE, locked: true }).filter((e) => e !== "|");
    expect(locked.find((b) => b.id === "dup")?.disabledReason).toBe("La scelta è bloccata: prima sbloccala");
    expect(locked.find((b) => b.id === "unlock")?.disabledReason).toBeUndefined();

    // Modalità punti senza un punto scelto: spenti, col perché; con un punto, accesi.
    const vuoti = barrettaEntries({ ...BASE, nodesMode: true, selectedNodesCount: 0 }).filter((e) => e !== "|");
    expect(vuoti.map((b) => [b.label, b.disabled, b.disabledReason])).toEqual([
      ["Rendi curvo", true, "Scegli prima un punto"],
      ["Togli il punto", true, "Scegli prima un punto"],
      ["Fine", undefined, undefined],
    ]);
    const uno = barrettaEntries({ ...BASE, nodesMode: true, selectedNodesCount: 1, activeNodeKind: null }).filter((e) => e !== "|");
    expect(uno.map((b) => [b.id, b.disabled ?? false])).toEqual([["smooth", false], ["rem", false], ["done", false]]);
  });

  it("posiziona la barretta sopra la scelta (a 38 px, o 14 px in Nodi), passa sotto se manca posto o tocca un ostacolo", () => {
    const area = { x: 0, y: 0, w: 800, h: 600 };
    const bar = { w: 220, h: 42 };
    // Sopra con spazio: y = 200 - 38 - 42 = 120.
    expect(barrettaSpot({ x: 300, y: 200, w: 100, h: 80 }, bar, area)).toEqual({ x: 240, y: 120 });
    // In modalità Nodi: y = 200 - 14 - 42 = 144.
    expect(barrettaSpot({ x: 300, y: 200, w: 100, h: 80 }, bar, area, { nodesMode: true })).toEqual({ x: 240, y: 144 });
    // Troppo vicino al bordo superiore -> va sotto a basso + 14 = 114.
    expect(barrettaSpot({ x: 300, y: 20, w: 100, h: 80 }, bar, area)).toEqual({ x: 240, y: 114 });
    // Ostacolo sopra -> evita l'ostacolo scendendo sotto.
    expect(
      barrettaSpot({ x: 300, y: 200, w: 100, h: 80 }, bar, area, {
        obstacles: [{ x: 200, y: 100, w: 300, h: 70 }],
      }),
    ).toEqual({ x: 240, y: 294 });
  });
});
