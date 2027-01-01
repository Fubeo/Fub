// @vitest-environment happy-dom
// Le frecce nel Completo: nessuna pressione si perde, il tasto tenuto non lascia una coda.
import { describe, expect, it, vi } from "vitest";
import { openLifetime } from "../../../ui/lifetime";
import { dopoLaFila, type InFila } from "../motore/fila";
import { apri } from "./index";
import { indiceDi } from "./indice";
import indiceGenerato from "./indice.generated.json";
import { creaPassiFrecce } from "./passi-frecce";

const DESTRA = { dx: 1, dy: 0, big: false, copy: false };
const giro = (): Promise<void> => new Promise((fatto) => setTimeout(fatto, 0));

describe("i passi delle frecce", () => {
  function banco() {
    const mandati: Record<string, unknown>[] = [];
    const attese: (() => void)[] = [];
    let scelti = ["a"];
    const passo = creaPassiFrecce(
      (valori) => {
        mandati.push({ ...valori });
        return new Promise<void>((fatto) => attese.push(fatto));
      },
      () => scelti,
    );
    return { mandati, passo, finisce: async () => { attese.shift()!(); await giro(); }, sceglie: (id: string) => { scelti = [id]; } };
  }

  it("ogni pressione parte, anche con la prima in volo", () => {
    const b = banco();
    for (let n = 0; n < 5; n += 1) b.passo(DESTRA, false);
    expect(b.mandati).toEqual(Array(5).fill(DESTRA));
  });

  it("le ripetizioni in volo arrivano insieme alla prima che trova libero", async () => {
    const b = banco();
    b.passo(DESTRA, false);
    for (let n = 0; n < 3; n += 1) b.passo(DESTRA, true);
    expect(b.mandati).toHaveLength(1);
    await b.finisce();
    expect(b.mandati).toHaveLength(1);
    b.passo(DESTRA, true);
    expect(b.mandati[1]).toEqual({ ...DESTRA, dx: 4 });
  });

  it("un'altra direzione, un'altra scelta e una pressione nuova non prendono i passi di prima", async () => {
    for (const cambia of ["direzione", "scelta", "pressione"] as const) {
      const b = banco();
      b.passo(DESTRA, false);
      b.passo(DESTRA, true);
      await b.finisce();
      if (cambia === "scelta") b.sceglie("b");
      const dopo = cambia === "direzione" ? { ...DESTRA, dx: 0, dy: 1 } : DESTRA;
      b.passo(dopo, cambia !== "pressione");
      expect(b.mandati[1], cambia).toEqual(dopo);
    }
  });

  it("con Alt tenuto una copia per volta, di un passo", async () => {
    const b = banco();
    const copia = { ...DESTRA, copy: true };
    b.passo(copia, false);
    b.passo(copia, true);
    b.passo(copia, true);
    await b.finisce();
    b.passo(copia, true);
    expect(b.mandati).toEqual([copia, copia]);
  });
});

describe("le frecce fino al motore", () => {
  function completoCon() {
    const passi: unknown[] = [];
    let insieme = 0;
    let massimo = 0;
    const comando = vi.fn(async (richiesta: { id: string; value?: unknown }) => {
      if (richiesta.id === "disegno.object.nudge") {
        passi.push(richiesta.value);
        insieme += 1;
        massimo = Math.max(massimo, insieme);
        await new Promise((fatto) => setTimeout(fatto, 5));
        insieme -= 1;
      }
      return { refused: null, ops: null, reading: null, selection: [], preview: null, revision: 1 };
    });
    const sessione = { comando, comandi: () => Promise.resolve([]) };
    const motore = { adesso: () => sessione, pronta: () => Promise.resolve(sessione), assente: () => null };
    let ultimo: Promise<unknown> = Promise.resolve();
    const inFila: InFila = (lavoro, tarda) => {
      const fatto = dopoLaFila(ultimo, lavoro, tarda);
      ultimo = fatto.catch(() => {});
      return fatto;
    };
    const completo = apri(
      { motore, selection: ["oa1a1a1a1"], life: openLifetime(), announce: vi.fn() } as never,
      {
        indice: () => Promise.resolve(indiceDi(indiceGenerato as never)),
        prepara: () => Promise.resolve("pronta"),
        moduli: { "./famiglie/trasforma/index.ts": () => import("./famiglie/trasforma/index") },
        tasti: { inFila },
      } as never,
    );
    return { completo, passi, massimo: () => massimo };
  }

  it("dieci pressioni in fretta sono dieci passi, uno per volta", async () => {
    const b = completoCon();
    for (let n = 0; n < 10; n += 1) b.completo.eseguiComando("object.nudge", DESTRA);
    await vi.waitFor(() => expect(b.passi).toHaveLength(10));
    expect(b.massimo()).toBe(1);
    b.completo.chiudi();
  });

  it("la copia di una guida non si ripete mentre è in volo", async () => {
    const b = completoCon();
    const copia = { ...DESTRA, copy: true, guides: [0] };
    for (let n = 0; n < 3; n += 1) b.completo.eseguiComando("object.nudge", copia);
    await vi.waitFor(() => expect(b.passi.length).toBeGreaterThan(0));
    await new Promise((fatto) => setTimeout(fatto, 60));
    expect(b.passi).toHaveLength(1);
    b.completo.chiudi();
  });
});
