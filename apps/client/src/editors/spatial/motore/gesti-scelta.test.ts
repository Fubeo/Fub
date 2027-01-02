// @vitest-environment happy-dom
//
// La scelta fatta mentre il motore risponde ancora a un clic (#579): il clic
// passa dal motore e la sua risposta arriva dopo, ma ciò che chi disegna ha
// scelto dopo il clic resta.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DrawingGesture, DrawingOutcome } from "../../../host/contract";
import { createFakeHost } from "../../../host/fake";
import { DocumentSessionCollection, type DocumentSessionApi } from "../../../state/document-session";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";
import { SceneEngine } from "../scene/engine";
import { toScreen } from "../view";
import { createDrawEditor, type DrawEditor } from "../tools/editor";
import { motoreDa, type MotoreAperto } from "./gesti";
import { apriSessione, TEMPO_LIMITE_MS } from "./sessione";
import type { EditorContext } from "../tools/editor/context";

/// Il contesto dell'editor montato: la fila dei comandi la usa solo il
/// Completo, che qui non c'è.
const preso = vi.hoisted(() => ({ ctx: null as unknown }));
vi.mock("./gesti", async (real) => {
  const vero = await real<typeof import("./gesti")>();
  return { ...vero, installGestiMotore: (ctx: EditorContext) => {
    vero.installGestiMotore(ctx);
    preso.ctx = ctx;
  } };
});
const contesto = (): EditorContext => preso.ctx as EditorContext;

const DOC = "disegni/scelta.svg";
const DUE = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" viewBox="0 0 400 300" width="400" height="300">
  <title>Prova</title>
  <rect id="fub-paper" fub:role="paper" x="0" y="0" width="400" height="300" fill="#ffffff"/>
  <g id="l1a2b3c4d" fub:layer="Livello 1">
    <rect id="oa1a1a1a1" x="100" y="100" width="40" height="30" fill="#000000"/>
    <rect id="ob2b2b2b2" x="200" y="100" width="40" height="30" fill="#e69f00"/>
  </g>
</svg>
`;
const A = "oa1a1a1a1";
const B = "ob2b2b2b2";

let host: HTMLElement;
let owner: Lifetime;
let sessions: DocumentSessionCollection;
let motore: MotoreAperto;
let editor: DrawEditor;
let risposte: (() => void)[];
/// Le operazioni che il motore dà al rilascio, o `null`.
let scrivi: string | null;
let cambiato: () => void;

beforeEach(() => monta(DUE));
afterEach(smonta);

async function monta(testo: string): Promise<void> {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame"] });
  host = document.createElement("div");
  document.body.append(host);
  owner = openLifetime();
  risposte = [];
  scrivi = null;
  cambiato = () => {};
  const letto = async () => ({ text: testo, revision: "rev-1", format_id: "svg", source_kind: "text" as const, text_kind: "source" as const });
  const api = {
    readDocument: letto,
    openDocument: letto,
    documentClosed: async () => {},
    writeDocument: async () => "rev-2",
    resourceWrite: async () => ({ revision: "rev-2" }) as never,
    saveDraft: async () => {},
    discardDraft: async () => {},
  } as DocumentSessionApi;
  sessions = new DocumentSessionCollection(api, () => "/vault");
  await sessions.read(DOC);
  // Il motore sceglie ciò che sta sotto il punto premuto, come lo strumento
  // Selezione; il punto può essere arrivato con una richiesta di prima.
  let sotto: string[] = [];
  const fake = createFakeHost({
    drawing: {
      gesto: (gesture: DrawingGesture): DrawingOutcome => {
        const giu = gesture.events.find((each) => each.kind === "down");
        if (giu !== undefined) {
          const dentro = (x: number): boolean => giu.x >= x && giu.x <= x + 40 && giu.y >= 100 && giu.y <= 130;
          sotto = dentro(100) ? [A] : dentro(200) ? [B] : [];
        }
        return { revision: gesture.revision, preview: null, ops: gesture.phase === "commit" ? scrivi : null, selection: sotto, losses: [], refused: null, frame: null };
      },
    },
  });
  // Ogni risposta a un gesto aspetta che la prova la lasci andare.
  const vero = fake.module.api;
  const lento = { ...vero, drawingGesture: async (...args: Parameters<typeof vero.drawingGesture>) => {
    const esito = await vero.drawingGesture(...args);
    await new Promise<void>((resolve) => risposte.push(resolve));
    return esito;
  } };
  motore = motoreDa(() => apriSessione(lento, DOC, testo, sessions.get(DOC)!, { vault: "/vault" }));
  await gira();
  editor = createDrawEditor(host, SceneEngine.open(testo), owner, { motore, workspace: "full", onChange: () => cambiato() });
  editor.setTool("select");
}

async function smonta(): Promise<void> {
  owner.close();
  host.remove();
  lascia();
  await motore.chiudi();
  sessions.closeAll();
  vi.useRealTimers();
}

async function gira(): Promise<void> {
  for (let i = 0; i < 6; i++) await vi.advanceTimersByTimeAsync(16);
}

/// Lascia andare le risposte ferme, e quelle che ne nascono.
function lascia(): void {
  for (const via of risposte.splice(0)) via();
}
async function rispondi(): Promise<void> {
  for (let i = 0; i < 12; i++) {
    lascia();
    await gira();
  }
}

let orologio = 1000;
const foglio = (): HTMLElement => host.querySelector<HTMLElement>(".draw-surface")!;

function clic(x: number, y: number): void {
  const box = foglio().getBoundingClientRect();
  const [sx, sy] = toScreen(editor.stage.camera, [x, y]);
  for (const type of ["pointerdown", "pointerup"]) {
    const pointer = new PointerEvent(type, {
      bubbles: true, cancelable: true, composed: true, isPrimary: true, pointerId: 1, pointerType: "mouse", altitudeAngle: Math.PI / 2,
      button: 0, buttons: type === "pointerdown" ? 1 : 0, pressure: type === "pointerdown" ? 0.5 : 0,
      clientX: box.left + sx, clientY: box.top + sy,
    });
    Object.defineProperty(pointer, "timeStamp", { value: (orologio += 8) });
    foglio().dispatchEvent(pointer);
  }
}

const tutto = (): void => {
  foglio().dispatchEvent(new KeyboardEvent("keydown", { key: "a", code: "KeyA", ctrlKey: true, bubbles: true, cancelable: true }));
};

describe("la scelta fatta mentre il motore risponde a un clic (#579)", () => {
  it("Ctrl+A dopo un clic sul vuoto resta, quando la risposta del clic arriva dopo", async () => {
    clic(20, 20);
    await gira();
    expect(risposte.length).toBeGreaterThan(0);
    tutto();
    expect(editor.selection).toEqual([A, B]);
    await rispondi();
    expect(editor.selection).toEqual([A, B]);
  });

  it("un clic dopo Ctrl+A sceglie come sempre, anche con la risposta del primo clic in ritardo", async () => {
    clic(20, 20);
    await gira();
    tutto();
    clic(120, 115);
    await rispondi();
    expect(editor.selection).toEqual([A]);
  });

  it("ciò che il gesto ha scritto si scrive lo stesso, e resta scelto ciò che si è scelto dopo", async () => {
    scrivi = JSON.stringify([{ op: "remove", target: B }]);
    clic(220, 115);
    await gira();
    foglio().dispatchEvent(new KeyboardEvent("keydown", { key: "Home", code: "Home", bubbles: true, cancelable: true }));
    expect(editor.selection).toEqual([A]);
    await rispondi();
    expect(editor.engine.text).not.toContain(B);
    expect(editor.selection).toEqual([A]);
  });

  it("due clic di fila: vale l'ultimo", async () => {
    clic(120, 115);
    clic(220, 115);
    await rispondi();
    expect(editor.selection).toEqual([B]);
  });
});

describe("la scelta di un oggetto senza id, che si chiama per percorso (#579)", () => {
  // Il nero ha un id; l'arancio e il blu no: `@2.1` e `@2.2`.
  const SENZA = DUE.replace('id="ob2b2b2b2" ', "").replace("</g>", `<rect x="300" y="100" width="40" height="30" fill="#0072b2"/>\n  </g>`);
  const ARANCIO = "@2.1";
  const BLU = "@2.2";
  const canc = (): void => {
    foglio().dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", code: "Delete", bubbles: true, cancelable: true }));
  };

  beforeEach(async () => {
    await smonta();
    await monta(SENZA);
  });

  /// Un clic sul nero col motore lento, poi la scelta `key`, poi la risposta
  /// che scrive `ops`.
  async function inRitardo(key: string, ops: unknown[]): Promise<void> {
    scrivi = JSON.stringify(ops);
    clic(120, 115);
    await gira();
    editor.select([key]);
    expect(editor.selection).toEqual([key]);
    await rispondi();
  }

  it("la risposta toglie un oggetto prima di lui: Canc toglie quello scelto", async () => {
    await inRitardo(BLU, [{ op: "remove", target: A }]);
    expect(editor.engine.text).not.toContain(A);
    expect(editor.selection).toEqual([ARANCIO]);
    canc();
    expect(editor.engine.text).not.toContain("#0072b2");
    expect(editor.engine.text).toContain("#e69f00");
  });

  it("la risposta ne mette uno prima di lui: Canc toglie quello scelto", async () => {
    await inRitardo(ARANCIO, [{ op: "add", parent: "l1a2b3c4d", pos: { first: true }, elem: { tag: "rect", attrs: { id: "oc3c3c3c3", x: "10", y: "10", width: "9", height: "9", fill: "#009e73" } } }]);
    expect(editor.engine.text).toContain("oc3c3c3c3");
    expect(editor.selection).toEqual([BLU]);
    canc();
    expect(editor.engine.text).not.toContain("#e69f00");
    expect(editor.engine.text).toContain("#0072b2");
    expect(editor.engine.text).toContain(A);
  });

  it("la risposta gli dà un id e toglie quello prima: resta scelto col suo id", async () => {
    await inRitardo(BLU, [{ op: "ident", path: [2, 2], tag: "rect", id: "od4d4d4d4" }, { op: "remove", target: A }]);
    expect(editor.selection).toEqual(["od4d4d4d4"]);
  });

  it("la risposta toglie proprio lui: non resta scelto chi ne prende il posto", async () => {
    await inRitardo(ARANCIO, [{ op: "remove", target: { path: [2, 1], tag: "rect" } }]);
    expect(editor.engine.text).not.toContain("#e69f00");
    expect(editor.selection).toEqual([]);
    canc();
    expect(editor.engine.text).toContain("#0072b2");
  });

  it("un oggetto che prende un id mentre il motore risponde non è una scelta: vale quella del clic", async () => {
    editor.select([BLU]);
    clic(120, 115);
    await gira();
    host.querySelector<HTMLButtonElement>('[role="toolbar"] button[aria-label="Oggetti"]')!.click();
    const albero = host.querySelector<HTMLElement>('[role="tree"]')!;
    const tasto = (key: string, su: HTMLElement): boolean => su.dispatchEvent(new KeyboardEvent("keydown", { key, code: key, bubbles: true, cancelable: true }));
    const picks = contesto().picks;
    tasto("F2", albero);
    const nome = host.querySelector<HTMLInputElement>(".draw-object-rename")!;
    nome.value = "Tetto";
    tasto("Enter", nome);
    expect(editor.engine.text).toContain("<title>Tetto</title>");
    expect(editor.selection).toHaveLength(1);
    expect(editor.selection[0]).not.toMatch(/^@/);
    expect(contesto().picks).toBe(picks);
    await rispondi();
    expect(editor.selection).toEqual([A]);
  });
});

describe("un comando in fila dietro un gesto (#579)", () => {
  it("col motore muto la fila si libera al tempo limite, e una risposta dopo non cambia niente", async () => {
    clic(120, 115);
    await gira();
    expect(risposte.length).toBeGreaterThan(0);
    let finito = false;
    const lavoro = vi.fn(async () => motore.adesso());
    void contesto().inFila(lavoro).then(() => (finito = true));
    await vi.advanceTimersByTimeAsync(TEMPO_LIMITE_MS / 2);
    expect(finito).toBe(false);
    await vi.advanceTimersByTimeAsync(TEMPO_LIMITE_MS);
    expect(finito).toBe(true);
    // Se è partito, ha trovato il motore fermo: non fa niente e lo dice.
    for (const esito of lavoro.mock.results) expect(await esito.value).toBeNull();
    const volte = lavoro.mock.calls.length;
    const scelti = editor.selection;
    await rispondi();
    expect(lavoro).toHaveBeenCalledTimes(volte);
    expect(editor.selection).toEqual(scelti);
  });

  it("chiesto mentre si applica una risposta, parte appena è applicata e non aspetta sé stesso", async () => {
    scrivi = JSON.stringify([{ op: "remove", target: B }]);
    const visti: (readonly string[])[] = [];
    cambiato = () => {
      cambiato = () => {};
      void contesto().inFila(async () => visti.push(editor.selection));
      expect(visti).toEqual([]);
    };
    clic(120, 115);
    await rispondi();
    expect(visti).toEqual([[A]]);
  });
});

describe("un connettore spostato con un gesto", () => {
  const SINISTRO = "os1s1s1s1";
  const DESTRO = "od2d2d2d2";
  // Il connettore ha l'id che il motore finto trova sotto (120, 115).
  const UNITI = DUE.replace(/ {4}<rect id="o[\s\S]*?(?= {2}<\/g>)/, `    <rect id="${SINISTRO}" x="40" y="100" width="40" height="30" fill="#000000"/>
    <rect id="${DESTRO}" x="200" y="100" width="40" height="30" fill="#e69f00"/>
    <path id="${A}" fub:shape="connector" fub:geom="straight 80 115 200 115" fub:from="${SINISTRO} right" fub:to="${DESTRO} left" d="M80 115 L200 115" fill="none" stroke="#000000"/>
`);
  const sposta = (...ids: string[]): string =>
    JSON.stringify([{ op: "batch", ops: ids.map((id) => ({ op: "set", id, attrs: { transform: "matrix(1 0 0 1 0 30)" } })) }]);
  const detto = (): string => host.querySelector('.draw-editor > .sr-only[role="status"]')?.textContent ?? "";

  beforeEach(async () => {
    await smonta();
    await monta(UNITI);
  });

  it("da solo si stacca, e l'annuncio lo dice", async () => {
    scrivi = sposta(A);
    clic(120, 115);
    await rispondi();
    expect(editor.engine.text).not.toContain("fub:from");
    expect(detto()).toContain("Il connettore si è staccato");
  });

  it("coi suoi oggetti resta agganciato, e non si dice niente", async () => {
    scrivi = sposta(A, SINISTRO, DESTRO);
    clic(120, 115);
    await rispondi();
    expect(editor.engine.text).toContain(`fub:from="${SINISTRO} right"`);
    expect(detto()).toContain("spostat");
    expect(detto()).not.toContain("staccat");
  });
});

describe("l'unità del documento cambiata con una misura sul foglio", () => {
  it("i segni del motore si rifanno nell'unità nuova, e solo allora", () => {
    const ctx = contesto();
    const rifatti = vi.fn();
    ctx.motoreVista = rifatti;
    expect(ctx.changeField("unit", "mm")).toBeNull();
    expect(ctx.docUnit()).toBe("mm");
    expect(rifatti).toHaveBeenCalledTimes(1);
    ctx.refresh();
    expect(rifatti).toHaveBeenCalledTimes(1);
  });
});
