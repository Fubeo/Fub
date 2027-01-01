// Ogni rifiuto del motore a un gesto ha la sua frase: nessuno resta muto, e
// un oggetto bloccato in un livello libero non passa per «nessun livello».
import { describe, expect, it, vi } from "vitest";
import type { DrawingRefusal } from "../../../host/contract";
import { t } from "../strings";
import type { EditorContext } from "../tools/editor/context";
import type { MotoreGesture } from "../tools/editor/types";
import { rifiutaGesto } from "./rifiuto-gesto";

const LIBERO = { id: "l1", name: "Sfondo", hidden: false, locked: false };

function detto(refused: DrawingRefusal, layers: { id: string; locked: boolean; hidden: boolean }[] = [LIBERO], nel: string | null = null): string[] {
  const announce = vi.fn();
  const ctx = {
    announce,
    showHandles: () => {},
    announceSelection: () => {},
    // Il livello scelto, anche chiuso: come `controls.ts`.
    currentLayer: () => layers[0] ?? null,
    currentIndex: () => ({ layers }),
  } as unknown as EditorContext;
  rifiutaGesto(ctx, { tool: "select", layer: nel } as unknown as MotoreGesture, refused);
  return announce.mock.calls.map(([said]) => said as string);
}
const rifiutato = (reason: string): string[] => [t("draw.rejected", { reason })];

describe("rifiutaGesto", () => {
  it("un oggetto bloccato in un livello libero dice dell'oggetto, non che non c'è un livello", () => {
    expect(detto("locked")).toEqual(rifiutato(t("draw.reason.locked")));
  });

  it("il livello bloccato, e nessun livello libero, si dicono", () => {
    const bloccato = { ...LIBERO, locked: true };
    const nascosto = { ...LIBERO, id: "l2", hidden: true };
    expect(detto("locked", [bloccato])).toEqual([t("draw.layer.locked_here", { name: "Sfondo" })]);
    expect(detto("hidden", [nascosto])).toEqual([t("draw.layer.hidden_here", { name: "Sfondo" })]);
    expect(detto("locked", [bloccato, nascosto])).toEqual([t("draw.no_layer")]);
    expect(detto("locked", [bloccato, nascosto], "l1")).toEqual([t("draw.layer.locked_here", { name: "Sfondo" })]);
  });

  it("senza livelli, o con uno libero accanto a quello scelto, bloccato è l'oggetto", () => {
    expect(detto("locked", [])).toEqual(rifiutato(t("draw.reason.locked")));
    expect(detto("locked", [{ ...LIBERO, locked: true }, { ...LIBERO, id: "l2" }])).toEqual(rifiutato(t("draw.reason.locked")));
  });

  it("memoria finita, anteprima che manca e strumento sconosciuto non restano muti", () => {
    expect(detto("no_memory")).toEqual(rifiutato(t("draw.reason.limit")));
    expect(detto("no_preview")).toEqual(rifiutato(t("draw.reason.invalid")));
    expect(detto("unknown_tool")).toEqual(rifiutato(t("draw.reason.invalid")));
  });

  it("un collegamento che sparirebbe si nomina", () => {
    expect(detto("loses_link")).toEqual(rifiutato(t("draw.reason.link")));
  });
});
