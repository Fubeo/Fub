// @vitest-environment happy-dom
//
// Il testo che si scrive sul foglio e il tracciato aperto, prima che il motore
// li chiuda: il documento non li ha ancora. L'editor li dichiara
// (`watchPending`) e li fa scrivere (`commitPending`) a chi sta per fermarlo;
// fermarlo prima li butterebbe, perché l'esito del motore arriva dopo.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DRAWING_COMMAND_FAMILY_PREPARE, type DrawingGesture, type DrawingOutcome, type DrawingPointer } from "../../../host/contract";
import { createFakeHost, type DrawingFake, type FakeHost } from "../../../host/fake";
import { DocumentSessionCollection, type DetachSurface } from "../../../state/document-session";
import type { RefusedText } from "../../../state/document-session-contract";
import { commitBuffer, Leaving } from "../../../state/document-session-held";
import { fakeApi } from "../../../state/document-session-test-support";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";
import rettangolo from "../../../__fixtures__/disegno-gesti/rettangolo.json";
import { t as testo } from "../../../i18n/strings";
import { SceneEngine } from "../scene/engine";
import { createDrawEditor, type DrawEditor } from "../tools/editor";
import { DEFAULT_GRID } from "../tools/grid";
import type { EditorContext } from "../tools/editor/context";
import { toScreen } from "../view";
import { motoreDa, type MotoreAperto } from "./gesti";
import { InViaggio } from "./in-viaggio";
import { apriSessione, type SessioneMotore } from "./sessione";

// Il contesto dell'editor, preso al rilascio di un gesto: le prove lo usano per
// ascoltare `clicStrumento`, che di serie non fa niente.
const preso = vi.hoisted(() => ({ ctx: null as unknown }));
vi.mock("../tools/editor/sposta-copia", async (vero) => {
  const modulo = await vero<typeof import("../tools/editor/sposta-copia")>();
  return {
    ...modulo,
    rilascioDelMotore: (...args: Parameters<typeof modulo.rilascioDelMotore>) => {
      preso.ctx = args[0];
      return modulo.rilascioDelMotore(...args);
    },
  };
});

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

async function apri(strumento: string | null, drawing: DrawingFake, prepara?: (id: string) => Promise<boolean>): Promise<{ editor: DrawEditor; fake: FakeHost; tenuto: boolean[]; stacca: DetachSurface }> {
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
    preparaMotore: prepara,
    ...(prepara === undefined ? {} : { workspace: "simple" as const }),
    grid: DEFAULT_GRID,
    onChange: (change) => {
      sessions.acceptSurfaceChange(DOC, "editor", { text: change.text, operation: change.operation });
    },
  });
  const stacca = sessions.attachSurface(DOC, {
    id: "editor",
    sync: () => {},
    commitPending: () => commitBuffer(editor),
    watchPending: (listener) => editor.watchPending(listener),
  });
  const tenuto: boolean[] = [];
  editor.watchPending((on) => tenuto.push(on));
  if (strumento === null) editor.setTool("rect");
  else editor.setEngineTool(strumento);
  await settle();
  return { editor, fake, tenuto, stacca };
}

/// Come il riquadro che mette via il disegno (`Leaving`).
function portaVia(editor: DrawEditor, stacca: DetachSurface) {
  const detti: RefusedText[] = [];
  const finito = vi.fn();
  return { via: new Leaving(editor, () => stacca(true), (rifiuto) => detti.push(rifiuto), finito), detti, finito };
}

type Tipo = "pointerdown" | "pointermove" | "pointerup" | "pointercancel";

/// Un evento solo del mouse sul foglio, nel punto `x`, `y` della scena.
async function puntatore(editor: DrawEditor, tipo: Tipo, x: number, y: number): Promise<void> {
  const surface = host.querySelector<HTMLElement>(".draw-surface")!;
  const box = surface.getBoundingClientRect();
  const [sx, sy] = toScreen(editor.stage.camera, [x, y]);
  const giu = tipo === "pointerdown" || tipo === "pointermove";
  surface.dispatchEvent(new PointerEvent(tipo, {
    bubbles: true, cancelable: true, composed: true, isPrimary: true, pointerId: 1, pointerType: "mouse",
    button: tipo === "pointermove" ? -1 : 0, buttons: giu ? 1 : 0, pressure: giu ? 0.5 : 0, clientX: box.left + sx, clientY: box.top + sy,
  }));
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

// Il motore butta ciò che è aperto anche per un comando che legge soltanto: un
// pannello che legge aspetta, e parte dopo il `commit`.
describe("un pannello che legge non butta ciò che è aperto", () => {
  const legge = (): void => {
    void (motore.adesso() as SessioneMotore).comando({ id: "disegno.prefs.get", selection: [], value: {} }, { lettura: true });
  };
  /// Le fasi dei gesti e le letture, nell'ordine in cui il motore le ha avute.
  const registra = (drawing: DrawingFake): string[] => {
    const ordine: string[] = [];
    const { gesto, comando } = drawing;
    drawing.gesto = ((...args: Parameters<NonNullable<typeof gesto>>) => {
      ordine.push(args[0].phase);
      return gesto!(...args);
    }) as typeof gesto;
    drawing.comando = ((...args: Parameters<NonNullable<typeof comando>>) => {
      if (args[0].id === "disegno.prefs.get") ordine.push("lettura");
      return comando!(...args);
    }) as typeof comando;
    return ordine;
  };

  it.each([["type", true], ["pen", false]] as const)("«%s»: chiesta mentre è aperto, la lettura parte dopo il commit", async (strumento, testo) => {
    const drawing = finto(testo);
    const ordine = registra(drawing);
    const { editor } = await apri(strumento, drawing);
    await clic(editor, 40, 60);
    if (testo) await scrivi("Ciao");
    else await clic(editor, 140, 160);
    legge();
    await settle();
    expect(ordine).not.toContain("lettura");
    const registrato = sessions.recordHeld();
    await settle();
    expect(await registrato).toEqual([]);
    expect(ordine.filter((each) => each !== "preview")).toEqual(["commit", "lettura"]);
    expect(editor.engine.text).not.toBe(EMPTY);
  });

  it.each([["type", true], ["pen", false]] as const)("«%s»: chiesta durante il clic che lo apre, la lettura aspetta lo stesso", async (strumento, testo) => {
    const drawing = finto(testo);
    const ordine = registra(drawing);
    const { editor } = await apri(strumento, drawing);
    await puntatore(editor, "pointerdown", 40, 60);
    await settle();
    legge();
    await puntatore(editor, "pointerup", 40, 60);
    await settle();
    expect(ordine).not.toContain("lettura");
    if (testo) await scrivi("Ciao");
    else await clic(editor, 140, 160);
    await settle();
    expect(ordine).not.toContain("lettura");
    const registrato = sessions.recordHeld();
    await settle();
    expect(await registrato).toEqual([]);
    expect(ordine.filter((each) => each !== "preview")).toEqual(["commit", "lettura"]);
    expect(editor.engine.text).not.toBe(EMPTY);
  });
});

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

  it.each([["type", true], ["pen", false]] as const)("«%s» staccato mentre è aperto: la sessione lo aspetta e lo riceve", async (strumento, testo) => {
    const { editor, stacca } = await apri(strumento, finto(testo));
    await clic(editor, 40, 60);
    if (testo) await scrivi("Ciao");
    else await clic(editor, 140, 160);
    const { via, detti, finito } = portaVia(editor, stacca);
    expect(via.held).toBe(true);
    expect(sessions.holdsText()).toBe(true);
    await settle();
    expect(finito).toHaveBeenCalled();
    expect(via.held).toBe(false);
    expect(detti).toEqual([]);
    expect(sessions.holdsText()).toBe(false);
    expect(sessions.text(DOC)).not.toBe(EMPTY);
  });

  it("un testo rifiutato mentre si salva, un attimo prima di portarlo via: la ragione arriva lo stesso, una volta", async () => {
    const { editor, stacca } = await apri("type", finto(true, "too_large"));
    await clic(editor, 40, 60);
    await scrivi("Ciao");
    const salvato = sessions.flush(DOC);
    await settle();
    await salvato;
    const { detti } = portaVia(editor, stacca);
    await settle();
    expect(detti).toEqual([{ reason: expect.stringContaining("non è rimasta aperta"), text: null }]);
  });

  it("staccato con un testo che il motore rifiuta: chi lo porta via ha la ragione, una volta", async () => {
    const { editor, stacca } = await apri("type", finto(true, "too_large"));
    await clic(editor, 40, 60);
    await scrivi("Ciao");
    const { via, detti } = portaVia(editor, stacca);
    await settle();
    expect(via.held).toBe(false);
    expect(detti).toEqual([{ reason: expect.stringContaining("non è rimasta aperta"), text: null }]);
    expect(sessions.holdsText()).toBe(false);
  });

  it.each([["type", true], ["pen", false]] as const)("«%s» aperto e il motore spento da un'altra parte: si chiude in un passo, poi l'istanza", async (strumento, testo) => {
    const { editor, tenuto, fake } = await apri(strumento, finto(testo));
    await clic(editor, 40, 60);
    if (testo) await scrivi("Ciao");
    else await clic(editor, 140, 160);
    motore.spento();
    expect(motore.assente()).toEqual({ kind: "assente", perche: "spento" });
    expect(fake.atGate("closeDrawing")).toHaveLength(0);
    await settle();
    expect(fake.atGate("closeDrawing")).toHaveLength(1);
    expect(tenuto[tenuto.length - 1]).toBe(false);
    expect(sessions.holdsText()).toBe(false);
    expect(sessions.text(DOC)).not.toBe(EMPTY);
    editor.undo();
    await settle();
    expect(sessions.text(DOC)).toBe(EMPTY);
  });

  it.each([["type", true], ["pen", false]] as const)("«%s» aperto e il motore già chiuso nell'host: lo si dice subito, e niente resta appeso", async (strumento, testo) => {
    const { editor, tenuto, fake } = await apri(strumento, finto(testo));
    await clic(editor, 40, 60);
    if (testo) await scrivi("Ciao");
    else await clic(editor, 140, 160);
    expect(sessions.holdsText()).toBe(true);
    fake.fault("drawingGesture", { kind: "unserved", message: "spento" });
    motore.spento();
    await settle();
    expect(host.querySelector('.draw-editor > .sr-only[role="status"]')?.textContent).toContain("il motore del disegno si è spento");
    expect(tenuto[tenuto.length - 1]).toBe(false);
    expect(sessions.holdsText()).toBe(false);
    expect(sessions.text(DOC)).toBe(EMPTY);
  });
});

/// Uno strumento a trascinamento: finisce col rilascio.
const trascinato: DrawingFake = {
  gesto: (gesture) => ({ revision: gesture.revision, preview: null, ops: null, selection: gesture.selection, losses: [], refused: null, frame: null }),
};

describe("il gesto lasciato a metà", () => {
  it("annullato con un'anteprima in volo: il gesto dopo arriva al motore dopo l'annullo, non prima", async () => {
    const { editor, fake } = await apri(null, trascinato);
    const fasi = (): string[] => fake.atGate("drawingGesture").map((call) => (call.args[1] as DrawingGesture).phase);
    const lascia = fake.throttle("drawingGesture");
    await puntatore(editor, "pointerdown", 40, 60);
    await puntatore(editor, "pointermove", 80, 90);
    await settle();
    expect(fasi()).toEqual(["preview"]);
    await puntatore(editor, "pointercancel", 80, 90);
    await puntatore(editor, "pointerdown", 120, 60);
    await puntatore(editor, "pointermove", 160, 90);
    await settle();
    lascia();
    await settle();
    expect(fasi().slice(0, 3)).toEqual(["preview", "cancel", "preview"]);
  });

  it("se il motore si ferma al rilascio, chi chiude sa che il gesto non è entrato", async () => {
    const { editor, fake } = await apri(null, trascinato);
    await puntatore(editor, "pointerdown", 40, 60);
    await settle();
    await puntatore(editor, "pointermove", 80, 90);
    await settle();
    fake.fault("drawingGesture", { kind: "internal", message: "il motore si è fermato" });
    const viaggio = new InViaggio();
    Object.defineProperty(motore, "inViaggio", { value: viaggio });
    await puntatore(editor, "pointerup", 80, 90);
    expect(viaggio.any()).toBe(true);
    const chiude = expect(viaggio.landed()).rejects.toThrow(testo("document.held_lost"));
    await settle();
    await chiude;
    expect(sessions.text(DOC)).toBe(EMPTY);
  });

  it("il motore che si ferma a metà del trascinamento: chi chiude al rilascio lo sa lo stesso", async () => {
    const { editor, fake } = await apri(null, trascinato);
    await puntatore(editor, "pointerdown", 40, 60);
    await settle();
    fake.fault("drawingGesture", { kind: "internal", message: "il motore si è fermato" });
    await puntatore(editor, "pointermove", 80, 90);
    await settle();
    const viaggio = new InViaggio();
    Object.defineProperty(motore, "inViaggio", { value: viaggio });
    await puntatore(editor, "pointerup", 80, 90);
    if (viaggio.any()) {
      const chiude = expect(viaggio.landed()).rejects.toThrow(testo("document.held_lost"));
      await settle();
      await chiude;
    } else expect.unreachable("il rilascio non è in viaggio");
  });

  it("un trascinamento che il motore rifiuta al rilascio: chi chiude sa il perché", async () => {
    const { editor } = await apri(null, { ...trascinato, gesto: (gesture) => {
      const esito = (trascinato.gesto as unknown as (g: DrawingGesture) => DrawingOutcome)(gesture);
      return gesture.phase === "commit" ? { ...esito, ops: null, refused: "locked" } : esito;
    } } as DrawingFake);
    await puntatore(editor, "pointerdown", 40, 60);
    await puntatore(editor, "pointermove", 80, 90);
    await settle();
    const viaggio = new InViaggio();
    Object.defineProperty(motore, "inViaggio", { value: viaggio });
    await puntatore(editor, "pointerup", 80, 90);
    const chiude = expect(viaggio.landed()).rejects.toThrow();
    await settle();
    await chiude;
    expect(sessions.text(DOC)).toBe(EMPTY);
  });

  it("un carattere di AltGr (Ctrl+Alt su Windows) si scrive, e non chiude il testo", async () => {
    const { editor, fake } = await apri("type", finto(true));
    await clic(editor, 40, 60);
    const casella = host.querySelector<HTMLTextAreaElement>("textarea.draw-scrittura")!;
    const altGr = new KeyboardEvent("keydown", { key: "@", code: "KeyQ", ctrlKey: true, altKey: true, bubbles: true, cancelable: true });
    Object.defineProperty(altGr, "getModifierState", { value: (key: string) => key === "AltGraph" });
    casella.dispatchEvent(altGr);
    await settle();
    expect(altGr.defaultPrevented).toBe(false);
    expect(casella.isConnected).toBe(true);
    await scrivi("@");
    await settle();
    expect(JSON.stringify(fake.atGate("drawingGesture"))).toContain('"text":"@"');
  });
});

describe("ciò che un gesto non perde per strada", () => {
  const foglio = (): HTMLElement => host.querySelector<HTMLElement>(".draw-surface")!;
  const segni = (): number => host.querySelector(".draw-preview g g")?.childElementCount ?? 0;

  function punta(editor: DrawEditor, tipo: string, x: number, y: number, di: PointerEventInit = {}): void {
    const box = foglio().getBoundingClientRect();
    const [sx, sy] = toScreen(editor.stage.camera, [x, y]);
    foglio().dispatchEvent(new PointerEvent(tipo, {
      bubbles: true, cancelable: true, composed: true, isPrimary: true, pointerId: 1, pointerType: "mouse",
      button: tipo === "pointermove" ? -1 : 0, buttons: 0, clientX: box.left + sx, clientY: box.top + sy, ...di,
    }));
  }

  async function tasto(key: string): Promise<void> {
    foglio().dispatchEvent(new KeyboardEvent("keydown", { key, code: key, bubbles: true, cancelable: true }));
    await settle();
  }

  /// Un motore che tiene conto dei gesti, e dà un segno a ogni anteprima; niente
  /// segni se il mouse passa e basta.
  function contato(scrive: boolean) {
    const drawing = finto(scrive);
    const gesto = drawing.gesto!;
    const visti: Array<{ phase: string; kinds: string[] }> = [];
    drawing.gesto = ((...args: Parameters<typeof gesto>) => {
      const kinds = args[0].events.map((e) => e.kind);
      visti.push({ phase: args[0].phase, kinds });
      const esito = gesto(...args) as DrawingOutcome;
      if (args[0].phase !== "preview" || kinds.includes("move")) return esito;
      return { ...esito, preview: { shape: null, marquee: null, matrix: null, overlays: [{ kind: "anchor", at: [40, 60], role: "selection", filled: false, size: 7 }] } };
    }) as typeof gesto;
    return { drawing, visti };
  }

  it("Canc e Backspace lasciano aperto il tracciato; Invio lo chiude", async () => {
    const { drawing, visti } = contato(false);
    const { editor, tenuto } = await apri("pen", drawing);
    await clic(editor, 40, 60);
    await clic(editor, 140, 160);
    await tasto("Delete");
    await tasto("Backspace");
    expect(visti.filter((g) => g.phase === "commit")).toEqual([]);
    expect(tenuto[tenuto.length - 1]).toBe(true);
    expect(sessions.text(DOC)).toBe(EMPTY);
    await tasto("Enter");
    expect(visti.filter((g) => g.phase === "commit")).toHaveLength(1);
    expect(sessions.text(DOC)).not.toBe(EMPTY);
  });

  it("Canc va allo strumento che lo prende e il tracciato resta aperto", async () => {
    const { drawing, visti } = contato(false);
    const gesto = drawing.gesto!;
    const tasti: string[] = [];
    drawing.gesto = ((...args: Parameters<typeof gesto>) => {
      for (const i of args[0].inputs ?? []) if (i.kind === "key") tasti.push(`${args[0].phase}:${i.key}`);
      const esito = gesto(...args) as DrawingOutcome;
      return esito.state?.busy === true ? { ...esito, state: { ...esito.state, claims_keys: ["Delete", "Backspace"] } } : esito;
    }) as typeof gesto;
    const { editor, tenuto } = await apri("curvature", drawing);
    await clic(editor, 40, 60);
    await clic(editor, 140, 160);
    await tasto("Delete");
    expect(tasti).toEqual(["preview:Delete"]);
    expect(visti.filter((g) => g.phase === "commit")).toEqual([]);
    expect(tenuto[tenuto.length - 1]).toBe(true);
    expect(segni()).toBeGreaterThan(0);
    await tasto("Enter");
    expect(tasti).toEqual(["preview:Delete", "commit:Enter"]);
    expect(sessions.text(DOC)).not.toBe(EMPTY);
  });

  it("i segni del tracciato aperto tornano quando il mouse passa o esce", async () => {
    const { drawing, visti } = contato(false);
    const { editor } = await apri("pen", drawing);
    await clic(editor, 40, 60);
    expect(segni()).toBeGreaterThan(0);
    // Un passaggio coi segni suoi, poi l'uscita.
    const gesto = drawing.gesto!;
    drawing.gesto = ((...args: Parameters<typeof gesto>) => ({
      ...(gesto(...args) as DrawingOutcome),
      preview: { shape: null, marquee: null, matrix: null, overlays: [{ kind: "anchor", at: [90, 90], role: "selection", filled: false, size: 7 }] },
    })) as typeof gesto;
    punta(editor, "pointermove", 90, 90);
    await settle();
    expect(visti.some((g) => g.kinds.includes("move"))).toBe(true);
    foglio().dispatchEvent(new PointerEvent("pointerleave", { bubbles: false, pointerType: "mouse" }));
    await settle();
    expect(segni()).toBeGreaterThan(0);
  });

  it("sopra un testo che si scrive il passaggio del mouse non chiede niente al motore", async () => {
    const { drawing, visti } = contato(true);
    const { editor } = await apri("type", drawing);
    await clic(editor, 40, 60);
    punta(editor, "pointermove", 90, 90);
    await settle();
    expect(visti.filter((g) => g.kinds.includes("move"))).toEqual([]);
  });

  it("l'Alt+clic della Fusione vale anche se il clic dura più di un fotogramma, e non parte a editor chiuso", async () => {
    const { editor } = await apri("blend", finto(false));
    await clic(editor, 300, 300);
    const chiamate: unknown[][] = [];
    (preso.ctx as EditorContext).clicStrumento = (...args) => { chiamate.push(args); };
    const altClic = async (x: number, y: number): Promise<void> => {
      punta(editor, "pointerdown", x, y, { altKey: true, buttons: 1, pressure: 0.5 });
      await settle();
      punta(editor, "pointerup", x, y, { altKey: true });
    };
    await altClic(40, 60);
    await settle();
    expect(chiamate).toEqual([["blend", { x: expect.closeTo(40, 3), y: expect.closeTo(60, 3) }, true]]);
    await altClic(140, 160);
    owner.close();
    await settle();
    expect(chiamate).toHaveLength(1);
  });

  it("un'opzione scelta mentre il motore si apre gli arriva appena è aperto", async () => {
    const drawing = finto(false);
    const comando = vi.fn(drawing.comando!);
    drawing.comando = comando;
    const { editor } = await apri("pen", drawing);
    motore.spento();
    motore.riapri();
    expect(motore.adesso()).toBe("apertura");
    editor.setEngineOption("pen", "spessore", 3);
    await settle();
    expect(comando.mock.calls.map(([richiesta]) => richiesta.value)).toContainEqual({ strumento: "pen", chiave: "spessore", valore: 3 });
  });

  it("un clic prima che la famiglia del testo sia pronta apre la casella appena arriva", async () => {
    let parti = (): void => {};
    const chiesta = new Promise<void>((resolve) => { parti = resolve; });
    const { editor } = await apri("type", finto(true), async () => {
      await chiesta;
      const sessione = motore.adesso();
      if (sessione === null || sessione === "apertura") return false;
      return (await sessione.comando({ id: DRAWING_COMMAND_FAMILY_PREPARE, selection: [], value: { famiglia: "testo" } })) !== null;
    });
    await clic(editor, 40, 60);
    parti();
    await settle();
    expect(host.querySelector("textarea.draw-scrittura")).not.toBeNull();
  });

  it("una forma del Semplice riprova dopo che la sua famiglia non è arrivata nel Completo", async () => {
    const { drawing, visti } = contato(false);
    // Adesso la famiglia arriva: lo dice il motore a chi la richiede.
    const comando = drawing.comando!;
    drawing.comando = ((...args: Parameters<typeof comando>) => ({ ...(comando(...args) as DrawingOutcome), reading: { stato: "pronta" } })) as typeof comando;
    const { editor } = await apri("polygon", drawing, () => Promise.resolve(false));
    editor.setTool("polygon");
    await settle();
    punta(editor, "pointerdown", 40, 60, { buttons: 1, pressure: 0.5 });
    await settle();
    punta(editor, "pointermove", 140, 160, { buttons: 1, pressure: 0.5 });
    await settle();
    punta(editor, "pointerup", 140, 160);
    await settle();
    expect(visti.filter((g) => g.phase === "commit")).toHaveLength(1);
  });
});
