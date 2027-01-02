// @vitest-environment happy-dom
//
// Il livello corrente senza id e il motore del disegno, che i livelli li conosce
// per id: senza, disegnerebbe nel più alto. Il disegno va nel livello scelto, al
// primo gesto e in un passo solo, che Annulla toglie fino all'ultimo byte.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DrawingOutcome, DrawingRefusal } from "../../../host/contract";
import { createFakeHost, type DrawingFakeCopy, type FakeHost } from "../../../host/fake";
import { DocumentSessionCollection } from "../../../state/document-session";
import { fakeApi } from "../../../state/document-session-test-support";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";
import { eseguiVoce, type DipendenzeComando } from "../completo/esegui";
import type { VoceIndice } from "../completo/indice";
import { SceneEngine } from "../scene/engine";
import { doc } from "../scene/test-support";
import { createDrawEditor, type DrawEditor } from "../tools/editor";
import { comandoDiFub } from "../tools/editor/chrome/status";
import type { EditorContext } from "../tools/editor/context";
import type { Feature } from "../tools/registry";
import { toScreen } from "../view";
import { motoreDa, type MotoreAperto } from "./gesti";
import { METTONO_NEL_LIVELLO } from "./livello-gesto";
import { apriSessione } from "./sessione";

const preso = vi.hoisted(() => ({ ctx: null as unknown }));
vi.mock("../tools/editor/operations", async (real) => {
  const vero = await real<typeof import("../tools/editor/operations")>();
  return { ...vero, installOperations: (ctx: EditorContext) => {
    vero.installOperations(ctx);
    preso.ctx = ctx;
  } };
});

vi.mock("../../../host/query", async (real) => ({
  ...(await real<typeof import("../../../host/query")>()),
  settings: () => Promise.resolve([]),
}));
const finto = vi.hoisted(() => ({ completo: false, tasti: null as unknown }));
vi.mock("../../../state/components", async (real) => ({
  ...(await real<typeof import("../../../state/components")>()),
  components: () => ({ on: (id: string) => finto.completo && id === "fub.disegno-completo" }),
  onComponents: () => () => undefined,
}));
/// Il Completo finto tiene ciò che l'editor gli dà: il livello corrente, il
/// passo e la regola di Fub, con cui i test mandano un comando vero.
vi.mock("../completo", async () => {
  const { creaSezioni } = await import("../completo/sezioni");
  return { apri: (_base: unknown, opzioni: { tasti: unknown }) => {
    finto.tasti = opzioni.tasti;
    return {
      sezioni: creaSezioni(), spazio: () => undefined, colonna: () => [], strumentoMotore: () => null,
      ascoltaColonna: () => () => undefined, conMotore: () => true, gemello: () => null, cassetto: () => undefined,
      preparaStrumento: () => Promise.resolve(true), fila: () => null, clicStrumento: () => undefined,
      gestoFinito: () => undefined, copiaDelContagocce: () => Promise.resolve(null),
    };
  } };
});

const DOC = "disegni/prova.svg";
const DUE = doc(
  `<title>Prova</title><g fub:layer="Sotto"><rect x="0" y="0" width="5" height="5" fill="#000000"/></g>` +
    `<g fub:layer="Sopra"><rect id="oa1a1a1a1" x="20" y="0" width="5" height="5" fill="#e69f00"/></g>`,
);

let host: HTMLElement;
let owner: Lifetime;
let sessions: DocumentSessionCollection;
let motore: MotoreAperto;
let fake: FakeHost;
/// I livelli dei gesti arrivati al motore.
let gesti: (string | null)[];
/// Come si chiama nella copia del motore il livello di ogni gesto o comando.
let visti: (string | null)[];
/// Il rifiuto del motore finto al rilascio, e ciò che succede prima che risponda.
let rifiuto: DrawingRefusal | null;
let prima: (() => void) | null;
let fatti: number;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame"] });
  host = document.createElement("div");
  document.body.append(host);
  owner = openLifetime();
  gesti = [];
  visti = [];
  rifiuto = null;
  prima = null;
  fatti = 0;
  finto.completo = false;
  finto.tasti = null;
});

afterEach(async () => {
  owner.close();
  host.remove();
  for (const aperto of document.querySelectorAll(".context-menu")) aperto.remove();
  await motore.chiudi();
  sessions.closeAll();
  vi.useRealTimers();
});

async function settle(rounds = 8): Promise<void> {
  for (let i = 0; i < rounds; i++) await vi.advanceTimersByTimeAsync(16);
}

/// Il motore finto al rilascio: come il ponte, mette l'oggetto nel livello
/// `layer` se la sua copia lo conosce, se no altrove.
function disegna(revision: string, layer: string | null, copia: DrawingFakeCopy): DrawingOutcome {
  const vuoto = { revision, preview: null, ops: null, selection: [], losses: [], refused: null, frame: null, reading: null };
  const trovato = layer === null ? null : new RegExp(`<g id="${layer}"[^>]* fub:layer="([^"]*)"`).exec(copia.text);
  visti.push(trovato?.[1] ?? null);
  prima?.();
  prima = null;
  if (rifiuto !== null) return { ...vuoto, refused: rifiuto };
  const id = `ob1b1b1b${++fatti}`;
  const ops = [{ op: "add", parent: trovato === null ? "#root" : layer, pos: { last: true }, elem: { tag: "rect", attrs: { id, x: "1", y: "2", width: "3", height: "4", fill: "#000000" } } }];
  return { ...vuoto, ops: JSON.stringify(ops), selection: [id] };
}

async function apri(testo = DUE): Promise<DrawEditor> {
  fake = createFakeHost({ drawing: {
    comando: (request, copia) => (METTONO_NEL_LIVELLO.has(request.id) || request.id === "path.blob"
      ? disegna("rev-1", ((request.value as { layer?: string }).layer) ?? null, copia)
      : { revision: "rev-1", preview: null, ops: null, selection: [], losses: [], refused: null, frame: null, reading: { stato: "pronta" } }),
    gesto: (gesture, copia) => {
      if (gesture.tool !== "select") gesti.push(gesture.layer);
      // La penna tiene il tracciato aperto fra un clic e l'altro.
      if (typeof gesture.tool === "object" && gesture.tool.engine.id === "pen") {
        const chiude = gesture.events.some((uno) => uno.kind === "up") === false && gesture.phase === "commit";
        const esito = chiude ? disegna(gesture.revision, gesture.layer, copia) : { revision: gesture.revision, preview: null, ops: null, selection: [], losses: [], refused: null, frame: null, reading: null };
        return { ...esito, state: { busy: !chiude, transforming: false, wants_text: false, composing: false, cursor: "crosshair", options: null } };
      }
      if (gesture.tool !== "select" && gesture.phase === "commit") return disegna(gesture.revision, gesture.layer, copia);
      return { revision: gesture.revision, preview: null, ops: null, selection: [], losses: [], refused: null, frame: null, reading: null };
    },
  } });
  const api = fakeApi();
  api.readDocument = async () => ({ text: testo, revision: "rev-1", format_id: "svg", source_kind: "text", text_kind: "source" });
  sessions = new DocumentSessionCollection(api, () => "/vault");
  await sessions.read(DOC);
  const session = sessions.get(DOC)!;
  motore = motoreDa(() => apriSessione(fake.module.api, DOC, testo, session, { vault: "/vault" }));
  await settle(2);
  const editor = createDrawEditor(host, SceneEngine.open(testo), owner, {
    motore,
    workspace: "full",
    onChange: (change) => {
      sessions.acceptSurfaceChange(DOC, "editor", { text: change.text, operation: change.operation });
    },
  });
  await settle(2);
  return editor;
}

const scegli = (nome: string, quale = 0): void => {
  host.querySelector<HTMLButtonElement>(".draw-layer-button")!.click();
  [...document.querySelectorAll<HTMLButtonElement>(".context-menu button")].filter((voce) => voce.querySelector(".menu-label")?.textContent === nome)[quale]!.click();
};
const detto = (): string => (host.querySelector('.draw-editor > .sr-only[role="status"]')?.textContent ?? "").trim();
/// Quanti oggetti ha ogni livello, dal fondo.
const conto = (editor: DrawEditor): string[] =>
  [...editor.engine.text.matchAll(/fub:layer="([^"]*)"[^>]*>([^]*?)<\/g>/g)].map(([, nome, dentro]) => `${nome}${dentro!.match(/<rect/g)?.length ?? 0}`);
const ids = (testo: string): string[] => [...testo.matchAll(/<g id="([^"]+)"/g)].map(([, id]) => id!);

async function trascina(editor: DrawEditor, aspetta = true): Promise<void> {
  const surface = host.querySelector<HTMLElement>(".draw-surface")!;
  const box = surface.getBoundingClientRect();
  for (const [kind, x, y] of [["pointerdown", 40, 40], ["pointermove", 60, 60], ["pointerup", 60, 60]] as const) {
    const [sx, sy] = toScreen(editor.stage.camera, [x, y]);
    surface.dispatchEvent(new PointerEvent(kind, {
      bubbles: true, cancelable: true, composed: true, isPrimary: true, pointerId: 1, pointerType: "mouse",
      button: kind === "pointermove" ? -1 : 0, buttons: kind === "pointerup" ? 0 : 1, pressure: kind === "pointerup" ? 0 : 0.5,
      clientX: box.left + sx, clientY: box.top + sy,
    }));
    if (aspetta) await settle();
  }
}

/// Un altro riquadro scrive `testo`: lo ricevono il documento e l'editor.
function daFuori(editor: DrawEditor, testo: string): void {
  const before = sessions.get(DOC)!.text();
  sessions.acceptSurfaceChange(DOC, "altro", {
    text: testo,
    operation: { beforeLength: before.length, afterLength: testo.length, edits: [{ from: 0, to: before.length, deleted: before, inserted: testo }] },
  });
  editor.setEngine(SceneEngine.open(testo));
}

async function conStrumento(testo = DUE, nome = "Sotto", strumento = "pencil"): Promise<DrawEditor> {
  const editor = await apri(testo);
  scegli(nome);
  editor.setEngineTool(strumento);
  await settle();
  return editor;
}

describe("un livello senza id, che non è quello in cima", () => {
  it("una forma va lì, anche col motore acceso; poi il livello ha un id e il motore lo riceve", async () => {
    const editor = await apri();
    scegli("Sotto");
    editor.setTool("rect");
    await trascina(editor);
    expect(gesti).toEqual([]);
    expect(conto(editor)).toEqual(["Sotto2", "Sopra1"]);
    await trascina(editor);
    const id = /<g id="([^"]+)" fub:layer="Sotto"/.exec(editor.engine.text)![1]!;
    expect(new Set(gesti)).toEqual(new Set([id]));
  });

  it("uno strumento che c'è solo nel motore ci disegna al primo gesto, in un passo che si annulla al byte e si ripete", async () => {
    const editor = await conStrumento();
    await trascina(editor);
    expect(visti).toEqual(["Sotto"]);
    expect(conto(editor)).toEqual(["Sotto2", "Sopra1"]);
    const fatto = editor.engine.text;
    const [id] = ids(fatto);
    expect(fatto).toBe(DUE.replace('<g fub:layer="Sotto"', `<g id="${id}" fub:layer="Sotto"`).replace("</g>", '\n<rect id="ob1b1b1b1" x="1" y="2" width="3" height="4" fill="#000000"/></g>'));
    editor.undo();
    expect(editor.engine.text).toBe(DUE);
    editor.redo();
    expect(editor.engine.text).toBe(fatto);
    await trascina(editor);
    expect(new Set(gesti)).toEqual(new Set([id]));
    expect(conto(editor)).toEqual(["Sotto3", "Sopra1"]);
    expect(sessions.get(DOC)!.text()).toBe(editor.engine.text);
  });

  it("dopo Annulla si ridisegna lì, di nuovo in un passo", async () => {
    const editor = await conStrumento();
    await trascina(editor);
    editor.undo();
    await settle();
    await trascina(editor);
    expect(visti).toEqual(["Sotto", "Sotto"]);
    expect(conto(editor)).toEqual(["Sotto2", "Sopra1"]);
    editor.undo();
    expect(editor.engine.text).toBe(DUE);
  });

  it("anche uno strumento del Semplice che chiede il motore ci disegna", async () => {
    const editor = await apri();
    // Le parti scelte una per una possono avere la stella e i livelli insieme.
    const ctx = preso.ctx as EditorContext;
    ctx.offer(new Set([...ctx.features, "star"] as Feature[]));
    scegli("Sotto");
    editor.setTool("star");
    expect(editor.tool).toBe("star");
    await settle();
    await trascina(editor);
    expect(visti).toEqual(["Sotto"]);
    expect(conto(editor)).toEqual(["Sotto2", "Sopra1"]);
  });

  it("due gesti svelti, il secondo prima della risposta al primo, vanno tutti e due lì, in due passi", async () => {
    const editor = await conStrumento();
    await trascina(editor, false);
    await trascina(editor, false);
    await settle(20);
    expect(visti).toEqual(["Sotto", "Sotto"]);
    expect(conto(editor)).toEqual(["Sotto3", "Sopra1"]);
    expect(ids(editor.engine.text)).toHaveLength(1);
    editor.undo();
    editor.undo();
    expect(editor.engine.text).toBe(DUE);
  });

  it("un tracciato a più clic tiene il suo livello, senza una copia nuova che ne perda i punti", async () => {
    const editor = await conStrumento(DUE, "Sotto", "pen");
    await trascina(editor);
    const sync = fake.atGate("drawingSync").length;
    scegli("Sopra");
    await trascina(editor);
    expect(new Set(gesti).size).toBe(1);
    expect(fake.atGate("drawingSync")).toHaveLength(sync);
    expect(editor.engine.text).toBe(DUE);
    host.querySelector<HTMLElement>(".draw-surface")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await settle();
    expect(conto(editor)).toEqual(["Sotto2", "Sopra1"]);
    editor.undo();
    expect(editor.engine.text).toBe(DUE);
  });

  it("il motore che rifiuta lascia il file com'era, senza un id rimasto", async () => {
    const editor = await conStrumento();
    rifiuto = "no_memory";
    await trascina(editor);
    expect(visti).toEqual(["Sotto"]);
    expect(editor.engine.text).toBe(DUE);
    expect(sessions.get(DOC)!.text()).toBe(DUE);
    expect(editor.canUndo).toBe(false);
  });

  it("in cima, il motore disegna lì da sé: il gesto parte come sempre", async () => {
    const editor = await apri();
    editor.setTool("rect");
    await trascina(editor);
    expect(new Set(gesti)).toEqual(new Set([null]));
  });

  it("nascosto o bloccato, lo si dice e non si disegna", async () => {
    for (const [attributo, frase] of [['display="none"', "nascosto"], ['fub:locked="true"', "bloccato"]] as const) {
      const testo = DUE.replace('fub:layer="Sotto"', `fub:layer="Sotto" ${attributo}`);
      const editor = await conStrumento(testo);
      await trascina(editor);
      expect(gesti).toEqual([]);
      expect(editor.engine.text).toBe(testo);
      expect(detto()).toContain(frase);
      editor.dispose();
      host.replaceChildren();
    }
  });

  it("in sola lettura non parte niente", async () => {
    const editor = await conStrumento();
    editor.setReadOnly(true);
    await trascina(editor);
    expect(visti).toEqual([]);
    expect(editor.engine.text).toBe(DUE);
  });

  it("diventato di sola lettura mentre il motore rispondeva, il file resta com'era", async () => {
    const editor = await conStrumento();
    prima = () => editor.setReadOnly(true);
    await trascina(editor);
    expect(visti).toEqual(["Sotto"]);
    expect(editor.engine.text).toBe(DUE);
  });

  it("con livelli dallo stesso nome, tutti senza id, si disegna in quello scelto", async () => {
    const pari = doc(
      `<title>Prova</title>` +
        [1, 2, 3].map((n) => `<g fub:layer="Uguale"><rect x="${n}" y="0" width="5" height="5" fill="#000000"/></g>`).join(""),
    );
    const editor = await apri(pari);
    for (const quale of [1, 2]) {
      scegli("Uguale", quale);
      editor.setEngineTool("pencil");
      await settle();
      await trascina(editor);
      // Il menu li elenca dall'alto: il secondo è quello in mezzo, il terzo il fondo.
      expect(conto(editor)).toEqual(quale === 1 ? ["Uguale1", "Uguale2", "Uguale1"] : ["Uguale2", "Uguale1", "Uguale1"]);
      editor.undo();
      expect(editor.engine.text).toBe(pari);
      await settle();
    }
  });

  it("con dei sottolivelli si disegna nel livello in cima, sopra di loro", async () => {
    const annidati = doc(
      `<title>Prova</title><g fub:layer="Sotto"><rect x="0" y="0" width="5" height="5" fill="#000000"/></g>` +
        `<g fub:layer="Sopra"><rect x="20" y="0" width="5" height="5" fill="#e69f00"/><g fub:layer="Dentro"><rect x="9" y="0" width="5" height="5" fill="#000000"/></g></g>`,
    );
    const editor = await apri(annidati);
    editor.setEngineTool("pencil");
    await settle();
    await trascina(editor);
    expect(visti).toEqual(["Sopra"]);
    expect(editor.engine.text).toMatch(/<\/g>\n<rect id="ob1b1b1b1"[^>]*\/><\/g><\/svg>/);
    editor.undo();
    expect(editor.engine.text).toBe(annidati);
  });

  it("«Sposta sul livello corrente» lo fa Fub, che sa qual è; con un livello che il motore conosce va al motore", async () => {
    const editor = await apri();
    const ctx = preso.ctx as EditorContext;
    editor.select(["oa1a1a1a1"]);
    expect(comandoDiFub(ctx, "disegno.object.arrange.sendToCurrentLayer")).toBe(false);
    scegli("Sotto");
    expect(comandoDiFub(ctx, "disegno.object.arrange.sendToCurrentLayer")).toBe(true);
    expect(conto(editor)).toEqual(["Sotto2", "Sopra0"]);
  });

  it("il Pennello tondo ci disegna in un passo", async () => {
    const editor = await conStrumento(DUE, "Sotto", "blobBrush");
    await trascina(editor);
    await settle();
    expect(visti).toEqual(["Sotto"]);
    expect(conto(editor)).toEqual(["Sotto2", "Sopra1"]);
    editor.undo();
    expect(editor.engine.text).toBe(DUE);
  });
});

describe("un cambio da un altro riquadro mentre il motore risponde", () => {
  const ALTRO = '<g fub:layer="Altro"><rect x="50" y="0" width="5" height="5" fill="#0072b2"/></g>';

  it("il livello che si è spostato si ritrova, e l'oggetto va lì", async () => {
    const editor = await conStrumento();
    const spostato = DUE.replace('<g fub:layer="Sotto"', `${ALTRO}<g fub:layer="Sotto"`);
    prima = () => daFuori(editor, spostato);
    await trascina(editor);
    expect(conto(editor)).toEqual(["Altro1", "Sotto2", "Sopra1"]);
    editor.undo();
    expect(editor.engine.text).toBe(spostato);
  });

  it("il livello a cui un altro ha dato un id tiene quello", async () => {
    const editor = await conStrumento();
    prima = () => daFuori(editor, DUE.replace('<g fub:layer="Sotto"', '<g id="l9z9z9z9z" fub:layer="Sotto"'));
    await trascina(editor);
    expect(conto(editor)).toEqual(["Sotto2", "Sopra1"]);
    expect(ids(editor.engine.text)).toEqual(["l9z9z9z9z"]);
  });

  it("il livello che non c'è più si dice, e non si disegna altrove", async () => {
    const editor = await conStrumento();
    const senza = doc(`<title>Prova</title><g fub:layer="Sopra"><rect id="oa1a1a1a1" x="20" y="0" width="5" height="5" fill="#e69f00"/></g>`);
    prima = () => daFuori(editor, senza);
    await trascina(editor);
    expect(editor.engine.text).toBe(senza);
    expect(detto()).toContain("«Sotto»");
  });
});

describe("un comando che mette un oggetto nuovo", () => {
  type Tasti = Pick<DipendenzeComando, "livello" | "leggi" | "commit" | "diFub" | "annuncia" | "seleziona" | "selezione">;
  const simbolo = { id: "symbol.place", famiglia: "simboli", finestra: false, fonte: "comando", chiamata: { comando: "disegno.symbol.place", valore: { name: "Uno" } }, etichetta: { it: "Inserisci", en: "Place" } } as unknown as VoceIndice;

  async function conCompleto(testo = DUE): Promise<{ readonly editor: DrawEditor; readonly manda: () => Promise<boolean> }> {
    finto.completo = true;
    const editor = await apri(testo);
    await vi.waitFor(() => expect(finto.tasti).not.toBeNull());
    await settle();
    const tasti = finto.tasti as Tasti;
    const dipendenze = {
      ...tasti, motore, vita: owner, anteprima: () => undefined, finestra: () => Promise.resolve(null),
      carica: { stato: () => ({ kind: "pronta" }), famiglia: () => Promise.resolve({ kind: "pronta" }), riprova: () => Promise.resolve({ kind: "pronta" }) },
    } as unknown as DipendenzeComando;
    return { editor, manda: () => eseguiVoce(simbolo, dipendenze) };
  }

  /// Nel Completo il pulsante dei livelli non c'è: lo sceglie l'albero.
  const scegliSotto = (): void => {
    const ctx = preso.ctx as EditorContext;
    ctx.choose(ctx.currentLayers()[0]!);
  };

  it("lo mette nel livello corrente senza id, in un passo che si annulla al byte", async () => {
    const { editor, manda } = await conCompleto();
    scegliSotto();
    const andato = manda();
    await settle();
    expect(await andato).toBe(true);
    expect(visti).toEqual(["Sotto"]);
    expect(conto(editor)).toEqual(["Sotto2", "Sopra1"]);
    editor.undo();
    expect(editor.engine.text).toBe(DUE);
  });

  it("rifiutato dal motore non lascia niente nel file", async () => {
    const { editor, manda } = await conCompleto();
    scegliSotto();
    rifiuto = "unsupported";
    const andato = manda();
    await settle();
    expect(await andato).toBe(false);
    expect(visti).toEqual(["Sotto"]);
    expect(editor.engine.text).toBe(DUE);
  });

  it("su un livello bloccato si ferma, e dice perché", async () => {
    const bloccato = DUE.replace('fub:layer="Sotto"', 'fub:layer="Sotto" fub:locked="true"');
    const { editor, manda } = await conCompleto(bloccato);
    scegliSotto();
    const andato = manda();
    await settle();
    expect(await andato).toBe(false);
    expect(visti).toEqual([]);
    expect(editor.engine.text).toBe(bloccato);
    expect(detto()).toContain("bloccato");
  });
});
