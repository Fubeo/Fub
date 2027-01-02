import { describe, expect, it, vi } from "vitest";
import type { DrawingAnchor, DrawingOutcome } from "../../../host/contract";
import type { EditorContext } from "../tools/editor/context";
import { COMANDO_CONVERTI_PUNTI, COMANDO_TOGLI_PUNTI, comandoSuiPunti, puntiScelti } from "./comando-punti";

const PUNTO: DrawingAnchor = { element: "p1", subpath: 0, anchor: 2, at: [10, 20], end: false };

const esito = (over: Partial<DrawingOutcome> = {}): DrawingOutcome => ({
  revision: "2",
  preview: null,
  ops: "[]",
  selection: ["p1"],
  losses: [],
  refused: null,
  frame: null,
  ...over,
});

/// Un contesto finto con lo strumento dei punti scelto e `punti` scelti.
function finto(punti: readonly DrawingAnchor[], risposta: unknown) {
  const comando = vi.fn(async (_richiesta: unknown) => risposta);
  const spia = {
    motoreTool: "directSelection",
    statoStrumento: () => ({ anchors: punti }),
    current: null,
    disposed: false,
    selection: ["p1"],
    options: { motore: { pronta: async () => ({ comando }) } },
    announce: vi.fn(),
    refuse: vi.fn(),
    commit: vi.fn(() => ({})),
    select: vi.fn(),
    rileggiStato: vi.fn(),
  };
  return { ctx: spia as unknown as EditorContext, comando, spia };
}

describe("motore/comando-punti: i comandi della barretta sui punti scelti", () => {
  it("legge i punti dallo stato dello strumento, e niente senza strumento", () => {
    expect(puntiScelti({ motoreTool: "directSelection", statoStrumento: () => ({ anchors: [PUNTO] }) } as never)).toEqual([PUNTO]);
    expect(puntiScelti({ motoreTool: null, statoStrumento: () => null } as never)).toEqual([]);
  });

  it("Rendi curvo manda convertAnchors coi punti, applica l'esito e rilegge lo stato", async () => {
    const { ctx, comando, spia } = finto([PUNTO], esito());
    await comandoSuiPunti(ctx, COMANDO_CONVERTI_PUNTI, { to: "smooth" });
    expect(comando).toHaveBeenCalledWith({ id: "disegno.path.convertAnchors", selection: ["p1"], value: { to: "smooth", anchors: [PUNTO] } });
    expect(spia.select).toHaveBeenCalledWith(["p1"], true);
    expect(spia.rileggiStato).toHaveBeenCalledWith("directSelection");
  });

  it("senza punti scelti non manda niente", async () => {
    const { ctx, comando } = finto([], esito());
    await comandoSuiPunti(ctx, COMANDO_TOGLI_PUNTI, {});
    expect(comando).not.toHaveBeenCalled();
  });

  it("un rifiuto si dice e non cambia il disegno; lo stato si rilegge lo stesso", async () => {
    const { ctx, spia } = finto([PUNTO], esito({ refused: "empty" as DrawingOutcome["refused"] }));
    await comandoSuiPunti(ctx, COMANDO_TOGLI_PUNTI, {});
    expect(spia.commit).not.toHaveBeenCalled();
    expect(spia.refuse).toHaveBeenCalledTimes(1);
    expect(spia.rileggiStato).toHaveBeenCalledWith("directSelection");
  });

  it("gli argomenti rifiutati si dicono con la frase del motore; il motore muto lo si dice", async () => {
    const rifiutati = finto([PUNTO], { kind: "argomenti", message: "Punto non valido" });
    await comandoSuiPunti(rifiutati.ctx, COMANDO_TOGLI_PUNTI, {});
    expect(rifiutati.spia.refuse).toHaveBeenCalledWith("Punto non valido");
    const muto = finto([PUNTO], null);
    await comandoSuiPunti(muto.ctx, COMANDO_TOGLI_PUNTI, {});
    expect(muto.spia.refuse).toHaveBeenCalledTimes(1);
    expect(muto.spia.commit).not.toHaveBeenCalled();
  });

  it("a editor chiuso l'esito in volo si butta", async () => {
    const { ctx, spia } = finto([PUNTO], esito());
    const andata = comandoSuiPunti(ctx, COMANDO_CONVERTI_PUNTI, { to: "corner" });
    spia.disposed = true;
    await andata;
    expect(spia.select).not.toHaveBeenCalled();
    expect(spia.rileggiStato).not.toHaveBeenCalled();
  });
});
