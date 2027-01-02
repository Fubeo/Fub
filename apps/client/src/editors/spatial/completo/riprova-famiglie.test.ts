// @vitest-environment happy-dom
// Ciò che un comando del Completo fa quando un suo pezzo non arriva, e il suo tasto: una famiglia in
// errore si riprova al clic dopo, l'indice che non arriva si dice, e un tasto dell'utente fa quello
// che fa la stessa voce del menu.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MotoreDelDisegno } from "../motore/gesti";
import type { SessioneMotore } from "../motore/sessione";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";
import { t } from "../strings";
import { nomeVoce, type VoceRicerca } from "./comandi";
import { apri } from "./index";
import { indiceDi, type Indice } from "./indice";
import indiceGenerato from "./indice.generated.json";
import type { ModificheTasti } from "./tasti";

const INDICE = indiceDi(indiceGenerato as never);
const ESITO = { revision: "1", preview: null, ops: "[]", selection: ["k1"], losses: [], refused: null, frame: null };
const AZIONI = { strumento: vi.fn(), client: vi.fn(), riprova: vi.fn() };

const vite: Lifetime[] = [];
afterEach(() => {
  for (const vita of vite.splice(0)) vita.close();
  document.body.replaceChildren();
});

function nomeDi(id: string): string {
  return nomeVoce(INDICE.voci.find((voce) => voce.id === id)!);
}

interface Scelte {
  readonly indice?: () => Promise<Indice>;
  /// Le risposte della preparazione della famiglia provata, in ordine; poi è pronta.
  readonly risposte?: unknown[];
  readonly famiglia?: string;
  readonly modifiche?: ModificheTasti;
}

function completoCon(scelte: Scelte = {}) {
  const comando = vi.fn((_passo: unknown) => Promise.resolve(ESITO));
  const sessione = { comandi: () => Promise.resolve([]), comando } as unknown as SessioneMotore;
  const motore = { adesso: () => sessione, pronta: () => Promise.resolve(sessione), assente: () => null } as unknown as MotoreDelDisegno;
  const vita = openLifetime();
  vite.push(vita);
  const radice = document.createElement("div");
  document.body.append(radice);
  const annuncia = vi.fn();
  const strumento = vi.fn();
  const risposte = [...(scelte.risposte ?? [])];
  const modulo = () => Promise.resolve({ default: { registra: () => undefined } });
  const completo = apri(
    { motore, life: vita } as never,
    {
      indice: scelte.indice ?? (() => Promise.resolve(INDICE)),
      prepara: (famiglia: string) => Promise.resolve(famiglia === scelte.famiglia ? (risposte.shift() ?? "pronta") : "pronta"),
      moduli: Object.fromEntries(["trasforma", "tracciati", "grafici", "colore", "dinamici"].map((una) => [`./famiglie/${una}/index.ts`, modulo])),
      tasti: {
        radice,
        selezione: () => ["k1"],
        anteprima: vi.fn(),
        stato: () => ({ vuoleTesto: false, componendo: false }),
        leggi: () => [],
        commit: vi.fn(() => true),
        annuncia,
        seleziona: vi.fn(),
        strumento,
        modifiche: () => scelte.modifiche ?? {},
        piattaforma: "other",
      },
    } as never,
  );
  return { completo, radice, annuncia, strumento, comando };
}

async function riga(completo: ReturnType<typeof completoCon>["completo"], id: string): Promise<VoceRicerca> {
  const righe = await completo.ricerca(() => ["k1"], AZIONI);
  const una = righe?.find((voce) => voce.key === id);
  if (una === undefined) throw new Error(`manca la riga «${id}»`);
  return una;
}

/// Il tasto dell'utente per una voce che di suo non ne ha.
function premi(radice: HTMLElement): void {
  radice.dispatchEvent(new KeyboardEvent("keydown", { key: "j", ctrlKey: true, altKey: true, bubbles: true, cancelable: true }));
}

describe("una famiglia in errore si riprova al clic", () => {
  it("la finestra di un comando non si apre senza le sue parole, e il clic dopo la apre", async () => {
    const { completo, annuncia } = completoCon({ famiglia: "trasforma", risposte: [{ errore: "no-memory" }] });
    (await riga(completo, "object.move")).run();
    await vi.waitFor(() => expect(annuncia).toHaveBeenCalledWith(t("draw.comando.nonPronto.memoria", { comando: nomeDi("object.move") })));
    expect(document.querySelector('[data-action="ok"]')).toBeNull();

    (await riga(completo, "object.move")).run();
    await vi.waitFor(() => expect(document.querySelector('[data-action="ok"]')).not.toBeNull());
    expect(annuncia).toHaveBeenCalledTimes(1);
  });

  it("i Dati del grafico lo dicono, e il clic dopo li apre", async () => {
    const { completo, annuncia, comando } = completoCon({ famiglia: "grafici", risposte: [{ errore: "motore" }] });
    (await riga(completo, "graph.setData")).run();
    await vi.waitFor(() => expect(annuncia).toHaveBeenCalledWith(t("draw.window.failed")));
    expect(comando).not.toHaveBeenCalled();
    expect(document.querySelector('[role="dialog"]')).toBeNull();

    (await riga(completo, "graph.setData")).run();
    // Pronta la famiglia, la finestra legge i dati dal motore.
    await vi.waitFor(() => expect(comando).toHaveBeenCalled());
  });
});

describe("l'indice che non arriva", () => {
  it("un pulsante di una sezione lo dice, e non resta muto", async () => {
    let chieste = 0;
    const { completo, annuncia, comando } = completoCon({
      // La prima richiesta porta le sezioni; quelle dopo si rifiutano.
      indice: () => (chieste++ === 0 ? Promise.resolve(INDICE) : Promise.reject(new Error("rete"))),
    });
    await Promise.resolve();
    const corpo = document.createElement("div");
    completo.sezioni
      .di("design")
      .find((una) => una.id === "allinea")!
      .disegna!({ corpo, sel: { numero: 2 }, motore: null, aggiorna: () => undefined, vita: openLifetime() } as never);
    corpo.querySelector<HTMLButtonElement>('button[data-id="align.horizontalLeft"]')!.click();
    await vi.waitFor(() => expect(annuncia).toHaveBeenCalledWith(t("draw.completo.indice.failed")));
    expect(comando).not.toHaveBeenCalled();
  });
});

describe("un tasto dell'utente fa quello che fa la voce del menu", () => {
  it.each([
    ["path.blob", "blobBrush"],
    ["object.objectsOnPath.attach", "objectsOnPath"],
  ])("%s sceglie il suo strumento, e non manda un comando a vuoto", async (id, atteso) => {
    const { completo, radice, strumento, comando } = completoCon({ modifiche: { [id]: "Mod-Alt-j" } as never });
    await completo.menu(() => ["k1"], AZIONI);
    premi(radice);
    await vi.waitFor(() => expect(strumento).toHaveBeenCalledWith(atteso));
    expect(comando).not.toHaveBeenCalled();
  });
});
