// @vitest-environment happy-dom
//
// La sessione del motore del disegno contro l'host finto: l'apertura senza
// motore, la copia che segue la `DocumentSession` a revisioni crescenti, il
// `stale` che rimanda il testo intero una volta, la fila, il tempo limite e
// la chiusura.

import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { DRAWING_COMMAND_FAMILY_PREPARE, type DrawingGesture, type DrawingOutcome, type DrawingSync, type PluginError } from "../../../host/contract";
import { createFakeHost, type DrawingFake, type FakeHost } from "../../../host/fake";
import { DocumentSessionCollection, type DocumentSessionApi } from "../../../state/document-session";
import { openLifetime } from "../../../ui/lifetime";
import { SceneEngine } from "../scene/engine";
import { doc } from "../scene/test-support";
import type { EditorContext } from "../tools/editor/context";
import { idProvvisorio } from "./livello-provvisorio";
import { apriSessione, TEMPO_LIMITE_MS, TRATTIENI_AL_PIU_MS, type ArgomentiRifiutati, type GestoMotore, type MotoreAssente, type SessioneMotore } from "./sessione";

const DOC = "disegni/mappa.svg";
const SVG = '<svg xmlns="http://www.w3.org/2000/svg">\n  <rect id="r-1" width="10" height="10"/>\n</svg>\n';

const GESTO: GestoMotore = {
  phase: "commit",
  tool: "rect",
  layer: null,
  selection: [],
  zoom: 1,
  snap: { grid: null, free: false },
  style: { stroke: "#000", width: 1, fill: null },
  text: null,
  frame: null,
  events: [{ kind: "down", x: 0, y: 0, pressure: 0.5, shift: false, alt: false, cmd: false }],
};

const esito = (revision: string, refused: DrawingOutcome["refused"] = null): DrawingOutcome => ({
  revision,
  preview: null,
  ops: refused === null ? "[]" : null,
  selection: [],
  losses: [],
  refused,
  frame: null,
});

let sessions: DocumentSessionCollection | null = null;

afterEach(() => {
  sessions?.closeAll();
  sessions = null;
  vi.useRealTimers();
});

/// Una `DocumentSession` vera sul testo dato, che salva nel vuoto.
async function documento(text: string) {
  const api: DocumentSessionApi = {
    readDocument: async () => ({ text, revision: "rev-1", format_id: "svg", source_kind: "text", text_kind: "source" }),
    openDocument: async () => ({ text, revision: "rev-1", format_id: "svg", source_kind: "text", text_kind: "source" }),
    documentClosed: async () => {},
    writeDocument: async () => "rev-2",
    resourceWrite: async () => ({ revision: "rev-2" }) as never,
    saveDraft: async () => {},
    discardDraft: async () => {},
  };
  sessions = new DocumentSessionCollection(api, () => "/vault");
  await sessions.read(DOC);
  return sessions.get(DOC)!;
}

/// Una modifica fatta da un'altra superficie: `cerca` diventa `con`.
function modifica(cerca: string, con: string): void {
  const session = sessions!.get(DOC)!;
  const before = session.text();
  const lf = before.replace(/\r\n?/g, "\n");
  const from = lf.indexOf(cerca);
  expect(from).toBeGreaterThanOrEqual(0);
  const after = before.replace(cerca, con);
  const result = sessions!.acceptSurfaceChange(DOC, "foglio", {
    text: after,
    operation: {
      beforeLength: lf.length,
      afterLength: lf.length - cerca.length + con.length,
      edits: [{ from, to: from + cerca.length, deleted: cerca, inserted: con }],
    },
  });
  expect(result).toEqual({ kind: "accepted" });
}

/// Aspetta che le promesse in coda girino.
const giro = () => new Promise<void>((resolve) => queueMicrotask(resolve)).then(() => vi.waitFor(() => {}));

async function apri(host: FakeHost, text = SVG): Promise<SessioneMotore> {
  const doc = await documento(text);
  const opened = await apriSessione(host.module.api, DOC, text, doc, { vault: "/vault" });
  expect(opened.kind).toBe("sessione");
  return opened as SessioneMotore;
}

const syncs = (host: FakeHost): DrawingSync[] => host.atGate("drawingSync").map((call) => call.args[1] as DrawingSync);
const gesti = (host: FakeHost): DrawingGesture[] => host.atGate("drawingGesture").map((call) => call.args[1] as DrawingGesture);

describe("apriSessione", () => {
  it("senza il motore (`unserved`) dà il motore spento e non si registra", async () => {
    const host = createFakeHost();
    const doc = await documento(SVG);
    const opened = await apriSessione(host.module.api, DOC, SVG, doc);
    expect(opened).toEqual({ kind: "assente", perche: "spento" } satisfies MotoreAssente);
    expect(host.atGate("openDrawing")).toHaveLength(1);
    modifica('width="10"', 'width="20"');
    await giro();
    expect(host.atGate("drawingSync")).toHaveLength(0);
  });

  it("un errore all'apertura dà il motore in errore", async () => {
    const host = createFakeHost({ drawing: {} });
    host.fault("openDrawing", "il motore è caduto");
    const doc = await documento(SVG);
    expect(await apriSessione(host.module.api, DOC, SVG, doc)).toEqual({ kind: "assente", perche: "errore" });
  });

  it("apre con il vault in coda e tiene ciò che il motore ha detto", async () => {
    const drawing: DrawingFake = {
      open: () => ({
        instance: "d-7",
        revision: "0",
        mapped: 3,
        unmapped: 1,
        losses: [{ element: "g-1", kind: "unmapped", detail: "filter" }],
      }),
    };
    const host = createFakeHost({ drawing });
    const session = await apri(host);
    expect(host.atGate("openDrawing")[0]!.args).toEqual([DOC, SVG, "/vault"]);
    expect(session.instance).toBe("d-7");
    expect([session.mapped, session.unmapped, session.losses]).toEqual([3, 1, [{ element: "g-1", kind: "unmapped", detail: "filter" }]]);
    expect(session.revision()).toBe("0");
    expect(session.stato()).toBe("aperta");
  });

  it("un testo CRLF arriva alla copia LF, e le differenze dopo ci si applicano", async () => {
    const host = createFakeHost({ drawing: {} });
    const crlf = SVG.replace(/\n/g, "\r\n");
    const session = await apri(host, crlf);
    expect(host.drawingCopy(session.instance)!.text).toBe(SVG);
    modifica('height="10"', 'height="30"');
    await vi.waitFor(() => expect(host.drawingCopy(session.instance)!.revision).toBe("1"));
    expect(syncs(host)[0]!.change.kind).toBe("edits");
    expect(host.drawingCopy(session.instance)!.text).toBe(SVG.replace('height="10"', 'height="30"'));
  });

  it("se il documento cambia mentre il motore apre, la copia riceve il testo intero", async () => {
    const host = createFakeHost({ drawing: {} });
    const doc = await documento(SVG);
    const release = host.throttle("openDrawing");
    const pending = apriSessione(host.module.api, DOC, SVG, doc);
    modifica('width="10"', 'width="40"');
    release();
    const session = (await pending) as SessioneMotore;
    await vi.waitFor(() => expect(syncs(host)).toHaveLength(1));
    expect(syncs(host)[0]).toEqual({ revision: "1", change: { kind: "text", value: { text: SVG.replace('width="10"', 'width="40"') } } });
    await vi.waitFor(() => expect(host.drawingCopy(session.instance)!.text).toBe(doc.text()));
  });
});

describe("la copia segue la sessione", () => {
  it("ogni modifica arriva come `edits` con le revisioni 1, 2, 3", async () => {
    const host = createFakeHost({ drawing: {} });
    const session = await apri(host);
    modifica('width="10"', 'width="11"');
    modifica('height="10"', 'height="12"');
    modifica('id="r-1"', 'id="r-2"');
    await vi.waitFor(() => expect(syncs(host)).toHaveLength(3));
    expect(syncs(host).map((sync) => sync.revision)).toEqual(["1", "2", "3"]);
    expect(syncs(host).map((sync) => sync.change.kind)).toEqual(["edits", "edits", "edits"]);
    expect(syncs(host)[0]!.change).toEqual({
      kind: "edits",
      value: {
        edits: [{ from: SVG.indexOf('width="10"'), to: SVG.indexOf('width="10"') + 10, deleted: 'width="10"', inserted: 'width="11"' }],
        length_before: SVG.length,
        length_after: SVG.length,
      },
    });
    await vi.waitFor(() => expect(session.revision()).toBe("3"));
    expect(host.drawingCopy(session.instance)!.text).toBe(sessions!.get(DOC)!.text());
    expect(host.atGate("drawingSync").every((call) => call.args[2] === "/vault")).toBe(true);
  });

  it("due sync di fila mentre il primo è in volo partono uno alla volta, nell'ordine", async () => {
    const host = createFakeHost({ drawing: {} });
    const session = await apri(host);
    const release = host.throttle("drawingSync");
    modifica('width="10"', 'width="11"');
    modifica('width="11"', 'width="12"');
    await giro();
    // Il secondo aspetta che il primo abbia risposto.
    expect(syncs(host)).toHaveLength(1);
    release();
    await vi.waitFor(() => expect(syncs(host)).toHaveLength(2));
    expect(syncs(host).map((sync) => sync.revision)).toEqual(["1", "2"]);
    await vi.waitFor(() => expect(host.drawingCopy(session.instance)!.text).toBe(SVG.replace('width="10"', 'width="12"')));
  });

  it("una sostituzione del testo intero arriva come `text`, ridotto a LF", async () => {
    const host = createFakeHost({ drawing: {} });
    const session = await apri(host);
    const nuovo = SVG.replace("10", "99").replace(/\n/g, "\r\n");
    sessions!.restore(DOC, nuovo, { kind: "descends_from", value: "rev-1" });
    await vi.waitFor(() => expect(syncs(host)).toHaveLength(1));
    expect(syncs(host)[0]).toEqual({ revision: "1", change: { kind: "text", value: { text: nuovo.replace(/\r\n/g, "\n") } } });
    void session;
  });

  it("un gesto parte dopo i sync chiesti prima e porta la loro revisione", async () => {
    const host = createFakeHost({ drawing: { gesto: (gesture) => esito(gesture.revision) } });
    const session = await apri(host);
    modifica('width="10"', 'width="11"');
    modifica('width="11"', 'width="12"');
    const outcome = await session.gesto(GESTO);
    expect(outcome).toEqual(esito("2"));
    expect(host.calls.filter((call) => call.gate.startsWith("drawing")).map((call) => call.gate))
      .toEqual(["drawingSync", "drawingSync", "drawingGesture"]);
    expect(gesti(host)[0]).toEqual({ ...GESTO, revision: "2" });
  });
});

describe("`stale`", () => {
  it("porta al testo intero e a un solo nuovo tentativo", async () => {
    let volte = 0;
    const host = createFakeHost({ drawing: { gesto: (gesture) => esito(gesture.revision, volte++ === 0 ? "stale" : null) } });
    const session = await apri(host);
    modifica('width="10"', 'width="11"');
    const outcome = await session.gesto(GESTO);
    expect(outcome).toEqual(esito("2"));
    expect(gesti(host).map((gesture) => gesture.revision)).toEqual(["1", "2"]);
    expect(syncs(host)[1]).toEqual({ revision: "2", change: { kind: "text", value: { text: SVG.replace('width="10"', 'width="11"') } } });
  });

  it("due volte di fila: si arrende, e `refused` resta", async () => {
    const host = createFakeHost({ drawing: { gesto: (gesture) => esito(gesture.revision, "stale") } });
    const session = await apri(host);
    const outcome = await session.gesto(GESTO);
    expect((outcome as DrawingOutcome).refused).toBe("stale");
    expect(gesti(host)).toHaveLength(2);
    expect(syncs(host)).toEqual([{ revision: "1", change: { kind: "text", value: { text: SVG } } }]);
    expect(session.stato()).toBe("aperta");
  });

  it("vale anche per un comando", async () => {
    let volte = 0;
    const host = createFakeHost({ drawing: { comando: (request) => esito(request.revision, volte++ === 0 ? "stale" : null) } });
    const session = await apri(host);
    const outcome = await session.comando({ id: "disegno.spessore", selection: ["r-1"], value: 3 });
    expect(outcome).toEqual(esito("1"));
    expect(host.atGate("drawingCommand")).toHaveLength(2);
  });
});

describe("un livello che nel file non ha un id", () => {
  const LIVELLI = doc('<g fub:layer="Sotto"><rect x="0" y="0" width="5" height="5" fill="#000000"/></g><g fub:layer="Sopra"></g>');
  const X = "l7k7k7k7k";
  const CON_ID = LIVELLI.replace('<g fub:layer="Sotto"', `<g id="${X}" fub:layer="Sotto"`);
  const vita = openLifetime();
  afterAll(() => vita.close());

  /// Un id provvisorio per «Sotto», come lo dà l'editor.
  function provvisorio(): string {
    const ctx = { engine: SceneEngine.open(LIVELLI), life: vita, newIds: () => ({ next: () => X }) } as unknown as EditorContext;
    return idProvvisorio(ctx, { id: null, path: [0], name: "Sotto", locked: false, hidden: false, matrix: [1, 0, 0, 1, 0, 0] });
  }
  const testi = (host: FakeHost) => syncs(host).map(({ change }) => (change.kind === "text" ? change.value.text : "edits"));

  it("la copia riceve l'id prima del gesto, una volta, e il testo vero prima della richiesta che non lo porta", async () => {
    const host = createFakeHost({ drawing: { gesto: (gesture) => esito(gesture.revision), comando: (request) => esito(request.revision) } });
    const sessione = await apri(host, LIVELLI);
    const layer = provvisorio();
    await sessione.gesto({ ...GESTO, layer, phase: "preview" });
    await sessione.gesto({ ...GESTO, layer });
    expect(testi(host)).toEqual([CON_ID]);
    expect(gesti(host).map((uno) => uno.layer)).toEqual([X, X]);
    expect(gesti(host).every((uno) => uno.revision === syncs(host)[0]!.revision)).toBe(true);
    // Lo stato di uno strumento non legge il disegno: la copia resta com'è.
    await sessione.comando({ id: DRAWING_COMMAND_FAMILY_PREPARE, selection: [], value: { famiglia: "nucleo" }, preview: false });
    expect(testi(host)).toEqual([CON_ID]);
    await sessione.comando({ id: "disegno.object.group", selection: [], value: {}, preview: false });
    expect(testi(host)).toEqual([CON_ID, LIVELLI]);
    await sessione.comando({ id: "disegno.symbol.place", selection: [], value: { name: "Uno", layer }, preview: false });
    expect(testi(host)).toEqual([CON_ID, LIVELLI, CON_ID]);
    expect(sessions!.get(DOC)!.text()).toBe(LIVELLI);
  });

  it("un cambio del documento arriva intero a una copia con l'id, e il gesto dopo riparte da lì", async () => {
    const host = createFakeHost({ drawing: { gesto: (gesture) => esito(gesture.revision) } });
    const sessione = await apri(host, LIVELLI);
    const layer = provvisorio();
    await sessione.gesto({ ...GESTO, layer });
    modifica('width="5"', 'width="9"');
    await sessione.gesto({ ...GESTO, layer });
    const largo = (testo: string): string => testo.replace('width="5"', 'width="9"');
    expect(testi(host)).toEqual([CON_ID, largo(LIVELLI), largo(CON_ID)]);
    modifica('width="9"', 'width="7"');
    await sessione.gesto(GESTO);
    modifica('width="7"', 'width="6"');
    await sessione.gesto(GESTO);
    expect(testi(host).slice(3)).toEqual([LIVELLI.replace('width="5"', 'width="7"'), "edits"]);
  });

  it("uno `stale` rimanda la copia con l'id", async () => {
    let volte = 0;
    const host = createFakeHost({ drawing: { gesto: (gesture) => esito(gesture.revision, volte++ === 0 ? "stale" : null) } });
    const sessione = await apri(host, LIVELLI);
    expect(((await sessione.gesto({ ...GESTO, layer: provvisorio() })) as DrawingOutcome).refused).toBeNull();
    expect(testi(host)).toEqual([CON_ID, CON_ID]);
  });

  it("un livello che non c'è più si dice, e al motore non arriva niente", async () => {
    const host = createFakeHost({ drawing: { gesto: (gesture) => esito(gesture.revision) } });
    const sessione = await apri(host, LIVELLI);
    const layer = provvisorio();
    modifica('<g fub:layer="Sotto"><rect x="0" y="0" width="5" height="5" fill="#000000"/></g>', "");
    const risposta = (await sessione.gesto({ ...GESTO, layer })) as ArgomentiRifiutati;
    expect(risposta.kind).toBe("argomenti");
    expect(risposta.message).toContain("«Sotto»");
    expect(gesti(host)).toEqual([]);
    expect(sessione.stato()).toBe("aperta");
  });

  it("un livello che intanto ha preso un id va al motore con quello", async () => {
    const host = createFakeHost({ drawing: { gesto: (gesture) => esito(gesture.revision) } });
    const sessione = await apri(host, LIVELLI);
    const layer = provvisorio();
    modifica('<g fub:layer="Sotto"', '<g id="l9z9z9z9z" fub:layer="Sotto"');
    await sessione.gesto({ ...GESTO, layer });
    expect(gesti(host).map((uno) => uno.layer)).toEqual(["l9z9z9z9z"]);
    expect(testi(host)).toEqual(["edits"]);
  });
});

describe("un trascinamento non si interrompe (`trattieni`)", () => {
  const PREVIEW: GestoMotore = { ...GESTO, phase: "preview" };
  const ordine = (host: FakeHost) =>
    host.calls.filter((call) => call.gate === "drawingGesture" || call.gate === "drawingCommand").map((call) => call.gate);

  it("un comando chiesto a metà gesto parte dopo il `commit`, non fra la pressione e il resto", async () => {
    const host = createFakeHost({ drawing: { gesto: (gesture) => esito(gesture.revision), comando: (request) => esito(request.revision) } });
    const session = await apri(host);
    const lascia = session.trattieni();
    const pressione = session.gesto(PREVIEW);
    // La guida dei colori che legge il colore attivo mentre la scelta cambia.
    const lettura = session.comando({ id: "disegno.paint.proxies", selection: [], value: {} });
    await pressione;
    const trascina = session.gesto(PREVIEW);
    const rilascio = session.gesto(GESTO);
    await Promise.all([trascina, rilascio]);
    expect(ordine(host)).toEqual(["drawingGesture", "drawingGesture", "drawingGesture"]);
    lascia();
    expect(await lettura).toEqual(esito("0"));
    expect(ordine(host)).toEqual(["drawingGesture", "drawingGesture", "drawingGesture", "drawingCommand"]);
  });

  it("la preparazione di una famiglia non aspetta: il gesto può aspettare lei", async () => {
    const host = createFakeHost({ drawing: { comando: (request) => esito(request.revision) } });
    const session = await apri(host);
    session.trattieni();
    const prepara = session.comando({ id: DRAWING_COMMAND_FAMILY_PREPARE, selection: [], value: { famiglia: "testo" } });
    expect(await prepara).toEqual(esito("0"));
  });

  it("due trattenute: i comandi partono quando le lascia tutte, e lasciare due volte non conta", async () => {
    const host = createFakeHost({ drawing: { comando: (request) => esito(request.revision) } });
    const session = await apri(host);
    const prima = session.trattieni();
    const seconda = session.trattieni();
    const comando = session.comando({ id: "disegno.spessore", selection: ["r-1"], value: 3 });
    prima();
    prima();
    await Promise.resolve();
    expect(host.atGate("drawingCommand")).toHaveLength(0);
    seconda();
    await comando;
    expect(host.atGate("drawingCommand")).toHaveLength(1);
  });

  it("un trascinamento che non finisce mai lascia partire i comandi dopo il tetto", async () => {
    vi.useFakeTimers();
    const host = createFakeHost({ drawing: { comando: (request) => esito(request.revision) } });
    const session = await apri(host);
    session.trattieni();
    const comando = session.comando({ id: "disegno.spessore", selection: ["r-1"], value: 3 });
    await vi.advanceTimersByTimeAsync(TRATTIENI_AL_PIU_MS - 1);
    expect(host.atGate("drawingCommand")).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(await comando).toEqual(esito("0"));
  });

  it("chiusa a metà trascinamento: il comando in attesa non parte", async () => {
    const host = createFakeHost({ drawing: { comando: (request) => esito(request.revision) } });
    const session = await apri(host);
    session.trattieni();
    const comando = session.comando({ id: "disegno.spessore", selection: ["r-1"], value: 3 });
    await session.chiudi();
    expect(await comando).toBeNull();
    expect(host.atGate("drawingCommand")).toHaveLength(0);
  });

  it("il motore si guasta a metà trascinamento: il comando in attesa risponde subito, non dopo il tetto", async () => {
    vi.useFakeTimers();
    const host = createFakeHost({
      drawing: {
        gesto: () => {
          throw new Error("rotto");
        },
        comando: (request) => esito(request.revision),
      },
    });
    const session = await apri(host);
    session.trattieni();
    let risposta: unknown = "in attesa";
    void session.comando({ id: "disegno.spessore", selection: ["r-1"], value: 3 }).then((esito) => {
      risposta = esito;
    });
    await session.gesto(PREVIEW);
    await vi.advanceTimersByTimeAsync(0);
    expect(risposta).toEqual({ kind: "assente", perche: "errore" });
    expect(host.atGate("drawingCommand")).toHaveLength(0);
    // Il tetto del trascinamento finisce con la sessione.
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("il testo che si scrive non si perde per una lettura (`lettura`)", () => {
  const ordine = (host: FakeHost) =>
    host.calls.filter((call) => call.gate === "drawingGesture" || call.gate === "drawingCommand").map((call) => call.gate);
  const aperto = (chiuso: (esito: unknown) => void) => ({ chiusura: () => ({ ...GESTO, events: [] }), chiuso });

  it("una lettura del pannello aspetta che il testo aperto finisca, poi parte", async () => {
    const host = createFakeHost({ drawing: { gesto: (gesture) => esito(gesture.revision), comando: (request) => esito(request.revision) } });
    const session = await apri(host);
    const lascia = session.tieniAperto(aperto(() => {}));
    // La sezione Trasforma che rilegge le preferenze dopo il clic del Testo.
    const lettura = session.comando({ id: "disegno.prefs.get", selection: [], value: {} }, { lettura: true });
    await giro();
    expect(ordine(host)).toEqual([]);
    // Chi scrive finisce (il testo si è chiuso da sé): la lettura parte, senza un commit in più.
    lascia();
    expect(await lettura).toEqual(esito("0"));
    expect(ordine(host)).toEqual(["drawingCommand"]);
  });

  it("un comando chiesto da una persona chiude il testo prima di partire, e libera la lettura in attesa", async () => {
    const host = createFakeHost({ drawing: { gesto: (gesture) => esito(gesture.revision), comando: (request) => esito(request.revision) } });
    const session = await apri(host);
    const chiuso = vi.fn();
    session.tieniAperto(aperto(chiuso));
    const lettura = session.comando({ id: "disegno.effect.list", selection: [], value: {} }, { lettura: true });
    const comando = session.comando({ id: "disegno.spessore", selection: ["r-1"], value: 3 });
    await Promise.all([lettura, comando]);
    expect(chiuso).toHaveBeenCalledTimes(1);
    expect(ordine(host)).toEqual(["drawingGesture", "drawingCommand", "drawingCommand"]);
  });

  it("chiusa col testo aperto: la lettura in attesa non parte", async () => {
    const host = createFakeHost({ drawing: { comando: (request) => esito(request.revision) } });
    const session = await apri(host);
    session.tieniAperto(aperto(() => {}));
    const lettura = session.comando({ id: "disegno.prefs.get", selection: [], value: {} }, { lettura: true });
    await session.chiudi();
    expect(await lettura).toBeNull();
    expect(host.atGate("drawingCommand")).toHaveLength(0);
  });
});

describe("la chiusura", () => {
  it("chiusa, la sessione non manda più niente", async () => {
    const host = createFakeHost({ drawing: { gesto: (gesture) => esito(gesture.revision) } });
    const session = await apri(host);
    await session.chiudi();
    expect(host.atGate("closeDrawing").map((call) => call.args)).toEqual([[session.instance, "/vault"]]);
    expect(host.drawingCopy(session.instance)).toBeUndefined();
    const before = host.calls.length;
    modifica('width="10"', 'width="11"');
    expect(await session.gesto(GESTO)).toBeNull();
    expect(await session.comandi([])).toBeNull();
    await session.chiudi();
    await giro();
    expect(host.calls.length).toBe(before);
    expect(session.stato()).toBe("chiusa");
  });

  it("chiusa mentre un gesto è in volo: l'esito si scarta e ciò che era in fila non parte", async () => {
    const host = createFakeHost({ drawing: { gesto: (gesture) => esito(gesture.revision) } });
    const session = await apri(host);
    const release = host.throttle("drawingGesture");
    const inVolo = session.gesto(GESTO);
    const inFila = session.gesto(GESTO);
    await giro();
    const chiusa = session.chiudi();
    release();
    expect(await inVolo).toBeNull();
    expect(await inFila).toBeNull();
    await chiusa;
    expect(gesti(host)).toHaveLength(1);
    expect(host.atGate("closeDrawing")).toHaveLength(1);
  });

  it("la chiusura della `DocumentSession` chiude anche la sessione del motore", async () => {
    const host = createFakeHost({ drawing: {} });
    const session = await apri(host);
    sessions!.close(DOC);
    await vi.waitFor(() => expect(host.atGate("closeDrawing")).toHaveLength(1));
    expect(session.stato()).toBe("chiusa");
  });
});

describe("il motore che non risponde", () => {
  it("dopo 10 s la richiesta dà il motore in errore, la fila riparte e l'istanza si chiude", async () => {
    vi.useFakeTimers();
    const host = createFakeHost({ drawing: { gesto: (gesture) => esito(gesture.revision) } });
    const session = await apri(host);
    host.throttle("drawingGesture");
    const avvisi: MotoreAssente[] = [];
    session.quandoAssente((assente) => avvisi.push(assente));
    const inVolo = session.gesto(GESTO);
    const dopo = session.gesto(GESTO);
    await vi.advanceTimersByTimeAsync(TEMPO_LIMITE_MS - 1);
    expect(avvisi).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(await inVolo).toEqual({ kind: "assente", perche: "errore" });
    expect(await dopo).toEqual({ kind: "assente", perche: "errore" });
    expect(avvisi).toEqual([{ kind: "assente", perche: "errore" }]);
    expect(session.stato()).toEqual({ kind: "assente", perche: "errore" });
    await vi.waitFor(() => expect(host.atGate("closeDrawing")).toHaveLength(1));
    // Fermata, non segue più il documento.
    modifica('width="10"', 'width="11"');
    await vi.advanceTimersByTimeAsync(0);
    expect(host.atGate("drawingSync")).toHaveLength(0);
    expect(gesti(host)).toHaveLength(1);
  });

  it("un'apertura che non risponde dà il motore in errore, e l'istanza arrivata tardi si chiude", async () => {
    vi.useFakeTimers();
    const host = createFakeHost({ drawing: {} });
    const doc = await documento(SVG);
    const release = host.throttle("openDrawing");
    const pending = apriSessione(host.module.api, DOC, SVG, doc);
    await vi.advanceTimersByTimeAsync(TEMPO_LIMITE_MS);
    expect(await pending).toEqual({ kind: "assente", perche: "errore" });
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(host.atGate("closeDrawing")).toHaveLength(1);
  });

  it("`internal` a un gesto dà il motore fermo («errore»), col perché a chi ascolta", async () => {
    const host = createFakeHost({ drawing: { gesto: (gesture) => esito(gesture.revision) } });
    const session = await apri(host);
    const avvisi: MotoreAssente[] = [];
    session.quandoAssente((assente) => avvisi.push(assente));
    host.fault("drawingGesture", { kind: "internal", message: "il motore si è fermato" });
    expect(await session.gesto(GESTO)).toEqual({ kind: "assente", perche: "errore" });
    expect(avvisi).toEqual([{ kind: "assente", perche: "errore" }]);
    expect(session.stato()).toEqual({ kind: "assente", perche: "errore" });
  });

  it("un errore di un sync ferma la sessione", async () => {
    const host = createFakeHost({ drawing: { gesto: (gesture) => esito(gesture.revision) } });
    const session = await apri(host);
    host.fault("drawingSync");
    modifica('width="10"', 'width="11"');
    await vi.waitFor(() => expect(session.stato()).toEqual({ kind: "assente", perche: "errore" }));
    expect(await session.gesto(GESTO)).toEqual({ kind: "assente", perche: "errore" });
    expect(gesti(host)).toHaveLength(0);
  });
});

describe("gli argomenti rifiutati (`bad_args`)", () => {
  const FRASE = "Scegli due o più campioni da unire.";
  const rifiuta = (request: { id: string; revision: string }): DrawingOutcome => {
    if (request.id === "disegno.swatch.merge") throw { kind: "bad_args", message: FRASE } satisfies PluginError;
    return esito(request.revision);
  };

  it("a un comando: la sessione resta aperta, nessuno sente un'assenza, la frase arriva a chi ha chiesto", async () => {
    const host = createFakeHost({ drawing: { comando: rifiuta } });
    const session = await apri(host);
    const avvisi: MotoreAssente[] = [];
    session.quandoAssente((assente) => avvisi.push(assente));
    const risposta = await session.comando({ id: "disegno.swatch.merge", selection: [], value: { names: ["Blu"] } });
    expect(risposta).toEqual({ kind: "argomenti", message: FRASE } satisfies ArgomentiRifiutati);
    expect(session.stato()).toBe("aperta");
    expect(avvisi).toEqual([]);
    expect(host.atGate("closeDrawing")).toHaveLength(0);
    expect(host.drawingCopy(session.instance)).toBeDefined();
  });

  it("dopo il rifiuto la fila va avanti: il comando valido, il gesto e il sync partono", async () => {
    const host = createFakeHost({ drawing: { comando: rifiuta, gesto: (gesture) => esito(gesture.revision) } });
    const session = await apri(host);
    // In fila insieme: il rifiuto non blocca chi viene dopo.
    const sbagliato = session.comando({ id: "disegno.swatch.merge", selection: [], value: { names: ["Blu"] } });
    const valido = session.comando({ id: "disegno.spessore", selection: ["r-1"], value: 3 });
    expect(await sbagliato).toEqual({ kind: "argomenti", message: FRASE });
    expect(await valido).toEqual(esito("0"));
    modifica('width="10"', 'width="12"');
    expect(await session.gesto(GESTO)).toEqual(esito("1"));
    expect(host.drawingCopy(session.instance)!.revision).toBe("1");
    expect(session.stato()).toBe("aperta");
  });

  it("a un gesto: stessa cosa, e il gesto dopo va", async () => {
    let volte = 0;
    const host = createFakeHost({
      drawing: {
        gesto: (gesture) => {
          if (volte++ === 0) throw { kind: "bad_args", message: "Un clic vuole un punto." } satisfies PluginError;
          return esito(gesture.revision);
        },
      },
    });
    const session = await apri(host);
    const avvisi: MotoreAssente[] = [];
    session.quandoAssente((assente) => avvisi.push(assente));
    expect(await session.gesto(GESTO)).toEqual({ kind: "argomenti", message: "Un clic vuole un punto." });
    expect(session.stato()).toBe("aperta");
    expect(avvisi).toEqual([]);
    expect(await session.gesto(GESTO)).toEqual(esito("0"));
  });

  it("dopo uno `stale`: la riprova che rifiuta gli argomenti dà la frase, senza fermare la sessione", async () => {
    let volte = 0;
    const host = createFakeHost({
      drawing: {
        comando: (request) => {
          if (volte++ === 0) return esito(request.revision, "stale");
          throw { kind: "bad_args", message: FRASE } satisfies PluginError;
        },
      },
    });
    const session = await apri(host);
    expect(await session.comando({ id: "disegno.swatch.merge", selection: [], value: {} })).toEqual({ kind: "argomenti", message: FRASE });
    expect(syncs(host)).toHaveLength(1);
    expect(session.stato()).toBe("aperta");
  });

  it("un `bad_args` a un sync resta un guasto: la copia non è più certa", async () => {
    const host = createFakeHost({ drawing: { gesto: (gesture) => esito(gesture.revision) } });
    const session = await apri(host);
    host.fault("drawingSync", { kind: "bad_args", message: "edits fuori dal testo" });
    modifica('width="10"', 'width="11"');
    await vi.waitFor(() => expect(session.stato()).toEqual({ kind: "assente", perche: "errore" }));
  });

  it("`permission_denied` a un comando resta un guasto", async () => {
    const host = createFakeHost({ drawing: { comando: rifiuta } });
    const session = await apri(host);
    host.fault("drawingCommand", { kind: "permission_denied", message: "vault diverso" });
    expect(await session.comando({ id: "disegno.spessore", selection: [], value: 1 })).toEqual({ kind: "assente", perche: "errore" });
    expect(session.stato()).toEqual({ kind: "assente", perche: "errore" });
  });

  it("il rifiuto che arriva dopo la chiusura si scarta", async () => {
    const host = createFakeHost({ drawing: { comando: rifiuta } });
    const session = await apri(host);
    const release = host.throttle("drawingCommand");
    const inVolo = session.comando({ id: "disegno.swatch.merge", selection: [], value: { names: ["Blu"] } });
    await giro();
    const chiusa = session.chiudi();
    release();
    expect(await inVolo).toBeNull();
    await chiusa;
    expect(session.stato()).toBe("chiusa");
  });
});

describe("il motore spento a metà sessione", () => {
  it("`unserved` a un gesto dà «spento», e il perché arriva a chi ascolta", async () => {
    let spento = false;
    const host = createFakeHost({ drawing: { gesto: (gesture) => esito(gesture.revision), spento: () => spento } });
    const session = await apri(host);
    const avvisi: MotoreAssente[] = [];
    const chiuse: string[] = [];
    session.quandoAssente((assente) => avvisi.push(assente));
    session.quandoChiusa(() => chiuse.push("chiusa"));
    expect(await session.gesto(GESTO)).toEqual(esito("0"));
    spento = true;
    expect(await session.gesto(GESTO)).toEqual({ kind: "assente", perche: "spento" } satisfies MotoreAssente);
    expect(avvisi).toEqual([{ kind: "assente", perche: "spento" }]);
    expect(session.stato()).toEqual({ kind: "assente", perche: "spento" });
    // Fermata, non è chiusa da chi l'ha aperta: chi aspetta la chiusura non
    // sente niente, e le richieste dopo dicono «spento» senza partire.
    expect(chiuse).toEqual([]);
    const prima = host.atGate("drawingGesture").length;
    expect(await session.comando({ id: "disegno.spessore", selection: [], value: 1 })).toEqual({ kind: "assente", perche: "spento" });
    expect(host.atGate("drawingGesture").length + host.atGate("drawingCommand").length).toBe(prima);
  });

  it("anche a un sync o a un comando", async () => {
    let spento = false;
    const host = createFakeHost({ drawing: { comando: (request) => esito(request.revision), spento: () => spento } });
    const viaSync = await apri(host);
    spento = true;
    modifica('width="10"', 'width="11"');
    await vi.waitFor(() => expect(viaSync.stato()).toEqual({ kind: "assente", perche: "spento" }));

    spento = false;
    const doc = sessions!.get(DOC)!;
    const viaComando = (await apriSessione(host.module.api, DOC, doc.text(), doc)) as SessioneMotore;
    expect(viaComando.kind).toBe("sessione");
    spento = true;
    expect(await viaComando.comando({ id: "disegno.spessore", selection: [], value: 1 })).toEqual({ kind: "assente", perche: "spento" });
  });

  it("`not_found` (un'istanza che l'host non conosce più) resta un errore", async () => {
    const host = createFakeHost({ drawing: { gesto: (gesture) => esito(gesture.revision) } });
    const session = await apri(host);
    host.fault("drawingGesture", { kind: "not_found", message: "istanza sconosciuta" });
    expect(await session.gesto(GESTO)).toEqual({ kind: "assente", perche: "errore" });
  });
});

describe("`quandoChiusa`", () => {
  it("avvisa una volta quando la sessione si chiude, da `chiudi()` o dalla `DocumentSession`", async () => {
    const host = createFakeHost({ drawing: {} });
    const prima = await apri(host);
    const chiuse: string[] = [];
    prima.quandoChiusa(() => chiuse.push("prima"));
    const smetti = prima.quandoChiusa(() => chiuse.push("tolto"));
    smetti();
    await prima.chiudi();
    await prima.chiudi();
    expect(chiuse).toEqual(["prima"]);
    // Su una sessione già chiusa non si ascolta niente.
    prima.quandoChiusa(() => chiuse.push("tardi"));

    const doc = sessions!.get(DOC)!;
    const seconda = (await apriSessione(host.module.api, DOC, doc.text(), doc)) as SessioneMotore;
    seconda.quandoChiusa(() => chiuse.push("seconda"));
    sessions!.close(DOC);
    expect(chiuse).toEqual(["prima", "seconda"]);
    await vi.waitFor(() => expect(host.atGate("closeDrawing")).toHaveLength(2));
  });

  it("un'apertura che arriva quando la `DocumentSession` è già finita si chiude subito", async () => {
    const host = createFakeHost({ drawing: {} });
    const doc = await documento(SVG);
    const release = host.throttle("openDrawing");
    const pending = apriSessione(host.module.api, DOC, SVG, doc);
    sessions!.close(DOC);
    release();
    const session = (await pending) as SessioneMotore;
    expect(session.stato()).toBe("chiusa");
    await vi.waitFor(() => expect(host.atGate("closeDrawing")).toHaveLength(1));
    expect(host.drawingCopy(session.instance)).toBeUndefined();
  });
});
