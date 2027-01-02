// @vitest-environment happy-dom
// Un comando chiesto al motore, visto da chi chiude Fub: da un tasto, dal menu o
// da un clic è in viaggio dalla pressione, anche mentre la sua famiglia si
// carica. Una finestra che aspetta la persona non trattiene nessuno, una
// famiglia che non arriva nemmeno, e una lettura non è una modifica.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DrawingOutcome } from "../../../host/contract";
import { createFakeHost } from "../../../host/fake";
import { DocumentSessionCollection } from "../../../state/document-session";
import { fakeApi } from "../../../state/document-session-test-support";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";
import type { MotoreDelDisegno } from "../motore/gesti";
import { InViaggio } from "../motore/in-viaggio";
import { apriSessione, type SessioneMotore } from "../motore/sessione";
import { creaAppuntiCompleto } from "./appunti";
import type { StatoFamiglia } from "./carica";
import { passoSulTesto } from "./facce-testo";
import { apri, type Completo } from "./index";
import { indiceDi, type VoceIndice } from "./indice";
import { creaPortaLivelli } from "./livelli-porta";
import { creaPortaTemi } from "./temi-porta";

vi.mock("../../../platform/clipboard", async (real) => ({ ...(await real<typeof import("../../../platform/clipboard")>()), readClipboard: () => new Promise(() => {}) }));

const vite: Lifetime[] = [];
const vita = (): Lifetime => {
  const life = openLifetime();
  vite.push(life);
  return life;
};
afterEach(() => {
  for (const life of vite.splice(0)) life.close();
  document.body.replaceChildren();
});

const voce = (id: string, extra: Partial<VoceIndice> = {}): VoceIndice => ({
  fonte: "motore", id, chiamata: { comando: `disegno.${id}` }, etichetta: { it: `Voce ${id}`, en: `Item ${id}` },
  posto: "menu/oggetto", famiglia: "forme", tasto: null, effetto: "cambia", finestra: false, ...extra,
});
const ESITO: DrawingOutcome = { revision: "1", preview: null, ops: "[]", selection: ["k1"], losses: [], refused: null, frame: null, reading: null };

/// Il Completo con la famiglia «forme» ferma finché non la si fa arrivare.
async function monta(voci: readonly VoceIndice[], inFila?: () => Promise<null>) {
  const viaggio = new InViaggio();
  const comando = vi.fn(() => Promise.resolve(ESITO));
  const comandi = () => Promise.resolve(voci.map((una) => ({ id: `disegno.${una.id}`, enabled: true, disabled_reason: null })));
  const sessione = { comandi, comando } as unknown as SessioneMotore;
  const motore = { adesso: () => sessione, pronta: () => Promise.resolve(sessione), assente: () => null, quandoCambia: () => () => {}, inViaggio: viaggio } as unknown as MotoreDelDisegno;
  let arriva: (come: "pronta" | "no-memory" | "motore") => void = () => {};
  const radice = document.createElement("div");
  document.body.append(radice);
  const commit = vi.fn(() => true);
  const completo: Completo = apri({ motore, life: vita() }, {
    indice: () => Promise.resolve(indiceDi({ voci: [...voci] })),
    prepara: (famiglia: string) => famiglia !== "forme" ? Promise.resolve("pronta" as const) : new Promise((resolve) => { arriva = resolve as typeof arriva; }),
    moduli: { "./famiglie/forme/index.ts": () => Promise.resolve({ default: { registra: () => undefined } }) },
    tasti: {
      radice, selezione: () => ["k1"], anteprima: () => {}, stato: () => ({ vuoleTesto: false, componendo: false }),
      leggi: () => [{ op: "remove", target: "k1" }] as never, commit, annuncia: () => {}, seleziona: () => {}, piattaforma: "other",
      ...(inFila === undefined ? {} : { inFila }),
    },
  } as never);
  await new Promise((r) => setTimeout(r, 0));
  return { completo, viaggio, comando, commit, radice, arriva: (come: Parameters<typeof arriva>[0]) => arriva(come) };
}
const AZIONI = { strumento: () => {}, client: () => {}, riprova: () => {} };
const giro = (): Promise<void> => new Promise((r) => setTimeout(r, 10));

describe("un comando mentre la sua famiglia si carica", () => {
  const strade: readonly [string, (m: Awaited<ReturnType<typeof monta>>) => Promise<void>][] = [
    ["da un tasto", async ({ radice }) => {
      radice.dispatchEvent(new KeyboardEvent("keydown", { key: "j", ctrlKey: true, altKey: true, bubbles: true }));
    }],
    ["dal menu", async ({ completo }) => {
      const menu = await completo.menu(() => ["k1"], AZIONI as never);
      menu.flatMap((gruppo) => (Array.isArray(gruppo.items) ? gruppo.items : [])).find((una) => una.label === "Voce shape.star")!.run!();
    }],
    ["dal clic di uno strumento", async ({ completo }) => {
      completo.clicStrumento("star", { x: 1, y: 2 });
    }],
  ];
  for (const [nome, chiedi] of strade) {
    it(`${nome} è in viaggio dalla pressione, e chi chiude lo aspetta`, async () => {
      const m = await monta([voce("shape.star", { tasto: "Cmd+Alt+j" })]);
      await chiedi(m);
      expect(m.viaggio.any()).toBe(true);
      await giro();
      expect(m.comando).not.toHaveBeenCalled();
      expect(m.viaggio.any()).toBe(true);
      const atteso = m.viaggio.landed();
      m.arriva("pronta");
      await atteso;
      expect(m.commit).toHaveBeenCalledTimes(1);
      expect(m.viaggio.any()).toBe(false);
    });
  }

  it("la famiglia non si carica: chi chiude lo sa una volta, col motivo, e poi passa", async () => {
    const m = await monta([voce("shape.star", { tasto: "Cmd+Alt+j" })]);
    m.completo.clicStrumento("star", { x: 1, y: 2 });
    await giro();
    const atteso = m.viaggio.landed();
    m.arriva("no-memory");
    await expect(atteso).rejects.toThrow("rifiutata");
    expect(m.viaggio.any()).toBe(false);
    await m.viaggio.landed();
  });

  it("la fila dei gesti non risponde: il comando non è partito, e chi chiude lo sa", async () => {
    const m = await monta([voce("shape.star")], () => Promise.resolve(null));
    m.completo.clicStrumento("star", { x: 1, y: 2 });
    await giro();
    const atteso = m.viaggio.landed();
    m.arriva("pronta");
    await expect(atteso).rejects.toThrow("rifiutata");
  });

  it("una finestra aspetta la persona: non trattiene chi chiude", async () => {
    const m = await monta([voce("shape.star", { finestra: true })]);
    m.completo.clicStrumento("star", { x: 1, y: 2 });
    await giro();
    expect(m.viaggio.any()).toBe(false);
  });
});

describe("gli appunti del Completo", () => {
  const CONFLITTI: DrawingOutcome = { ...ESITO, ops: null, reading: { swatches: [{ name: "Blu" }] } };
  it("un incolla è in viaggio, ma non mentre chiede quali campioni tenere", async () => {
    const viaggio = new InViaggio();
    const ids: string[] = [];
    const sessione = { comando: async ({ id }: { id: string }) => {
      ids.push(id);
      return id.endsWith("conflicts") ? CONFLITTI : ESITO;
    } };
    const motore = { pronta: async () => sessione, inViaggio: viaggio } as unknown as MotoreDelDisegno;
    const appunti = creaAppuntiCompleto({ motore, vita: vita(), selezione: () => [], applica: () => true, applicaEntrato: () => true, annuncia: () => {} } as never);
    const lettura = { testo: "ciao", svg: null, immagini: [], altri: [] };
    const fatto = appunti.incolla(lettura);
    expect(viaggio.any()).toBe(true);
    await vi.waitFor(() => expect(document.querySelector('[role="dialog"], dialog')).not.toBeNull());
    await giro();
    expect(viaggio.any()).toBe(false);
    const unisci = document.querySelector<HTMLButtonElement>(".primary, [data-kind='primary'], [data-autofocus]") ?? [...document.querySelectorAll("button")].slice(-1)[0]!;
    unisci.click();
    await fatto;
    expect(ids[ids.length - 1]).toMatch(/^disegno\.edit\.paste/);
    // La lettura degli appunti dal menu può chiedere un permesso: non trattiene.
    void appunti.incollaDaMenu();
    await giro();
    expect(viaggio.any()).toBe(false);
  });
});

/// Una sessione vera del motore, che rifiuta ogni comando; `aperto` finge un tracciato aperto.
async function sessioneVera() {
  const fake = createFakeHost({ drawing: { gesto: () => ESITO, comando: () => ({ ...ESITO, ops: null, refused: "too_large" }) } });
  const api = fakeApi();
  const testo = '<svg xmlns="http://www.w3.org/2000/svg"/>';
  api.readDocument = async () => ({ text: testo, revision: "r", format_id: "svg", source_kind: "text", text_kind: "source" });
  const sessions = new DocumentSessionCollection(api, () => "/vault");
  await sessions.read("p.svg");
  const viaggio = new InViaggio();
  const sessione = await apriSessione(fake.module.api, "p.svg", testo, sessions.get("p.svg")!, { vault: "/vault", inViaggio: viaggio }) as SessioneMotore;
  const motore = { assente: () => null, pronta: async () => sessione, adesso: () => sessione, inViaggio: viaggio } as unknown as MotoreDelDisegno;
  return { sessione, motore, viaggio };
}
const PRONTA = { famiglia: async (): Promise<StatoFamiglia> => ({ kind: "pronta" }) } as never;

describe("una lettura non è una modifica", () => {
  it("rifiutata, non ferma chi chiude; un comando che cambia sì", async () => {
    const { sessione, motore, viaggio } = await sessioneVera();
    const dipendenze = { motore, carica: PRONTA, vita: vita(), selezione: () => ["k1"], leggi: () => null } as never;
    const letture: readonly (() => Promise<unknown>)[] = [
      () => creaPortaTemi(dipendenze).elenco(),
      () => creaPortaLivelli(dipendenze).comando({ kind: "elimina", livello: "l1" }),
      () => passoSulTesto(dipendenze, "type.bold"),
    ];
    for (const leggi of letture) {
      const fatta = leggi();
      const atteso = viaggio.landed();
      await fatta;
      await atteso;
      expect(viaggio.mark()).toBe("0");
    }
    void sessione.comando({ id: "disegno.edit.clear", selection: [], value: {} });
    await expect(viaggio.landed()).rejects.toThrow("rifiutata");
    await sessione.chiudi();
  });

  it("col tracciato aperto lo chiude e risponde subito, come prima", async () => {
    const { sessione, viaggio } = await sessioneVera();
    let chiuso = 0;
    const gesto = { phase: "commit", tool: "rect", layer: null, selection: [], zoom: 1, snap: { grid: null, free: false }, style: { stroke: "#000", width: 1, fill: null }, text: null, frame: null, events: [] } as never;
    sessione.tieniAperto({ chiusura: () => gesto, chiuso: () => { chiuso++; } });
    expect(await sessione.comando({ id: "disegno.document.inspect", selection: [], value: {} }, { nonScrive: true })).toMatchObject({ refused: "too_large" });
    expect(chiuso).toBe(1);
    expect(viaggio.any()).toBe(false);
    await sessione.chiudi();
  });
});
