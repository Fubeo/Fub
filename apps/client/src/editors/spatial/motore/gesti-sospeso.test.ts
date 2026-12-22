// @vitest-environment happy-dom
//
// Il testo che si scrive sul foglio e il tracciato aperto, prima che il motore
// li chiuda: il documento non li ha ancora. L'editor li dichiara
// (`watchPending`) e li fa scrivere (`commitPending`) a chi sta per fermarlo;
// fermarlo prima li butterebbe, perché l'esito del motore arriva dopo.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DrawingOutcome, DrawingPointer } from "../../../host/contract";
import { createFakeHost, type DrawingFake } from "../../../host/fake";
import { DocumentSessionCollection } from "../../../state/document-session";
import { fakeApi } from "../../../state/document-session-test-support";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";
import rettangolo from "../../../__fixtures__/disegno-gesti/rettangolo.json";
import { SceneEngine } from "../scene/engine";
import { createDrawEditor, type DrawEditor } from "../tools/editor";
import { DEFAULT_GRID } from "../tools/grid";
import { toScreen } from "../view";
import { motoreDa, type MotoreAperto } from "./gesti";
import { apriSessione } from "./sessione";

const DOC = "disegni/prova.svg";
const EMPTY = rettangolo.input;

let host: HTMLElement;
let owner: Lifetime;
let sessions: DocumentSessionCollection;
let motore: MotoreAperto;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame"] });
  host = document.createElement("div");
  document.body.append(host);
  owner = openLifetime();
});

afterEach(async () => {
  owner.close();
  host.remove();
  await motore.chiudi();
  sessions.closeAll();
  vi.useRealTimers();
});

async function settle(rounds = 8): Promise<void> {
  for (let i = 0; i < rounds; i++) await vi.advanceTimersByTimeAsync(16);
}

/// Uno strumento a più clic che resta aperto; con `scrive` vuole la tastiera.
function finto(scrive: boolean, rifiuta: DrawingOutcome["refused"] = null): DrawingFake {
  const stato = (busy: boolean) => ({ busy, transforming: false, wants_text: busy && scrive, composing: false, cursor: "text", options: null });
  return {
    comando: () => ({ revision: "rev-1", preview: null, ops: null, selection: [], losses: [], refused: null, frame: null, state: stato(false), reading: null }),
    gesto: (gesture): DrawingOutcome => {
      const base: DrawingOutcome = { revision: gesture.revision, preview: null, ops: null, selection: gesture.selection, losses: [], refused: null, frame: null, reading: null };
      if (gesture.phase !== "commit") return { ...base, state: stato(gesture.phase === "preview") };
      if (rifiuta !== null) return { ...base, refused: rifiuta, state: stato(false) };
      return { ...base, ops: JSON.stringify(rettangolo.expect.ops).replace(/@1/g, "oz0000001"), selection: [], state: stato(false) };
    },
  } as DrawingFake;
}

async function apri(strumento: string, drawing: DrawingFake): Promise<{ editor: DrawEditor; tenuto: boolean[] }> {
  const fake = createFakeHost({ drawing });
  const api = fakeApi();
  api.readDocument = async () => ({ text: EMPTY, revision: "rev-1", format_id: "svg", source_kind: "text", text_kind: "source" });
  sessions = new DocumentSessionCollection(api, () => "/vault");
  await sessions.read(DOC);
  const session = sessions.get(DOC)!;
  motore = motoreDa(() => apriSessione(fake.module.api, DOC, EMPTY, session, { vault: "/vault" }));
  await settle(2);
  const editor = createDrawEditor(host, SceneEngine.open(EMPTY), owner, {
    motore,
    grid: DEFAULT_GRID,
    onChange: (change) => {
      sessions.acceptSurfaceChange(DOC, "editor", { text: change.text, operation: change.operation });
    },
  });
  sessions.attachSurface(DOC, {
    id: "editor",
    sync: () => {},
    commitPending: () => editor.commitPending(),
    watchPending: (listener) => editor.watchPending(listener),
  });
  const tenuto: boolean[] = [];
  editor.watchPending((on) => tenuto.push(on));
  editor.setEngineTool(strumento);
  await settle();
  return { editor, tenuto };
}

async function clic(editor: DrawEditor, x: number, y: number): Promise<void> {
  const surface = host.querySelector<HTMLElement>(".draw-surface")!;
  const box = surface.getBoundingClientRect();
  const [sx, sy] = toScreen(editor.stage.camera, [x, y]);
  for (const kind of ["down", "up"] as DrawingPointer["kind"][]) {
    surface.dispatchEvent(new PointerEvent(kind === "down" ? "pointerdown" : "pointerup", {
      bubbles: true, cancelable: true, composed: true, isPrimary: true, pointerId: 1, pointerType: "mouse",
      button: 0, buttons: kind === "down" ? 1 : 0, pressure: kind === "down" ? 0.5 : 0, clientX: box.left + sx, clientY: box.top + sy,
    }));
    await settle();
  }
}

async function scrivi(testo: string): Promise<void> {
  const casella = host.querySelector<HTMLTextAreaElement>("textarea.draw-scrittura")!;
  casella.value = testo;
  casella.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: testo }));
}

describe("ciò che il disegno tiene aperto", () => {
  it("il testo battuto si dichiara, e si registra prima della sola lettura", async () => {
    const { editor, tenuto } = await apri("type", finto(true));
    await clic(editor, 40, 60);
    // La casella vuota non ha niente da perdere.
    expect(tenuto).toEqual([]);
    await scrivi("Ciao");
    expect(tenuto[tenuto.length - 1]).toBe(true);
    expect(sessions.holdsText()).toBe(true);
    const registrato = sessions.recordHeld();
    await settle();
    expect(await registrato).toEqual([]);
    editor.setReadOnly(true);
    expect(tenuto[tenuto.length - 1]).toBe(false);
    expect(sessions.text(DOC)).not.toBe(EMPTY);
    expect(sessions.text(DOC)).toBe(editor.engine.text);
  });

  it("un tracciato aperto conta dal secondo clic", async () => {
    const { editor, tenuto } = await apri("pen", finto(false));
    await clic(editor, 40, 60);
    expect(tenuto).toEqual([]);
    await clic(editor, 140, 160);
    expect(tenuto[tenuto.length - 1]).toBe(true);
    const registrato = sessions.recordHeld();
    await settle();
    expect(await registrato).toEqual([]);
    expect(sessions.text(DOC)).not.toBe(EMPTY);
  });

  it("se il motore rifiuta il testo, chi chiude lo sa", async () => {
    const { editor } = await apri("type", finto(true, "too_large"));
    await clic(editor, 40, 60);
    await scrivi("Ciao");
    const registrato = sessions.recordHeld();
    await settle();
    const [rifiuto] = await registrato;
    expect(rifiuto!.doc).toBe(DOC);
    // Il motore l'ha già lasciato: l'avviso non dice di controllarlo.
    expect(rifiuto!.reason).toContain("non è rimasta aperta");
  });

  it("del testo battuto e poi tolto non ferma nessuno: non c'è niente da scrivere", async () => {
    const { editor, tenuto } = await apri("type", finto(true, "empty"));
    await clic(editor, 40, 60);
    await scrivi("a");
    await scrivi("");
    const registrato = sessions.recordHeld();
    await settle();
    expect(await registrato).toEqual([]);
    expect(tenuto[tenuto.length - 1]).toBe(false);
    expect(sessions.text(DOC)).toBe(EMPTY);
  });

  it("chi registra aspetta un testo che si sta già chiudendo, e il clic che l'ha chiuso comincia vuoto", async () => {
    const drawing = finto(true);
    const gesto = drawing.gesto!;
    let lascia = (): void => {};
    const chiuso = new Promise<void>((resolve) => { lascia = resolve; });
    drawing.gesto = (async (...args: Parameters<typeof gesto>) => {
      if (args[0].phase === "commit") await chiuso;
      return gesto(...args);
    }) as unknown as typeof gesto;
    const { editor } = await apri("type", drawing);
    await clic(editor, 40, 60);
    await scrivi("Ciao");
    // Il clic altrove chiude il testo e ne apre uno vuoto, col commit in volo.
    await clic(editor, 140, 160);
    expect(sessions.holdsText()).toBe(true);
    let finito = false;
    const registrato = sessions.recordHeld().then((refused) => { finito = true; return refused; });
    await settle();
    expect(finito).toBe(false);
    lascia();
    await settle();
    expect(await registrato).toEqual([]);
    expect(sessions.text(DOC)).not.toBe(EMPTY);
    // Il testo nuovo è ancora vuoto: non tiene niente.
    expect(sessions.holdsText()).toBe(false);
  });
});
