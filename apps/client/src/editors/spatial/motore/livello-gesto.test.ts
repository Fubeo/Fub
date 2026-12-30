// @vitest-environment happy-dom
//
// Il livello corrente senza id e il motore del disegno, che i livelli li conosce
// per id: senza, disegnerebbe nel più alto. Il disegno va nel livello scelto, o
// non si fa e lo si dice.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeHost } from "../../../host/fake";
import { DocumentSessionCollection } from "../../../state/document-session";
import { fakeApi } from "../../../state/document-session-test-support";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";
import { SceneEngine } from "../scene/engine";
import { doc } from "../scene/test-support";
import { createDrawEditor, type DrawEditor } from "../tools/editor";
import { comandoDiFub } from "../tools/editor/chrome/status";
import type { EditorContext } from "../tools/editor/context";
import { toScreen } from "../view";
import { motoreDa, type MotoreAperto } from "./gesti";
import { apriSessione } from "./sessione";

const preso = vi.hoisted(() => ({ ctx: null as unknown }));
vi.mock("../tools/editor/operations", async (real) => {
  const vero = await real<typeof import("../tools/editor/operations")>();
  return { ...vero, installOperations: (ctx: EditorContext) => {
    vero.installOperations(ctx);
    preso.ctx = ctx;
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
let gesti: (string | null)[];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame"] });
  host = document.createElement("div");
  document.body.append(host);
  owner = openLifetime();
  gesti = [];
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

async function apri(testo = DUE): Promise<DrawEditor> {
  const fake = createFakeHost({ drawing: {
    comando: () => ({ revision: "rev-1", preview: null, ops: null, selection: [], losses: [], refused: null, frame: null, reading: null }),
    gesto: (gesture) => {
      if (gesture.tool !== "select") gesti.push(gesture.layer);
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

const scegli = (nome: string): void => {
  host.querySelector<HTMLButtonElement>(".draw-layer-button")!.click();
  [...document.querySelectorAll<HTMLButtonElement>(".context-menu button")].find((voce) => voce.querySelector(".menu-label")?.textContent === nome)!.click();
};
const detto = (): string => (host.querySelector('.draw-editor > .sr-only[role="status"]')?.textContent ?? "").trim();
const toast = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(".toast:not(.is-leaving)")];
const avviso = (): string => toast()[0]?.querySelector(".toast-text")?.textContent ?? "";
const preparaLivello = (): HTMLButtonElement => [...toast()[0]!.querySelectorAll<HTMLButtonElement>("button")].find((uno) => uno.textContent === "Prepara il livello")!;
/// Quanti oggetti ha ogni livello, dal fondo.
const conto = (editor: DrawEditor): string[] =>
  [...editor.engine.text.matchAll(/fub:layer="([^"]*)"[^>]*>([^]*?)<\/g>/g)].map(([, nome, dentro]) => `${nome}${dentro!.match(/<rect/g)?.length ?? 0}`);

async function trascina(editor: DrawEditor): Promise<void> {
  const surface = host.querySelector<HTMLElement>(".draw-surface")!;
  const box = surface.getBoundingClientRect();
  for (const [kind, x, y] of [["pointerdown", 40, 40], ["pointermove", 60, 60], ["pointerup", 60, 60]] as const) {
    const [sx, sy] = toScreen(editor.stage.camera, [x, y]);
    surface.dispatchEvent(new PointerEvent(kind, {
      bubbles: true, cancelable: true, composed: true, isPrimary: true, pointerId: 1, pointerType: "mouse",
      button: kind === "pointermove" ? -1 : 0, buttons: kind === "pointerup" ? 0 : 1, pressure: kind === "pointerup" ? 0 : 0.5,
      clientX: box.left + sx, clientY: box.top + sy,
    }));
    await settle();
  }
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

  it("uno strumento che c'è solo nel motore non disegna altrove, e dice come fare", async () => {
    const editor = await apri();
    scegli("Sotto");
    editor.setEngineTool("pencil");
    await settle();
    await trascina(editor);
    expect(gesti).toEqual([]);
    expect(editor.engine.text).toBe(DUE);
    expect(avviso()).toBe("Con questo strumento non si può ancora disegnare in «Sotto»: prima il livello va preparato. Il disegno non cambia, e si può annullare.");
    editor.setTool("star");
    await settle();
    await trascina(editor);
    expect(gesti).toEqual([]);
    expect(editor.engine.text).toBe(DUE);
  });

  it("in cima, il motore disegna lì da sé: il gesto parte come sempre", async () => {
    const editor = await apri();
    editor.setTool("rect");
    await trascina(editor);
    expect(new Set(gesti)).toEqual(new Set([null]));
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

  it("un comando che mette un oggetto nuovo si ferma, e dice come fare; con un livello che il motore conosce va al motore", async () => {
    const editor = await apri();
    const ctx = preso.ctx as EditorContext;
    expect(comandoDiFub(ctx, "disegno.symbol.place")).toBe(false);
    scegli("Sotto");
    for (const id of ["disegno.symbol.place", "disegno.edit.paste", "disegno.edit.pasteInFront"]) expect(comandoDiFub(ctx, id), id).toBe(true);
    expect(avviso()).toBe("Questo comando non può ancora aggiungere oggetti in «Sotto»: prima il livello va preparato. Il disegno non cambia, e si può annullare.");
    expect(editor.engine.text).toBe(DUE);
    expect(comandoDiFub(ctx, "disegno.object.group")).toBe(false);
    preparaLivello().click();
    await settle();
    expect(comandoDiFub(ctx, "disegno.symbol.place")).toBe(false);
  });

  it("anche il Pennello tondo si ferma su un livello senza id", async () => {
    const editor = await apri();
    scegli("Sotto");
    editor.setEngineTool("blobBrush");
    await settle();
    await trascina(editor);
    expect(editor.engine.text).toBe(DUE);
    expect(avviso()).toContain("non si può ancora disegnare in «Sotto»");
  });

  it("il pulsante dell'avviso prepara il livello in un passo, senza altro cambio; poi lo strumento disegna lì", async () => {
    const editor = await apri();
    editor.setEngineTool("pencil");
    scegli("Sotto");
    await settle();
    await trascina(editor);
    await trascina(editor);
    expect(toast()).toHaveLength(1);
    preparaLivello().click();
    await settle();
    const id = /<g id="([^"]+)" fub:layer="Sotto"/.exec(editor.engine.text)![1]!;
    expect(editor.engine.text.replace(` id="${id}"`, "")).toBe(DUE);
    expect(detto()).toBe("«Sotto» è pronto: ora puoi disegnarci.");
    await trascina(editor);
    expect(new Set(gesti)).toEqual(new Set([id]));
    editor.undo();
    expect(editor.engine.text).toBe(DUE);
  });

  it("con dei sottolivelli il livello in cima si prepara allo stesso modo, e ci si disegna", async () => {
    const annidati = doc(
      `<title>Prova</title><g fub:layer="Sotto"><rect x="0" y="0" width="5" height="5" fill="#000000"/></g>` +
        `<g fub:layer="Sopra"><rect x="20" y="0" width="5" height="5" fill="#e69f00"/><g fub:layer="Dentro"><rect x="9" y="0" width="5" height="5" fill="#000000"/></g></g>`,
    );
    const editor = await apri(annidati);
    editor.setEngineTool("pencil");
    await settle();
    await trascina(editor);
    expect(gesti).toEqual([]);
    expect(avviso()).toContain("«Sopra»");
    preparaLivello().click();
    await settle();
    await trascina(editor);
    const id = /<g id="([^"]+)" fub:layer="Sopra"/.exec(editor.engine.text)![1]!;
    expect(new Set(gesti)).toEqual(new Set([id]));
    editor.undo();
    expect(editor.engine.text).toBe(annidati);
  });

  it("l'avviso se ne va quando non vale più: un altro livello, un altro strumento, l'editor chiuso", async () => {
    const editor = await apri();
    const di = async (): Promise<void> => {
      scegli("Sotto");
      editor.setEngineTool("pencil");
      await settle();
      await trascina(editor);
      expect(toast()).toHaveLength(1);
    };
    await di();
    scegli("Sopra");
    await settle(40);
    expect(toast()).toHaveLength(0);
    await di();
    editor.setEngineTool(null);
    await settle(40);
    expect(toast()).toHaveLength(0);
    await di();
    editor.dispose();
    await settle(40);
    expect(toast()).toHaveLength(0);
  });
});
