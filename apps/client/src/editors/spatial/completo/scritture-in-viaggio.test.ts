// @vitest-environment happy-dom
// I campi del Completo che scrivono attraverso il motore, visti da chi chiude
// Fub o ricarica: il nome di una tavola battuto e non confermato parte e si
// aspetta, uno già mandato si aspetta, e uno che non entra dice perché. Il campo,
// il percorso dei comandi, la sessione del motore e quella del documento sono
// quelli veri; l'host è finto.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DrawingOutcome } from "../../../host/contract";
import { createFakeHost } from "../../../host/fake";
import { DocumentSessionCollection } from "../../../state/document-session";
import { Closing } from "../../../state/document-session-held";
import { fakeApi } from "../../../state/document-session-test-support";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";
import { operationFromText } from "../../core/text-operation";
import { motoreDa, type MotoreAperto } from "../motore/gesti";
import { InViaggio } from "../motore/in-viaggio";
import { apriSessione, TEMPO_LIMITE_MS } from "../motore/sessione";
import type { Op } from "../scene/ops";
import { dichiaraRifiutati } from "../tools/campi-rifiutati";
import type { ContestoCompleto } from "./carica";
import { sezioneTavole } from "./famiglie/tavole/sezione";
import { TESTI } from "./famiglie/tavole/testi";
import { apri } from "./index";
import { indiceDi, type VoceIndice } from "./indice";

const box = vi.hoisted(() => ({ sessions: null as unknown }));
vi.mock("../../../state/document-session", async (real) => {
  const vero = await real<typeof import("../../../state/document-session")>();
  return {
    ...vero,
    documentSessions: new Proxy({}, { get: (_t, nome) => {
      const vere = box.sessions as Record<string | symbol, unknown>;
      const valore = vere[nome];
      return typeof valore === "function" ? valore.bind(vere) : valore;
    } }),
  };
});
vi.mock("../../../state/document-controller", () => ({ freezeDocumentSurfaces: () => {}, showHeldDocuments: async () => {} }));
const { recordEverything } = await import("../../../state/hold-surfaces");
const { asksBeforeLeaving } = await import("../../../state/open-fields");

const DOC = "prova.svg";
const TESTO = "<svg>Tavola 1</svg>";
const VOCE: VoceIndice = {
  fonte: "motore", id: "artboard.setProps", chiamata: { comando: "disegno.artboard.setProps" }, etichetta: { it: "Opzioni tavola", en: "Artboard options" },
  posto: "menu/oggetto", famiglia: "tavole", tasto: null, effetto: "cambia", finestra: true,
};
const OK: DrawingOutcome = { revision: "0", preview: null, ops: "[]", selection: [], losses: [], refused: null, frame: null, reading: null };

let vita: Lifetime;
let sessions: DocumentSessionCollection;
let motore: MotoreAperto;
let risposta: (nome: string) => DrawingOutcome | Promise<DrawingOutcome>;
let mandati: string[];

async function monta(): Promise<{ nome: HTMLInputElement; larghezza: HTMLInputElement }> {
  const fake = createFakeHost({ drawing: { comando: () => OK } });
  const api = { ...fake.module.api, drawingCommand: async (_i: string, richiesta: { value: unknown }) => {
    const { name } = richiesta.value as { name: string };
    mandati.push(name);
    return risposta(name);
  } } as typeof fake.module.api;
  const doc = fakeApi();
  doc.readDocument = async () => ({ text: TESTO, revision: "rev-1", format_id: "svg", source_kind: "text", text_kind: "source" });
  sessions = new DocumentSessionCollection(doc, () => "/vault");
  box.sessions = sessions;
  await sessions.read(DOC);
  const inViaggio = new InViaggio();
  motore = motoreDa(() => apriSessione(api, DOC, TESTO, sessions.get(DOC)!, { vault: "/vault", inViaggio }), inViaggio);
  sessions.attachSurface(DOC, { id: "editor", sync: () => {}, inFlight: motore.inViaggio! });
  let esegui: ContestoCompleto["esegui"] = () => Promise.resolve();
  const completo = apri({ motore, life: vita }, {
    indice: () => Promise.resolve(indiceDi({ voci: [VOCE] })),
    prepara: () => Promise.resolve("pronta"),
    moduli: { "./famiglie/tavole/index.ts": () => Promise.resolve({ default: { registra: (ctx: ContestoCompleto) => { esegui = ctx.esegui; } } }) },
    tasti: {
      radice: document.body, selezione: () => [], anteprima: () => {}, stato: () => ({ vuoleTesto: false, componendo: false }),
      leggi: () => [{ op: "remove", target: "x" }] as unknown as readonly Op[],
      commit: () => {
        const prima = sessions.text(DOC)!;
        const text = `<svg>${mandati[mandati.length - 1]}</svg>`;
        sessions.acceptSurfaceChange(DOC, "editor", { text, operation: operationFromText(prima, text) });
        return true;
      },
      annuncia: () => {}, seleziona: () => {}, piattaforma: "other",
    },
  });
  await completo.carica.famiglia("tavole");
  const pannello = document.createElement("div");
  document.body.append(pannello);
  dichiaraRifiutati([pannello], vita);
  // Come la registra la famiglia (`famiglie/tavole/index.ts`).
  sezioneTavole(TESTI, esegui).disegna({
    corpo: pannello, sel: { numero: 0, punti: [] }, motore, misure: {}, colori: {}, aggiorna: () => {}, rileggi: () => {}, vita,
    tavole: { elenco: [{ id: "b0", nome: "Tavola 1", rect: [0, 0, 300, 200] }], attuale: "b0", visita: () => {} },
  });
  return {
    nome: pannello.querySelector<HTMLInputElement>(".draw-artboards-name-input")!,
    larghezza: pannello.querySelector<HTMLInputElement>('[data-field="tavole.larghezza"] input')!,
  };
}

/// Batte `testo`; come nel browser, uscendo dal campo arriva il suo `change`.
function batti(campo: HTMLInputElement, testo: string): void {
  campo.focus();
  campo.value = testo;
  campo.addEventListener("blur", () => campo.dispatchEvent(new Event("change", { bubbles: true })), { once: true });
}

beforeEach(() => {
  vita = openLifetime();
  mandati = [];
  risposta = () => OK;
});
afterEach(async () => {
  vita.close();
  await motore.chiudi();
  sessions.closeAll();
  document.body.replaceChildren();
});

describe("il nome di una tavola, e chi chiude", () => {
  it("battuto e non confermato: chiudendo parte, si aspetta, e il documento lo ha", async () => {
    const { nome } = await monta();
    risposta = () => new Promise((resolve) => setTimeout(() => resolve(OK), 30));
    batti(nome, "Copertina");
    expect(await recordEverything(new Closing())).toEqual([]);
    expect(mandati).toEqual(["Copertina"]);
    expect(sessions.text(DOC)).toBe("<svg>Copertina</svg>");
    expect(sessions.writesInFlight()).toBe(false);
  });

  it("confermati, il nome e la larghezza partono senza aprire la finestra delle opzioni", async () => {
    const { nome, larghezza } = await monta();
    batti(nome, "Copertina");
    nome.blur();
    await vi.waitFor(() => expect(mandati).toEqual(["Copertina"]));
    larghezza.focus();
    larghezza.value = "250";
    larghezza.dispatchEvent(new Event("input", { bubbles: true }));
    larghezza.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await vi.waitFor(() => expect(mandati).toHaveLength(2));
    expect(document.querySelector('[role="dialog"], dialog')).toBeNull();
  });

  it("ricaricando ci si ferma, da battuto e da mandato, finché il motore non ha risposto", async () => {
    const { nome } = await monta();
    let rispondi = (): void => {};
    risposta = () => new Promise((resolve) => { rispondi = () => resolve(OK); });
    const inPericolo = (): boolean => sessions.writesInFlight();
    batti(nome, "Copertina");
    expect(inPericolo()).toBe(false);
    expect(asksBeforeLeaving(inPericolo)).toBe(true);
    await vi.waitFor(() => expect(mandati).toEqual(["Copertina"]));
    expect(inPericolo()).toBe(true);
    rispondi();
    await vi.waitFor(() => expect(inPericolo()).toBe(false));
    expect(sessions.text(DOC)).toBe("<svg>Copertina</svg>");
  });

  it("rifiutato dal motore: la chiusura si ferma una volta con la ragione, poi si può uscire", async () => {
    const { nome } = await monta();
    risposta = () => ({ ...OK, refused: "too_large" });
    batti(nome, "Copertina");
    const [rifiuto] = await recordEverything(new Closing());
    expect(rifiuto!.doc).toBe(DOC);
    expect(rifiuto!.reason).toContain("non è rimasta aperta (");
    expect(sessions.text(DOC)).toBe(TESTO);
    // La tavola ha ancora il nome di prima, e il campo lo riprende al giro dopo.
    nome.value = "Tavola 1";
    expect(await recordEverything(new Closing())).toEqual([]);
  });

  it("il motore non risponde: scaduta la sua attesa la chiusura si ferma con la ragione, e la seconda passa", async () => {
    const { nome } = await monta();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      risposta = () => new Promise(() => {});
      batti(nome, "Copertina");
      const chiusura = recordEverything(new Closing());
      await vi.advanceTimersByTimeAsync(TEMPO_LIMITE_MS + 100);
      const [rifiuto] = await chiusura;
      expect(mandati).toEqual(["Copertina"]);
      expect(rifiuto!.doc).toBe(DOC);
      expect(rifiuto!.reason).toContain("non è rimasta aperta");
      expect(sessions.writesInFlight()).toBe(false);
      nome.value = "Tavola 1";
      const seconda = recordEverything(new Closing());
      await vi.advanceTimersByTimeAsync(100);
      expect(await seconda).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("una misura che non si legge ferma la chiusura col campo e la ragione, ed Esc la lascia", async () => {
    const { larghezza } = await monta();
    larghezza.focus();
    larghezza.value = "3 mele";
    const [rifiuto] = await recordEverything(new Closing());
    expect(rifiuto!.doc).toContain("Larghezza");
    expect(rifiuto!.reason).toContain("Esc");
    expect(document.activeElement).toBe(larghezza);
    expect(mandati).toEqual([]);
    larghezza.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(await recordEverything(new Closing())).toEqual([]);
  });
});
