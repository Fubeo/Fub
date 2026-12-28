// Ogni rifiuto del motore a un gesto ha la sua frase: nessuno resta muto, e
// un oggetto bloccato in un livello libero non passa per «nessun livello».
import { describe, expect, it, vi } from "vitest";
import type { DrawingRefusal } from "../../../host/contract";
import { t } from "../strings";
import type { EditorContext } from "../tools/editor/context";
import type { MotoreGesture } from "../tools/editor/types";
import { rifiutaGesto } from "./rifiuto-gesto";

const LIBERO = { id: "l1", name: "Sfondo", hidden: false, locked: false };

function detto(refused: DrawingRefusal, layer: object | null = LIBERO): string[] {
  const announce = vi.fn();
  const ctx = {
    announce,
    showHandles: () => {},
    announceSelection: () => {},
    currentLayer: () => layer,
    currentIndex: () => ({ layers: layer === null ? [] : [layer] }),
  } as unknown as EditorContext;
  rifiutaGesto(ctx, { tool: "select", layer: null } as unknown as MotoreGesture, refused);
  return announce.mock.calls.map(([said]) => said as string);
}
const rifiutato = (reason: string): string[] => [t("draw.rejected", { reason })];

describe("rifiutaGesto", () => {
  it("un oggetto bloccato in un livello libero dice dell'oggetto, non che non c'è un livello", () => {
    expect(detto("locked")).toEqual(rifiutato(t("draw.reason.locked")));
  });

  it("il livello bloccato, e nessun livello libero, restano detti com'erano", () => {
    expect(detto("locked", { ...LIBERO, locked: true })).toEqual([t("draw.layer.locked_here", { name: "Sfondo" })]);
    expect(detto("hidden", { ...LIBERO, hidden: true })).toEqual([t("draw.layer.hidden_here", { name: "Sfondo" })]);
    expect(detto("locked", null)).toEqual([t("draw.no_layer")]);
  });

  it("memoria finita, anteprima che manca e strumento sconosciuto non restano muti", () => {
    expect(detto("no_memory")).toEqual(rifiutato(t("draw.reason.limit")));
    expect(detto("no_preview")).toEqual(rifiutato(t("draw.reason.invalid")));
    expect(detto("unknown_tool")).toEqual(rifiutato(t("draw.reason.invalid")));
  });
});
