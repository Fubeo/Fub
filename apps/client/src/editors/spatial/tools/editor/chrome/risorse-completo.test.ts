// @vitest-environment happy-dom
// La scheda Risorse del Completo, nell'editor intero: segue la selezione e il disegno mentre è
// aperta, e si rimette in pari quando la si riapre. Il motore e il Completo sono finti; una sezione
// spia guarda che cosa le arriva a ogni giro.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DrawingOutcome } from "../../../../../host/contract";
import { createFakeHost, type DrawingFake, type FakeHost } from "../../../../../host/fake";
import { DocumentSessionCollection } from "../../../../../state/document-session";
import { fakeApi } from "../../../../../state/document-session-test-support";
import { openLifetime, type Lifetime } from "../../../../../ui/lifetime";
import { motoreDa, type MotoreAperto } from "../../../motore/gesti";
import { apriSessione } from "../../../motore/sessione";
import { SceneEngine } from "../../../scene/engine";
import { creaSezioni, type ContestoSezione } from "../../../completo/sezioni";
import { doc } from "../../../scene/test-support";
import { createDrawEditor, type DrawEditor } from "../../editor";
import { DEFAULT_GRID } from "../../grid";
import { LAYER } from "../../test-support";
import { inlineChrome, type DrawChrome } from "./hosts";

vi.mock("../../../../../host/query", async (real) => ({
  ...(await real<typeof import("../../../../../host/query")>()),
  settings: () => Promise.resolve([]),
}));
vi.mock("../../../../../state/components", async (real) => ({
  ...(await real<typeof import("../../../../../state/components")>()),
  components: () => ({ on: (id: string) => id === "fub.disegno-completo" }),
  onComponents: () => () => undefined,
}));
const finto = vi.hoisted(() => ({ apri: vi.fn(), copia: vi.fn(), clic: vi.fn() }));
vi.mock("../../../completo", () => ({ apri: finto.apri }));

const PIENA = "oa1a1a1a1";
const CAMPIONE = '<linearGradient id="r1a1a1a1a" fub:role="swatch" fub:name="Blu"><stop stop-color="#0072b2"/></linearGradient>';
const SVG = doc(
  `<title>Prova</title><defs>${CAMPIONE}</defs>${LAYER}` +
    `<rect id="${PIENA}" x="10" y="10" width="40" height="40" fill="#d55e00" stroke="#0072b2" stroke-width="5"/>` +
    `<rect id="ob2b2b2b2" x="60" y="10" width="40" height="40" fill="none" stroke="#009e73" stroke-width="3"/>` +
    `<rect id="oc3c3c3c3" x="110" y="10" width="40" height="40" fill="#cc79a7" stroke="none"/></g>`,
);

let host: HTMLElement;
let owner: Lifetime;
let sessions: DocumentSessionCollection;
let motore: MotoreAperto;
let fake: FakeHost;
let editor: DrawEditor;
let parti: Parameters<DrawChrome["place"]>[1];
/// Che cosa ha visto la sezione a ogni giro: quanti oggetti, il riempimento, i campioni.
let giri: { readonly numero: number; readonly pieno: unknown; readonly campioni: readonly string[] }[];

const settle = async (): Promise<void> => {
  for (let i = 0; i < 8; i++) await vi.advanceTimersByTimeAsync(16);
};

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame"] });
  finto.copia.mockResolvedValue({ riempimento: true, contorno: true, opacita: true, testo: true });
  giri = [];
  const sezioni = creaSezioni();
  sezioni.registra({
    id: "spia",
    scheda: "risorse",
    titolo: "Spia",
    disegna: (c: ContestoSezione) => {
      giri.push({ numero: c.sel.numero, pieno: c.colori.riempimento?.valore, campioni: (c.campioni?.elenco ?? []).map((uno) => uno.name) });
    },
  });
  for (const [id, scheda] of [["swatches", "risorse"], ["contorno", "design"]] as const) {
    sezioni.registra({ id, scheda, titolo: id, disegna: () => undefined });
  }
  sezioni.registra({ id: "blend", scheda: "design", titolo: "blend", quando: (sel) => sel.numero > 0, disegna: () => undefined });
  finto.apri.mockImplementation(() => ({
    sezioni,
    spazio: () => undefined,
    colonna: () => [],
    strumentoMotore: () => null,
    ascoltaColonna: () => () => undefined,
    conMotore: () => true,
    gemello: () => null,
    cassetto: () => undefined,
    preparaStrumento: () => Promise.resolve(true),
    fila: () => null,
    clicStrumento: finto.clic,
    gestoFinito: () => undefined,
    copiaDelContagocce: finto.copia,
  }));
  host = document.createElement("div");
  document.body.append(host);
  owner = openLifetime();
  const stato = { busy: false, transforming: false, wants_text: false, composing: false, cursor: "arrow", options: null };
  const esito: Omit<DrawingOutcome, "revision" | "selection"> = { preview: null, ops: null, losses: [], refused: null, frame: null, state: stato, reading: null };
  fake = createFakeHost({
    drawing: {
      comando: () => ({ ...esito, revision: "rev-1", selection: [] }),
      gesto: (gesture) => ({ ...esito, revision: gesture.revision, selection: gesture.selection }),
    } as DrawingFake,
  });
  const api = fakeApi();
  api.readDocument = async () => ({ text: SVG, revision: "rev-1", format_id: "svg", source_kind: "text", text_kind: "source" });
  sessions = new DocumentSessionCollection(api, () => "/vault");
  await sessions.read("prova.svg");
  motore = motoreDa(() => apriSessione(fake.module.api, "prova.svg", SVG, sessions.get("prova.svg")!, { vault: "/vault" }));
  await settle();
  const cromatura = inlineChrome();
  const chrome: DrawChrome = {
    ...cromatura,
    place: (dove, pezzi) => {
      parti = pezzi;
      cromatura.place(dove, pezzi);
    },
  };
  editor = createDrawEditor(host, SceneEngine.open(SVG), owner, { motore, workspace: "full", grid: DEFAULT_GRID, chrome });
  await vi.waitFor(() => expect(finto.apri).toHaveBeenCalled());
  await settle();
});

afterEach(async () => {
  owner.close();
  host.remove();
  await motore.chiudi();
  sessions.closeAll();
  vi.useRealTimers();
  vi.clearAllMocks();
});

const ultimo = () => giri[giri.length - 1];

/// Apre o chiude la scheda Risorse, come fa l'ispettore.
async function risorse(aperta: boolean): Promise<void> {
  const pezzo = parti.panels.find((uno) => uno.id === "resources")!.pieces[0]!;
  if (aperta) pezzo.open();
  else pezzo.close();
  await settle();
}

describe("Risorse segue il disegno", () => {
  it("si rifà quando cambia la selezione, coi colori di ciò che è scelto", async () => {
    await risorse(true);
    expect(ultimo()).toEqual({ numero: 0, pieno: undefined, campioni: ["Blu"] });
    editor.select([PIENA]);
    await settle();
    expect(ultimo()).toEqual({ numero: 1, pieno: "#d55e00", campioni: ["Blu"] });
    const quanti = giri.length;
    editor.select([PIENA]);
    await settle();
    expect(giri).toHaveLength(quanti);
  });

  it("si rifà quando cambiano i campioni del disegno", async () => {
    await risorse(true);
    editor.setEngine(SceneEngine.open(SVG.replace(CAMPIONE, CAMPIONE + CAMPIONE.replace("r1a1a1a1a", "r2b2b2b2b").replace("Blu", "Mare"))));
    await settle();
    expect(ultimo()?.campioni).toEqual(["Blu", "Mare"]);
  });

  it("chiusa non si rifà, e riaperta è già in pari", async () => {
    await risorse(true);
    await risorse(false);
    const quanti = giri.length;
    editor.select([PIENA]);
    await settle();
    expect(giri).toHaveLength(quanti);
    await risorse(true);
    expect(ultimo()).toMatchObject({ numero: 1, pieno: "#d55e00" });
  });
});

describe("un pannello scelto dalla ricerca", () => {
  /// Fa partire la voce come la ricerca e i tasti: la strada che l'editor dà al Completo.
  const esegui = async (id: string): Promise<void> => {
    const opzioni = finto.apri.mock.calls[0]!.find((uno) => typeof (uno as { tasti?: unknown } | undefined)?.tasti === "object") as {
      tasti: { client: (id: string) => void };
    };
    opzioni.tasti.client(id);
    await settle();
  };
  const fuoco = (): string => (document.activeElement?.textContent ?? "").trim();

  it("apre la sua scheda e porta il fuoco sulla sezione", async () => {
    await esegui("swatches");
    expect(fuoco()).toBe("swatches");
    expect(document.activeElement?.getAttribute("aria-expanded")).toBe("true");
    await esegui("stroke");
    expect(fuoco()).toBe("contorno");
  });

  it("una sezione che chiede una selezione si apre con quella", async () => {
    editor.select([PIENA]);
    await esegui("blend");
    expect(fuoco()).toBe("blend");
  });
});
