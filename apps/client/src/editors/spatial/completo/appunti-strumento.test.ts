// @vitest-environment happy-dom
// Lo strumento dopo un incolla del motore: ciò che è entrato si muove con la
// Selezione, come con gli appunti di Fub. Motore e sessione sono finti.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DrawingOutcome } from "../../../host/contract";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";
import type { MotoreDelDisegno } from "../motore/gesti";
import { appuntiCompletoDi } from "../tools/clipboard";
import { apri } from "./index";

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="30" height="20"><rect width="28" height="18"/></svg>';

function esito(extra: Partial<DrawingOutcome> = {}): DrawingOutcome {
  return { revision: "r1", preview: null, ops: null, selection: [], losses: [], refused: null, frame: null, reading: null, ...extra };
}

const vite: Lifetime[] = [];
afterEach(() => {
  for (const life of vite.splice(0)) life.close();
});

function motoreFinto(risposte: Record<string, Partial<DrawingOutcome>> = {}) {
  const chiamate: { id: string; value: unknown; preview: boolean }[] = [];
  const sessione = {
    comando: vi.fn(async (richiesta: { id: string; value: unknown; preview: boolean }) => {
      chiamate.push({ id: richiesta.id, value: richiesta.value, preview: richiesta.preview });
      return esito(risposte[richiesta.id] ?? { refused: "unsupported" });
    }),
  };
  const motore = { pronta: vi.fn(async () => sessione), assente: () => ({ perche: "spento" }) } as unknown as MotoreDelDisegno;
  return { motore, sessione, chiamate, ids: () => chiamate.map((c) => c.id) };
}

describe("lo strumento dopo un incolla del motore", () => {
  /// Il Completo aperto con un motore che risponde `paste` all'incolla.
  async function incollaNelCompleto(paste: Partial<DrawingOutcome>, commit = true): Promise<string[]> {
    const { motore } = motoreFinto({ "disegno.clipboard.importSvg": {}, "disegno.clipboard.conflicts": { reading: { names: [] } }, "disegno.edit.paste": paste });
    const vita = openLifetime();
    vite.push(vita);
    const passi: string[] = [];
    apri({ motore, life: vita }, {
      tasti: {
        radice: document.createElement("div"),
        selezione: () => [],
        anteprima: () => undefined,
        stato: () => ({ vuoleTesto: false, componendo: false }),
        leggi: () => [{ op: "remove", target: "oa1a1a1a1" }] as never,
        commit: () => commit,
        annuncia: () => undefined,
        seleziona: () => void passi.push("scelti"),
        tornaAScegliere: () => void passi.push("selezione"),
      },
    });
    await appuntiCompletoDi(motore)!.incolla({ testo: SVG, svg: SVG, immagini: [], altri: [] });
    return passi;
  }

  it("ciò che è entrato si sceglie con la Selezione", async () => {
    expect(await incollaNelCompleto({ ops: "[1]" })).toEqual(["selezione", "scelti"]);
  });

  it("un incolla rifiutato o non scritto lascia lo strumento", async () => {
    expect(await incollaNelCompleto({ refused: "locked" })).toEqual(["scelti"]);
    expect(await incollaNelCompleto({ ops: "[1]" }, false)).toEqual([]);
  });
});
