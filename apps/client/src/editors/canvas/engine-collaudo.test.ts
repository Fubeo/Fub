// @vitest-environment happy-dom
// I difetti della lavagna trovati dal collaudo dell'app (IMP-040…043, 052,
// 053) e dal giro dell'issue #411 (C-05, C-06): il fuoco dopo un pulsante
// della colonna o della riga (e i tasti dello zoom), il fuoco dopo il clic su
// un filo, il doppio clic su una porta, lo spostamento dal corpo di una
// scheda, «Aggiungi testo» che apre in scrittura in un posto libero, la scheda
// nuova lasciata vuota, l'aggancio solo al rilascio e la barra della scelta
// durante lo zoom.
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { CanvasEngine, type CanvasChange } from "./engine";
import { DEFAULT_PREFERENCES, type CanvasPreferences } from "./preferences";
import { canvasCoreReady } from "./wasm/core";
import { setReducedMotionPreference } from "../../theme/reduced-motion";
import { t } from "../../i18n/strings";
import structure from "../../theme/scrittoio/structure.css?raw";

const watched = vi.hoisted(() => ({ appliers: [] as Array<(preferences: CanvasPreferences) => void> }));

vi.mock("./preferences", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./preferences")>()),
  watchPreferences: (apply: (preferences: CanvasPreferences) => void) => {
    watched.appliers.push(apply);
    return () => {
      watched.appliers = watched.appliers.filter((other) => other !== apply);
    };
  },
}));

vi.setConfig({ testTimeout: 30_000 });

beforeAll(async () => {
  await canvasCoreReady();
});

afterEach(() => {
  document.body.replaceChildren();
  setReducedMotionPreference(false);
  watched.appliers = [];
  vi.restoreAllMocks();
});

const BOARD = JSON.stringify({
  nodes: [
    { id: "a", type: "text", x: 0, y: 0, width: 200, height: 100, text: "uno" },
    { id: "b", type: "text", x: 400, y: 0, width: 200, height: 100, text: "due" },
  ],
  edges: [],
});

function pointer(target: EventTarget, type: string, init: PointerEventInit): PointerEvent {
  const event = new PointerEvent(type, {
    bubbles: true, cancelable: true, composed: true, isPrimary: true, pointerType: "mouse", ...init,
  });
  target.dispatchEvent(event);
  return event;
}

function mounted(source: string) {
  const host = document.createElement("div");
  document.body.append(host);
  const changes: CanvasChange[] = [];
  const engine = new CanvasEngine(host, {
    surfaceId: "collaudo",
    formatId: "canvas",
    documentId: "lavagna.canvas",
    onChange: (change) => changes.push(change),
    onSelectionChange: () => {},
  });
  engine.setDoc(source);
  return { engine, host, changes };
}

/** Le impostazioni della lavagna cambiate a lavagna aperta, come le manda un cambio da Impostazioni. */
function setPreferences(change: Partial<CanvasPreferences>): void {
  for (const apply of [...watched.appliers]) apply({ ...DEFAULT_PREFERENCES, ...change });
}

const viewportOf = (host: HTMLElement) => host.querySelector<HTMLElement>(".canvas-viewport")!;
const cardOf = (host: HTMLElement, id: string) => host.querySelector<HTMLElement>(`.canvas-node[data-node="${id}"]`)!;
const handleOf = (host: HTMLElement, id: string) => cardOf(host, id).querySelector<HTMLElement>(".canvas-node-handle")!;
const bodyOf = (host: HTMLElement, id: string) => cardOf(host, id).querySelector<HTMLElement>(".canvas-card-body")!;

function cameraOf(host: HTMLElement): { x: number; y: number; zoom: number } {
  const transform = host.querySelector<HTMLElement>(".canvas-stage")!.style.transform;
  const match = /translate\((-?[\d.e+-]+)px, (-?[\d.e+-]+)px\) scale\(([\d.e+-]+)\)/.exec(transform);
  if (!match) throw new Error(`trasformazione inattesa: ${transform}`);
  return { x: Number(match[1]), y: Number(match[2]), zoom: Number(match[3]) };
}

function screenOf(host: HTMLElement, x: number, y: number): { clientX: number; clientY: number } {
  const camera = cameraOf(host);
  return { clientX: x * camera.zoom + camera.x, clientY: y * camera.zoom + camera.y };
}

/** Il nodo `id` come sta adesso nel documento della lavagna. */
function nodeOf(engine: CanvasEngine, id: string) {
  return JSON.parse(engine.getDoc()).nodes.find((node: { id: string }) => node.id === id) as
    { id: string; x: number; y: number; width: number; height: number; text?: string } | undefined;
}

function key(target: Element | null, init: KeyboardEventInit): void {
  (target ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
}

/** La cattura del puntatore della vista, spiata: happy-dom non la fa, il browser sì. */
function captureOf(host: HTMLElement) {
  const capture = vi.fn();
  Object.defineProperty(viewportOf(host), "setPointerCapture", { value: capture, configurable: true });
  return capture;
}

describe("il fuoco dopo un pulsante della lavagna (IMP-040)", () => {
  it("dopo un clic su un pulsante della colonna, il clic sulla testata di una scheda riporta il fuoco sulla lavagna: Canc la toglie e Ctrl+Z la riporta", async () => {
    const { engine, host, changes } = mounted(BOARD);
    const tool = host.querySelector<HTMLButtonElement>(".canvas-tool")!;
    tool.focus();
    expect(document.activeElement).toBe(tool);
    pointer(handleOf(host, "a"), "pointerdown", { pointerId: 1, button: 0, buttons: 1, ...screenOf(host, 20, 10) });
    pointer(viewportOf(host), "pointerup", { pointerId: 1, button: 0, buttons: 0, ...screenOf(host, 20, 10) });
    expect(engine.selection().nodes).toEqual(["a"]);
    expect(viewportOf(host).contains(document.activeElement)).toBe(true);
    key(document.activeElement, { key: "Delete" });
    expect(changes).toHaveLength(1);
    expect(nodeOf(engine, "a")).toBeUndefined();
    // Tolta la scheda, il fuoco resta sulla lavagna: Ctrl+Z arriva.
    expect(viewportOf(host).contains(document.activeElement)).toBe(true);
    key(document.activeElement, { key: "z", ctrlKey: true });
    await vi.waitFor(() => expect(nodeOf(engine, "a")).toBeDefined());
    engine.destroy();
  });

  it("dopo un pulsante della riga delle opzioni, il clic su un filo o nel vuoto riporta il fuoco sulla vista", () => {
    const { engine, host } = mounted(BOARD);
    const tool = host.querySelector<HTMLButtonElement>(".canvas-tool")!;
    tool.focus();
    const viewport = viewportOf(host);
    pointer(viewport, "pointerdown", { pointerId: 2, button: 0, buttons: 1, ...screenOf(host, 300, 400) });
    pointer(viewport, "pointerup", { pointerId: 2, button: 0, buttons: 0, ...screenOf(host, 300, 400) });
    expect(viewport.contains(document.activeElement)).toBe(true);
    engine.destroy();
  });

  it("dopo il pulsante «−» della riga delle opzioni il fuoco resta sul pulsante, e + − 0 zoomano lo stesso (IMP-040, lo zoom)", async () => {
    const { engine, host } = mounted(BOARD);
    const start = cameraOf(host).zoom;
    const zoomOut = host.querySelector<HTMLButtonElement>('[data-command="canvas.zoom_out"]')!;
    zoomOut.click();
    const out = cameraOf(host).zoom;
    expect(out).toBeLessThan(start);
    zoomOut.focus();
    expect(document.activeElement).toBe(zoomOut);
    key(document.activeElement, { key: "+" });
    expect(cameraOf(host).zoom).toBeCloseTo(start, 6);
    key(document.activeElement, { key: "-" });
    expect(cameraOf(host).zoom).toBeCloseTo(out, 6);
    // Il 100% è un volo: arriva sui fotogrammi, come nella vista.
    key(document.activeElement, { key: "0" });
    await vi.waitFor(() => expect(cameraOf(host).zoom).toBeCloseTo(1, 6));
    expect(document.activeElement).toBe(zoomOut);
    engine.destroy();
  });

  it("in una casella a discesa della barra del filo il segno cerca l'opzione e non zooma; Ctrl++ zooma ancora", () => {
    const { engine, host } = mounted(LINKED);
    const picker = host.querySelector<HTMLSelectElement>('select[data-canvas-field="select-edge"]')!;
    picker.value = "e";
    picker.dispatchEvent(new Event("change", { bubbles: true }));
    const field = host.querySelector<HTMLSelectElement>('[data-canvas-field="edge-fromNode"]')!;
    expect(field).not.toBeNull();
    const before = cameraOf(host).zoom;
    key(field, { key: "+" });
    expect(cameraOf(host).zoom).toBeCloseTo(before, 6);
    key(field, { key: "+", ctrlKey: true });
    expect(cameraOf(host).zoom).toBeGreaterThan(before);
    engine.destroy();
  });
});

/** Due schede unite da un filo: il suo punto di mezzo è (300, 50). */
const LINKED = JSON.stringify({
  nodes: [
    { id: "a", type: "text", x: 0, y: 0, width: 200, height: 100, text: "uno" },
    { id: "b", type: "text", x: 400, y: 0, width: 200, height: 100, text: "due" },
  ],
  edges: [{ id: "e", fromNode: "a", fromSide: "right", toNode: "b", toSide: "left" }],
});

describe("il fuoco dopo il clic su un filo (IMP-052)", () => {
  /**
   * Il fuoco che il browser dà al mouse giù dopo i gestori del pointerdown, se
   * nessuno l'ha annullato: sul bersaglio o sul suo antenato con `tabindex`. Se
   * il bersaglio non sta più nel documento (la tela l'ha rifatto mentre il clic
   * scendeva), il fuoco va su BODY. È quello che WebKitGTK fa, misurato con
   * WebDriver; happy-dom non lo fa da sé.
   */
  function browserFocusAfterPress(press: PointerEvent, target: Element): void {
    if (press.defaultPrevented) return;
    if (!target.isConnected) {
      (document.activeElement as HTMLElement | null)?.blur();
      return;
    }
    target.closest<HTMLElement>("[tabindex]")?.focus({ preventScroll: true });
  }

  it("il clic sulla linea sceglie il filo e il fuoco resta sulla lavagna: Canc lo toglie, Ctrl+Z lo riporta", async () => {
    const { engine, host, changes } = mounted(LINKED);
    host.querySelector<HTMLButtonElement>(".canvas-tool")!.focus();
    const line = host.querySelector<SVGElement>(".canvas-edge-hit")!;
    const at = screenOf(host, 300, 50);
    browserFocusAfterPress(pointer(line, "pointerdown", { pointerId: 1, button: 0, buttons: 1, ...at }), line);
    pointer(viewportOf(host), "pointerup", { pointerId: 1, button: 0, buttons: 0, ...at });
    expect(engine.selection().edges).toEqual(["e"]);
    expect(document.activeElement).toBe(viewportOf(host));
    key(document.activeElement, { key: "Delete" });
    expect(changes).toHaveLength(1);
    expect(JSON.parse(engine.getDoc()).edges).toEqual([]);
    key(document.activeElement, { key: "z", ctrlKey: true });
    await vi.waitFor(() => expect(JSON.parse(engine.getDoc()).edges).toHaveLength(1));
    engine.destroy();
  });
});

describe("il doppio clic su una porta non crea niente (IMP-053)", () => {
  it("il doppio clic sulla porta di una scheda non mette una scheda di testo; nel vuoto della lavagna sì", () => {
    const { engine, host } = mounted(BOARD);
    const port = cardOf(host, "a").querySelector<HTMLElement>('.canvas-port[data-side="left"]')!;
    const on = screenOf(host, 0, 50);
    // Il primo clic sulla porta fa partire un filo, che cattura il puntatore:
    // il doppio clic arriva alla vista, non alla porta (lo misura WebKitGTK).
    // Sotto il puntatore, però, c'è la porta: è lei che il doppio clic trova.
    for (const pointerId of [1, 2]) {
      pointer(port, "pointerdown", { pointerId, button: 0, buttons: 1, ...on });
      pointer(viewportOf(host), "pointerup", { pointerId, button: 0, buttons: 0, ...on });
    }
    const hit = vi.spyOn(document, "elementFromPoint").mockReturnValue(port);
    viewportOf(host).dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, clientX: on.clientX, clientY: on.clientY }));
    hit.mockRestore();
    expect(JSON.parse(engine.getDoc()).nodes).toHaveLength(2);
    expect(host.querySelector(".canvas-text-editor")).toBeNull();
    // Nel vuoto della lavagna il doppio clic mette la scheda, come prima.
    const empty = screenOf(host, 600, 300);
    for (const pointerId of [3, 4]) {
      pointer(viewportOf(host), "pointerdown", { pointerId, button: 0, buttons: 1, ...empty });
      pointer(viewportOf(host), "pointerup", { pointerId, button: 0, buttons: 0, ...empty });
    }
    viewportOf(host).dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, clientX: empty.clientX, clientY: empty.clientY }));
    expect(bornAfter(engine, ["a", "b"])).toHaveLength(1);
    engine.destroy();
  });

  it("un clic su una scheda e poi il doppio clic nel vuoto mettono la scheda lì: conta il punto, non l'ultimo bersaglio", () => {
    const { engine, host } = mounted(BOARD);
    pointer(handleOf(host, "a"), "pointerdown", { pointerId: 1, button: 0, buttons: 1, ...screenOf(host, 20, 10) });
    pointer(viewportOf(host), "pointerup", { pointerId: 1, button: 0, buttons: 0, ...screenOf(host, 20, 10) });
    const empty = screenOf(host, 600, 300);
    viewportOf(host).dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, clientX: empty.clientX, clientY: empty.clientY }));
    expect(bornAfter(engine, ["a", "b"])).toHaveLength(1);
    engine.destroy();
  });

  it("il doppio clic su un filo non mette niente: il filo non è il vuoto, come per il doppio tocco", () => {
    const { engine, host } = mounted(LINKED);
    const on = screenOf(host, 300, 50);
    // Ogni clic sceglie il filo, e la scelta rifà i fili: il bersaglio si cerca a ogni clic.
    for (const pointerId of [1, 2]) {
      pointer(host.querySelector<SVGElement>(".canvas-edge-hit")!, "pointerdown", { pointerId, button: 0, buttons: 1, ...on });
      pointer(viewportOf(host), "pointerup", { pointerId, button: 0, buttons: 0, ...on });
    }
    host.querySelector<SVGElement>(".canvas-edge-hit")!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, clientX: on.clientX, clientY: on.clientY }));
    expect(JSON.parse(engine.getDoc()).nodes).toHaveLength(2);
    expect(host.querySelector(".canvas-text-editor")).toBeNull();
    engine.destroy();
  });
});

describe("il doppio clic a ogni zoom, e le lettere che non trovano un campo (IMP-714)", () => {
  const zoomOut = (engine: CanvasEngine, below: number, host: HTMLElement): void => {
    const command = engine.commands().find((one) => one.id === "canvas.zoom_out")!;
    for (let step = 0; step < 40 && cameraOf(host).zoom >= below; step++) command.run();
    expect(cameraOf(host).zoom).toBeLessThan(below);
  };

  for (const [level, below] of [["da lontano", 0.3], ["a blocchi", 0.14]] as const) {
    it(`${level} il doppio clic nel vuoto apre la scheda nuova com'è da vicino, col fuoco nel campo`, () => {
      const { engine, host } = mounted(BOARD);
      zoomOut(engine, below, host);
      // Le schede di adesso sono da lontano: il corpo è nascosto.
      expect(cardOf(host, "a").dataset.cardDetail).toBeDefined();
      const empty = screenOf(host, 0, 600);
      viewportOf(host).dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, clientX: empty.clientX, clientY: empty.clientY }));
      const [born] = bornAfter(engine, ["a", "b"]);
      expect(born).toBeDefined();
      const article = cardOf(host, born!.id);
      // La scheda che si scrive non ha il livello di lontano, e il suo corpo
      // non è nascosto dalla struttura: il fuoco è nel campo, non sulla vista.
      expect(article.dataset.cardDetail).toBeUndefined();
      expect(hiddenByStructure(bodyOf(host, born!.id))).toBe(false);
      expect(article.contains(document.activeElement)).toBe(true);
      // Le lettere vanno nel campo: lo strumento resta la Selezione.
      key(document.activeElement, { key: "c" });
      expect(viewportOf(host).dataset.tool).toBe("select");
      // Chiuso il campo, la scheda torna come le altre.
      key(document.activeElement, { key: "Escape" });
      engine.destroy();
    });
  }

  it("in sola lettura le lettere dopo il doppio clic su una scheda di testo non cambiano strumento", () => {
    const { engine, host } = mounted(BOARD);
    engine.setReadOnly(true);
    cardOf(host, "a").dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true }));
    key(viewportOf(host), { key: "h" });
    expect(viewportOf(host).dataset.tool).toBe("select");
    expect(host.querySelector(".canvas-intake-error")?.textContent).toBe(t("canvas.typed_nowhere"));
    engine.destroy();
  });

  it("dopo un doppio clic su un filo le lettere non cambiano strumento e la barra lo dice; un clic nuovo le rende tasti", () => {
    const { engine, host } = mounted(LINKED);
    const on = screenOf(host, 300, 50);
    for (const pointerId of [1, 2]) {
      pointer(host.querySelector<SVGElement>(".canvas-edge-hit")!, "pointerdown", { pointerId, button: 0, buttons: 1, ...on });
      pointer(viewportOf(host), "pointerup", { pointerId, button: 0, buttons: 0, ...on });
    }
    host.querySelector<SVGElement>(".canvas-edge-hit")!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, clientX: on.clientX, clientY: on.clientY }));
    for (const letter of ["c", "i", "a", "o", "e"]) key(viewportOf(host), { key: letter });
    expect(viewportOf(host).dataset.tool).toBe("select");
    expect(host.querySelector(".canvas-intake-error")?.textContent).toBe(t("canvas.typed_nowhere"));
    // Canc non è una lettera: toglie il filo scelto, come sempre.
    key(viewportOf(host), { key: "Delete" });
    expect(JSON.parse(engine.getDoc()).edges).toEqual([]);
    // Un clic nuovo nel vuoto: «c» torna a scegliere Collega.
    const empty = screenOf(host, 600, 400);
    pointer(viewportOf(host), "pointerdown", { pointerId: 3, button: 0, buttons: 1, ...empty });
    pointer(viewportOf(host), "pointerup", { pointerId: 3, button: 0, buttons: 0, ...empty });
    key(viewportOf(host), { key: "c" });
    expect(viewportOf(host).dataset.tool).toBe("connect");
    engine.destroy();
  });
});

describe("lo spostamento dal corpo di una scheda (IMP-041)", () => {
  it("trascinare dal corpo di una scheda di testo la sposta, in un passo, e il clic che segue non entra a scrivere", () => {
    const { engine, host, changes } = mounted(BOARD);
    const body = bodyOf(host, "a");
    pointer(body, "pointerdown", { pointerId: 1, button: 0, buttons: 1, ...screenOf(host, 100, 60) });
    pointer(viewportOf(host), "pointermove", { pointerId: 1, buttons: 1, ...screenOf(host, 20, 20), altKey: true });
    pointer(viewportOf(host), "pointerup", { pointerId: 1, button: 0, buttons: 0, ...screenOf(host, 20, 20), altKey: true });
    body.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }));
    expect(changes).toHaveLength(1);
    expect(nodeOf(engine, "a")).toMatchObject({ x: -80, y: -40 });
    expect(host.querySelector(".canvas-text-editor")).toBeNull();
    engine.destroy();
  });

  it("un clic fermo sul corpo sceglie e basta: il documento non cambia", () => {
    const { engine, host, changes } = mounted(BOARD);
    const body = bodyOf(host, "b");
    pointer(body, "pointerdown", { pointerId: 1, button: 0, buttons: 1, ...screenOf(host, 500, 60) });
    pointer(viewportOf(host), "pointermove", { pointerId: 1, buttons: 1, ...screenOf(host, 501, 61) });
    pointer(viewportOf(host), "pointerup", { pointerId: 1, button: 0, buttons: 0, ...screenOf(host, 501, 61) });
    expect(engine.selection().nodes).toEqual(["b"]);
    expect(changes).toEqual([]);
    engine.destroy();
  });

  it("in sola lettura il corpo sceglie e non sposta", () => {
    const { engine, host, changes } = mounted(BOARD);
    engine.setReadOnly(true);
    pointer(bodyOf(host, "a"), "pointerdown", { pointerId: 1, button: 0, buttons: 1, ...screenOf(host, 100, 60) });
    pointer(viewportOf(host), "pointermove", { pointerId: 1, buttons: 1, ...screenOf(host, 20, 20) });
    pointer(viewportOf(host), "pointerup", { pointerId: 1, button: 0, buttons: 0, ...screenOf(host, 20, 20) });
    expect(changes).toEqual([]);
    expect(engine.selection().nodes).toEqual(["a"]);
    engine.destroy();
  });

});

describe("il corpo prende il puntatore solo oltre 3 px (IMP-053, il doppio clic sul corpo)", () => {
  it("un clic fermo sul corpo non prende il puntatore; il trascinamento sì, oltre 3 px", () => {
    const { engine, host } = mounted(BOARD);
    const capture = captureOf(host);
    const body = bodyOf(host, "a");
    pointer(body, "pointerdown", { pointerId: 1, button: 0, buttons: 1, ...screenOf(host, 100, 60) });
    pointer(body, "pointermove", { pointerId: 1, buttons: 1, ...screenOf(host, 102, 60) });
    expect(capture).not.toHaveBeenCalled();
    pointer(body, "pointermove", { pointerId: 1, buttons: 1, ...screenOf(host, 110, 60) });
    expect(capture).toHaveBeenCalledWith(1);
    pointer(viewportOf(host), "pointerup", { pointerId: 1, button: 0, buttons: 0, ...screenOf(host, 110, 60) });
    engine.destroy();
  });

  it("il doppio clic sul corpo di una scheda di testo la mette in modifica, senza crearne un'altra", () => {
    const { engine, host } = mounted(BOARD);
    const capture = captureOf(host);
    const body = bodyOf(host, "a");
    const at = screenOf(host, 100, 60);
    // Il browser manda i clic e il doppio clic a chi ha il puntatore: al corpo se non l'ha preso, alla vista se sì.
    const aim = (): HTMLElement => (capture.mock.calls.length > 0 ? viewportOf(host) : body);
    for (const pointerId of [1, 2]) {
      pointer(body, "pointerdown", { pointerId, button: 0, buttons: 1, ...at });
      pointer(aim(), "pointerup", { pointerId, button: 0, buttons: 0, ...at });
      aim().dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, clientX: at.clientX, clientY: at.clientY }));
    }
    // Sotto il puntatore c'è il corpo della scheda: è lui che il doppio clic trova.
    const under = vi.spyOn(document, "elementFromPoint").mockReturnValue(body);
    aim().dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, clientX: at.clientX, clientY: at.clientY }));
    under.mockRestore();
    expect(bornAfter(engine, ["a", "b"])).toEqual([]);
    // In modifica: il campo semplice, o l'editor Live che la scheda di testo monta nel browser, col fuoco dentro la scheda.
    expect(cardOf(host, "a").querySelector(".canvas-text-editor, .cm-editor")).not.toBeNull();
    expect(cardOf(host, "a").contains(document.activeElement)).toBe(true);
    engine.destroy();
  });

  it("un trascinamento di 2 px non sposta la scheda: il documento non cambia", () => {
    const { engine, host, changes } = mounted(BOARD);
    pointer(bodyOf(host, "a"), "pointerdown", { pointerId: 1, button: 0, buttons: 1, ...screenOf(host, 100, 60) });
    pointer(viewportOf(host), "pointermove", { pointerId: 1, buttons: 1, ...screenOf(host, 102, 60) });
    pointer(viewportOf(host), "pointerup", { pointerId: 1, button: 0, buttons: 0, ...screenOf(host, 102, 60) });
    expect(changes).toEqual([]);
    expect(nodeOf(engine, "a")).toMatchObject({ x: 0, y: 0 });
    engine.destroy();
  });

  it("un trascinamento di 10 px sposta la scheda", () => {
    const { engine, host, changes } = mounted(BOARD);
    pointer(bodyOf(host, "a"), "pointerdown", { pointerId: 1, button: 0, buttons: 1, ...screenOf(host, 100, 60) });
    pointer(viewportOf(host), "pointermove", { pointerId: 1, buttons: 1, ...screenOf(host, 110, 60) });
    pointer(viewportOf(host), "pointerup", { pointerId: 1, button: 0, buttons: 0, ...screenOf(host, 110, 60) });
    expect(changes).toHaveLength(1);
    expect(nodeOf(engine, "a")!.x).not.toBe(0);
    engine.destroy();
  });
});

// Una scheda sola: la vista si apre centrata su di lei.
const ONE = JSON.stringify({
  nodes: [{ id: "c", type: "text", x: 0, y: 0, width: 320, height: 160, text: "centro" }],
  edges: [],
});

function overlaps(a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** Le schede nate dopo `before`, come stanno nel documento. */
function bornAfter(engine: CanvasEngine, before: readonly string[]) {
  return (JSON.parse(engine.getDoc()).nodes as Array<{ id: string; x: number; y: number; width: number; height: number; text?: string }>)
    .filter((node) => !before.includes(node.id));
}

const undoOf = (engine: CanvasEngine) => engine.commands().find((command) => command.id === "canvas.undo")!;

describe("«Aggiungi testo» apre la scheda in scrittura, in un posto libero (IMP-042)", () => {
  it("dalla barra dei comandi la scheda nasce accanto a quella al centro, senza coprirla, col fuoco nel testo", () => {
    const { engine, host } = mounted(ONE);
    host.querySelector<HTMLButtonElement>('[data-canvas-action="add-text"]')!.click();
    const born = bornAfter(engine, ["c"]);
    expect(born).toHaveLength(1);
    expect(overlaps(born[0]!, nodeOf(engine, "c")!)).toBe(false);
    const editor = host.querySelector<HTMLTextAreaElement>(".canvas-text-editor");
    expect(editor).not.toBeNull();
    expect(document.activeElement).toBe(editor);
    expect(cardOf(host, born[0]!.id).contains(editor)).toBe(true);
    engine.destroy();
  });

  it("dal comando (la ricerca, il menu) fa lo stesso", () => {
    const { engine, host } = mounted(ONE);
    engine.commands().find((command) => command.id === "canvas.add.text")!.run();
    const born = bornAfter(engine, ["c"]);
    expect(born).toHaveLength(1);
    expect(overlaps(born[0]!, nodeOf(engine, "c")!)).toBe(false);
    expect(document.activeElement).toBe(host.querySelector(".canvas-text-editor"));
    engine.destroy();
  });
});

describe("«Aggiungi qui › Testo» del tasto destro", () => {
  it("la scheda nasce dove dice il menu, in scrittura: il menu non le toglie il fuoco", () => {
    const { engine, host } = mounted(ONE);
    const pointing = vi.spyOn(document, "elementFromPoint").mockReturnValue(viewportOf(host));
    const at = screenOf(host, 1000, 1000);
    const menu = engine.contextMenu({ x: at.clientX, y: at.clientY })!;
    pointing.mockRestore();
    const add = (menu.context as ReadonlyArray<{ id?: string; items?: ReadonlyArray<{ id?: string; run?: () => void }> }>)
      .find((item) => item.id === "canvas.add")!;
    add.items!.find((item) => item.id === "canvas.add.text")!.run!();
    const born = bornAfter(engine, ["c"]);
    expect(born).toHaveLength(1);
    expect(born[0]).toMatchObject({ x: 1000, y: 1000 });
    expect(document.activeElement).toBe(host.querySelector(".canvas-text-editor"));
    engine.destroy();
  });
});

describe("la scheda del doppio clic non copre quelle accanto (IMP-3808)", () => {
  it("il doppio clic nel vuoto vicino a una scheda la mette al posto libero più vicino, non sopra", () => {
    const { engine, host } = mounted(ONE);
    // Il vuoto a sinistra della scheda: una scheda nuova di 320×160 con
    // l'angolo lì coprirebbe metà di «centro».
    const near = screenOf(host, -200, 80);
    viewportOf(host).dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, clientX: near.clientX, clientY: near.clientY }));
    const born = bornAfter(engine, ["c"]);
    expect(born).toHaveLength(1);
    expect(overlaps(born[0]!, nodeOf(engine, "c")!)).toBe(false);
    expect(document.activeElement).toBe(host.querySelector(".canvas-text-editor"));
    engine.destroy();
  });

  it("un altro doppio clic nello stesso punto non mette la seconda scheda sopra la prima", () => {
    const { engine, host } = mounted(ONE);
    const far = screenOf(host, 1000, 1000);
    for (let i = 0; i < 2; i++) {
      viewportOf(host).dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, clientX: far.clientX, clientY: far.clientY }));
      const editor = host.querySelector<HTMLTextAreaElement>(".canvas-text-editor")!;
      editor.value = `idea ${i}`;
      editor.dispatchEvent(new Event("input", { bubbles: true }));
      editor.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    }
    const born = bornAfter(engine, ["c"]);
    expect(born).toHaveLength(2);
    // La prima attorno al punto del clic, nel vuoto (UX-616); la seconda accanto.
    expect(born[0]).toMatchObject({ x: 840, y: 920 });
    expect(overlaps(born[0]!, born[1]!)).toBe(false);
    engine.destroy();
  });
});

describe("il doppio clic nel vuoto mette la scheda attorno al punto, come Obsidian (UX-616)", () => {
  /** Il doppio clic del mouse nel vuoto, nel punto `x`, `y` della lavagna. */
  function doubleClickAt(host: HTMLElement, x: number, y: number): void {
    const at = screenOf(host, x, y);
    viewportOf(host).dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, clientX: at.clientX, clientY: at.clientY }));
  }

  it("la scheda nuova ha il centro nel punto del clic, già in scrittura", () => {
    const { engine, host } = mounted(ONE);
    doubleClickAt(host, 1000, 1000);
    const born = bornAfter(engine, ["c"]);
    expect(born).toHaveLength(1);
    expect(born[0]).toMatchObject({ width: 320, height: 160 });
    expect(born[0]!.x + born[0]!.width / 2).toBe(1000);
    expect(born[0]!.y + born[0]!.height / 2).toBe(1000);
    expect(document.activeElement).toBe(host.querySelector(".canvas-text-editor"));
    engine.destroy();
  });

  it("i passi del collaudo: il punto del doppio clic dopo, più in basso a destra, resta vuoto e fa un'altra scheda", () => {
    const { engine, host } = mounted(ONE);
    // Le distanze della sonda del collaudo, fra il primo e il secondo doppio clic.
    const first = { x: 1000, y: 1000 };
    const next = { x: first.x + 220, y: first.y + 140 };
    doubleClickAt(host, first.x, first.y);
    const field = host.querySelector<HTMLTextAreaElement>(".canvas-text-editor")!;
    field.value = "Newsletter 47";
    field.dispatchEvent(new Event("input", { bubbles: true }));
    key(field, { key: "Escape" });
    const card = bornAfter(engine, ["c"])[0]!;
    const covers = (point: { x: number; y: number }) =>
      point.x >= card.x && point.x <= card.x + card.width && point.y >= card.y && point.y <= card.y + card.height;
    // Con l'angolo nel punto del clic la scheda copriva il punto dopo, e il
    // secondo testo finiva nella prima scheda.
    expect(covers(first)).toBe(true);
    expect(covers(next)).toBe(false);
    doubleClickAt(host, next.x, next.y);
    const second = host.querySelector<HTMLTextAreaElement>(".canvas-text-editor")!;
    second.value = "Newsletter 48";
    second.dispatchEvent(new Event("input", { bubbles: true }));
    key(second, { key: "Escape" });
    const born = bornAfter(engine, ["c"]);
    expect(born.map((node) => node.text)).toEqual(["Newsletter 47", "Newsletter 48"]);
    expect(overlaps(born[0]!, born[1]!)).toBe(false);
    engine.destroy();
  });

  it("vicino al bordo della vista la scheda rientra tutta, invece di uscire a metà", () => {
    const { engine, host } = mounted(ONE);
    viewportOf(host).getBoundingClientRect = () =>
      ({ left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600, x: 0, y: 0 }) as DOMRect;
    // L'angolo in alto a sinistra della vista, in unità della lavagna.
    const camera = cameraOf(host);
    const corner = { x: -camera.x / camera.zoom, y: -camera.y / camera.zoom };
    // Col centro nel punto, metà scheda finirebbe a sinistra e sopra la vista.
    doubleClickAt(host, corner.x + 20, corner.y + 20);
    const born = bornAfter(engine, ["c"]);
    expect(born).toHaveLength(1);
    expect(born[0]!.x).toBeGreaterThanOrEqual(corner.x + 16);
    expect(born[0]!.y).toBeGreaterThanOrEqual(corner.y + 16);
    expect(born[0]!.x + born[0]!.width).toBeLessThanOrEqual(corner.x + 800 / camera.zoom);
    engine.destroy();
  });
});

describe("«Aggiungi gruppo» abbraccia le schede scelte (UX-6302)", () => {
  /** I gruppi della lavagna, come stanno nel documento. */
  function groupsOf(engine: CanvasEngine) {
    return (JSON.parse(engine.getDoc()).nodes as Array<{ id: string; type: string; x: number; y: number; width: number; height: number }>)
      .filter((node) => node.type === "group");
  }

  it("con una scheda scelta il gruppo le sta attorno con 24 di margine, non copre la vicina, ed è scelto lui", () => {
    const { engine, host } = mounted(BOARD);
    pointer(handleOf(host, "a"), "pointerdown", { pointerId: 1, button: 0, buttons: 1, ...screenOf(host, 20, 10) });
    pointer(viewportOf(host), "pointerup", { pointerId: 1, button: 0, buttons: 0, ...screenOf(host, 20, 10) });
    expect(engine.selection().nodes).toEqual(["a"]);
    host.querySelector<HTMLButtonElement>('[data-canvas-action="add-group"]')!.click();
    const groups = groupsOf(engine);
    expect(groups).toHaveLength(1);
    // 24 per lato attorno a 200×100, con l'altezza agganciata alla griglia di 8.
    expect(groups[0]).toMatchObject({ x: -24, y: -24, width: 248, height: 152 });
    expect(overlaps(groups[0]!, nodeOf(engine, "b")!)).toBe(false);
    expect(engine.selection().nodes).toEqual([groups[0]!.id]);
    // Un passo solo: un annulla toglie il gruppo.
    engine.undo();
    expect(groupsOf(engine)).toEqual([]);
    engine.destroy();
  });

  it("senza scelta il gruppo vuoto nasce in un posto libero, non sopra la scheda al centro della vista", () => {
    const { engine, host } = mounted(ONE);
    expect(engine.selection().nodes).toEqual([]);
    host.querySelector<HTMLButtonElement>('[data-canvas-action="add-group"]')!.click();
    const groups = groupsOf(engine);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ width: 480, height: 320 });
    expect(overlaps(groups[0]!, nodeOf(engine, "c")!)).toBe(false);
    engine.destroy();
  });
});

describe("la scheda nuova lasciata vuota se ne va (IMP-043)", () => {
  it("«Aggiungi testo» e poi Esc senza scrivere: la scheda non resta, il testo torna quello di prima e non resta niente da annullare", () => {
    const { engine, host } = mounted(ONE);
    const before = engine.getDoc();
    host.querySelector<HTMLButtonElement>('[data-canvas-action="add-text"]')!.click();
    expect(bornAfter(engine, ["c"])).toHaveLength(1);
    key(host.querySelector(".canvas-text-editor"), { key: "Escape" });
    expect(bornAfter(engine, ["c"])).toEqual([]);
    expect(engine.getDoc()).toBe(before);
    expect(undoOf(engine).disabled()).not.toBeNull();
    engine.destroy();
  });

  it("con del testo scritto la scheda resta, e un annulla la toglie", async () => {
    const { engine, host } = mounted(ONE);
    host.querySelector<HTMLButtonElement>('[data-canvas-action="add-text"]')!.click();
    const field = host.querySelector<HTMLTextAreaElement>(".canvas-text-editor")!;
    field.value = "prova A";
    field.dispatchEvent(new Event("input", { bubbles: true }));
    key(field, { key: "Escape" });
    const born = bornAfter(engine, ["c"]);
    expect(born).toHaveLength(1);
    expect(born[0]!.text).toBe("prova A");
    expect(undoOf(engine).disabled()).toBeNull();
    engine.destroy();
  });
});

describe("Ctrl+Z e Ctrl+Y dopo un clic su un pulsante della lavagna (IMP-6300)", () => {
  /** La scheda `id` scelta col clic sulla sua testata e tolta con Canc, come nel collaudo. */
  function removeWithDelete(host: HTMLElement, id: string, x: number): void {
    pointer(handleOf(host, id), "pointerdown", { pointerId: 1, button: 0, buttons: 1, ...screenOf(host, x, 10) });
    pointer(viewportOf(host), "pointerup", { pointerId: 1, button: 0, buttons: 0, ...screenOf(host, x, 10) });
    key(document.activeElement, { key: "Delete" });
  }

  /** Il clic del mouse su un pulsante: il fuoco ci va, poi il `click`. */
  function clickButton(button: HTMLElement): void {
    button.focus();
    button.click();
    expect(document.activeElement).toBe(button);
  }

  it("dopo il clic su «Selezione» della colonna, Ctrl+Z riporta la scheda tolta e Ctrl+Y la toglie di nuovo", async () => {
    const { engine, host } = mounted(BOARD);
    removeWithDelete(host, "a", 20);
    expect(nodeOf(engine, "a")).toBeUndefined();
    const select = host.querySelector<HTMLButtonElement>('.canvas-rail [data-slot="select"]')!;
    expect(select).not.toBeNull();
    clickButton(select);
    const undo = new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true });
    select.dispatchEvent(undo);
    expect(undo.defaultPrevented).toBe(true);
    await vi.waitFor(() => expect(nodeOf(engine, "a")).toBeDefined());
    key(document.activeElement, { key: "y", ctrlKey: true });
    await vi.waitFor(() => expect(nodeOf(engine, "a")).toBeUndefined());
    key(document.activeElement, { key: "z", ctrlKey: true, shiftKey: false });
    await vi.waitFor(() => expect(nodeOf(engine, "a")).toBeDefined());
    engine.destroy();
  });

  it("dopo un pulsante della riga delle opzioni Ctrl+Z annulla lo stesso", async () => {
    const { engine, host } = mounted(BOARD);
    removeWithDelete(host, "b", 420);
    const zoomOut = host.querySelector<HTMLButtonElement>('[data-command="canvas.zoom_out"]')!;
    clickButton(zoomOut);
    key(document.activeElement, { key: "z", ctrlKey: true });
    await vi.waitFor(() => expect(nodeOf(engine, "b")).toBeDefined());
    engine.destroy();
  });

  it("in un campo di testo fuori dalla vista (la ricerca) Ctrl+Z resta al campo: la lavagna non annulla", async () => {
    const { engine, host } = mounted(BOARD);
    removeWithDelete(host, "a", 20);
    expect(engine.find()).toBe(true);
    const field = host.querySelector<HTMLInputElement>(".canvas-find input")!;
    expect(field).not.toBeNull();
    expect(viewportOf(host).contains(field)).toBe(false);
    const undo = new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true });
    field.dispatchEvent(undo);
    expect(undo.defaultPrevented).toBe(false);
    await new Promise((done) => setTimeout(done, 20));
    expect(nodeOf(engine, "a")).toBeUndefined();
    engine.destroy();
  });
});

describe("il menu della scheda dalla tastiera (IMP-6301)", () => {
  /** I `contextmenu` che arrivano al riquadro, come li legge il pannello del documento. */
  function menusOf(host: HTMLElement): MouseEvent[] {
    const seen: MouseEvent[] = [];
    host.addEventListener("contextmenu", (event) => seen.push(event));
    return seen;
  }

  /** Il pannello legge un `contextmenu` senza tasto destro o senza punto come nato dalla tastiera (`fromKeyboard`). */
  const byKeyboard = (event: MouseEvent) => event.button !== 2 || (event.clientX === 0 && event.clientY === 0);

  for (const [name, init] of [
    ["Maiusc+F10", { key: "F10", shiftKey: true }],
    ["il tasto Menu", { key: "ContextMenu" }],
  ] as const) {
    it(`con una scheda scelta, ${name} apre il suo menu accanto a lei, una volta sola`, () => {
      const { engine, host } = mounted(BOARD);
      const seen = menusOf(host);
      pointer(handleOf(host, "a"), "pointerdown", { pointerId: 1, button: 0, buttons: 1, ...screenOf(host, 20, 10) });
      pointer(viewportOf(host), "pointerup", { pointerId: 1, button: 0, buttons: 0, ...screenOf(host, 20, 10) });
      expect(engine.selection().nodes).toEqual(["a"]);
      const press = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
      document.activeElement!.dispatchEvent(press);
      // Il tasto è preso: il sistema non manda un secondo menu.
      expect(press.defaultPrevented).toBe(true);
      expect(seen).toHaveLength(1);
      expect(byKeyboard(seen[0]!)).toBe(true);
      expect(seen[0]!.shiftKey).toBe(false);
      // Dalla tastiera il menu è quello della scelta, accanto alla scheda.
      const menu = engine.contextMenu(null)!;
      expect(menu.target).toMatchObject({ kind: "node", ref: "a" });
      expect(menu.at).toBeDefined();
      expect(engine.selection().nodes).toEqual(["a"]);
      // Un `contextmenu` del sistema subito dopo, per lo stesso tasto, non ne apre un altro.
      const echo = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 5, clientY: 5 });
      viewportOf(host).dispatchEvent(echo);
      expect(seen).toHaveLength(1);
      engine.destroy();
    });
  }

  it("mentre si scrive in una scheda Maiusc+F10 resta al campo", () => {
    const { engine, host } = mounted(ONE);
    const seen = menusOf(host);
    host.querySelector<HTMLButtonElement>('[data-canvas-action="add-text"]')!.click();
    const field = host.querySelector<HTMLTextAreaElement>(".canvas-text-editor")!;
    const press = new KeyboardEvent("keydown", { key: "F10", shiftKey: true, bubbles: true, cancelable: true });
    field.dispatchEvent(press);
    expect(press.defaultPrevented).toBe(false);
    expect(seen).toHaveLength(0);
    engine.destroy();
  });
});

describe("i tasti della shell mentre si scrive in una scheda di testo (dubbia del collaudo)", () => {
  it("Ctrl+W sale alla shell, che chiude la linguetta come fuori dalla scrittura; la tela non ne fa un suo comando", () => {
    const { engine, host, changes } = mounted(ONE);
    host.querySelector<HTMLButtonElement>('[data-canvas-action="add-text"]')!.click();
    const field = host.querySelector<HTMLTextAreaElement>(".canvas-text-editor")!;
    const reached: string[] = [];
    const listen = (event: KeyboardEvent) => reached.push(`${event.ctrlKey ? "Ctrl+" : ""}${event.key}`);
    document.addEventListener("keydown", listen);
    try {
      const count = changes.length;
      key(field, { key: "w", ctrlKey: true });
      // Ctrl+D fuori dal campo duplica la scelta: dentro sale alla shell, e la tela non duplica.
      key(field, { key: "d", ctrlKey: true });
      // I tasti che scrivono restano al campo.
      key(field, { key: "z", ctrlKey: true });
      key(field, { key: "a", ctrlKey: true });
      key(field, { key: "q" });
      expect(reached).toEqual(["Ctrl+w", "Ctrl+d"]);
      expect(changes.length).toBe(count);
      expect(host.querySelector(".canvas-text-editor")).toBe(field);
    } finally {
      document.removeEventListener("keydown", listen);
    }
    engine.destroy();
  });
});

/** Le regole di `structure.css` fuori dalle `@container` (happy-dom non applica il foglio: la prova confronta i selettori veri). */
function structureRules(): Array<{ selector: string; body: string }> {
  const flat = structure.replace(/\/\*[\s\S]*?\*\//g, "").replace(/@container[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "");
  return [...flat.matchAll(/([^{}@]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({ selector: selector!.trim(), body: body! }));
}

/** `el` ha una regola della struttura che lo nasconde (`display: none`). */
function hiddenByStructure(el: Element): boolean {
  return structureRules().some(({ selector, body }) => /display\s*:\s*none/.test(body)
    && selector.split(",").some((one) => {
      try {
        return el.matches(one.trim());
      } catch {
        return false;
      }
    }));
}

describe("il nome del gruppo una volta sola (#411 C-04)", () => {
  const GROUPS = JSON.stringify({
    nodes: [
      { id: "g", type: "group", x: 0, y: 0, width: 400, height: 300, label: "Media e varianza" },
      { id: "h", type: "group", x: 60, y: -8, width: 400, height: 300 },
      { id: "t", type: "text", x: 600, y: 0, width: 200, height: 100, text: "testo" },
    ],
    edges: [],
  });

  it("da vicino il gruppo mostra solo l'etichetta nella cornice: la testata non ripete il nome", () => {
    const { engine, host } = mounted(GROUPS);
    for (const id of ["g", "h"]) {
      const card = cardOf(host, id);
      const title = card.querySelector(".canvas-node-handle > .canvas-node-title")!;
      const label = card.querySelector(".canvas-group-label")!;
      expect(hiddenByStructure(title), `${id}: il titolo della testata`).toBe(true);
      expect(hiddenByStructure(label), `${id}: l'etichetta`).toBe(false);
      // Il nome grande da lontano non si vede da vicino: c'è solo col livello lontano.
      expect(hiddenByStructure(card.querySelector(".canvas-node-far")!)).toBe(true);
    }
    expect(cardOf(host, "g").querySelector(".canvas-group-label")!.textContent).toBe("Media e varianza");
    expect(cardOf(host, "g").querySelector(".canvas-node-far")!.textContent).toBe("Media e varianza");
    // Le altre schede tengono il loro titolo.
    expect(hiddenByStructure(cardOf(host, "t").querySelector(".canvas-node-title")!)).toBe(false);
    engine.destroy();
  });

  it("il gruppo si sposta trascinando la sua etichetta", () => {
    const { engine, host, changes } = mounted(GROUPS);
    const label = cardOf(host, "g").querySelector<HTMLElement>(".canvas-group-label")!;
    pointer(label, "pointerdown", { pointerId: 1, button: 0, buttons: 1, ...screenOf(host, 20, 20) });
    pointer(viewportOf(host), "pointermove", { pointerId: 1, buttons: 1, ...screenOf(host, -20, 20), altKey: true });
    pointer(viewportOf(host), "pointerup", { pointerId: 1, button: 0, buttons: 0, ...screenOf(host, -20, 20), altKey: true });
    expect(changes).toHaveLength(1);
    expect(nodeOf(engine, "g")).toMatchObject({ x: -40, y: 0 });
    engine.destroy();
  });
});

describe("«File mancante» dentro la scheda piccola (IMP-045)", () => {
  it("ciò che non ci sta esce in basso, mai in alto, e la scheda piccola stringe su una riga", () => {
    const missing = structureRules().find(({ selector }) => selector === ".canvas-card-missing")!;
    expect(missing.body).toMatch(/justify-content:\s*safe center/);
    expect(missing.body).toMatch(/overflow:\s*hidden/);
    expect(missing.body).toMatch(/container-type:\s*size/);
    expect(structure).toMatch(/@container \(max-height: 120px\) \{\s*\.canvas-card-missing > \.canvas-media-placeholder \{[^}]*white-space: nowrap/);
  });
});

describe("l'aggancio solo al rilascio (#411 C-05)", () => {
  /** La posizione che la scheda `id` mostra adesso (la sua trasformazione), anche a gesto in corso. */
  function shownAt(host: HTMLElement, id: string): { x: number; y: number } {
    const match = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(cardOf(host, id).style.transform);
    if (!match) throw new Error(`trasformazione inattesa: ${cardOf(host, id).style.transform}`);
    return { x: Number(match[1]), y: Number(match[2]) };
  }

  /** Trascina la testata di `a` di (dx, dy) unità; `release` falso lascia il gesto aperto. */
  function dragA(host: HTMLElement, dx: number, dy: number, options: { altMove?: boolean; altUp?: boolean; release?: boolean } = {}) {
    pointer(handleOf(host, "a"), "pointerdown", { pointerId: 1, button: 0, buttons: 1, ...screenOf(host, 20, 10) });
    pointer(viewportOf(host), "pointermove", { pointerId: 1, buttons: 1, ...screenOf(host, 20 + dx, 10 + dy), altKey: options.altMove ?? false });
    if (options.release === false) return;
    pointer(viewportOf(host), "pointerup", { pointerId: 1, button: 0, buttons: 0, ...screenOf(host, 20 + dx, 10 + dy), altKey: options.altUp ?? false });
  }

  it("mentre la trascini la scheda segue il puntatore 1:1 con le guide; lasciata, si aggancia alla guida e alla griglia scivolando", () => {
    const { engine, host, changes } = mounted(BOARD);
    const animate = vi.fn();
    (cardOf(host, "a") as HTMLElement & { animate: unknown }).animate = animate;
    dragA(host, 13, 4, { release: false });
    // Sotto la mano niente salti: 13 e 4, non 16 e 0.
    expect(shownAt(host, "a")).toEqual({ x: 13, y: 4 });
    // La guida del bordo in alto di «b» si vede già.
    expect(host.querySelector(".canvas-guides")).not.toBeNull();
    expect(changes).toHaveLength(0);
    pointer(viewportOf(host), "pointerup", { pointerId: 1, button: 0, buttons: 0, ...screenOf(host, 33, 14) });
    // Lasciata: y sulla guida (0), x sulla griglia di 8 (16), in un passo.
    expect(nodeOf(engine, "a")).toMatchObject({ x: 16, y: 0 });
    expect(changes).toHaveLength(1);
    expect(host.querySelector(".canvas-guides")).toBeNull();
    // Ci scivola, dalla posizione sotto il puntatore.
    expect(animate).toHaveBeenCalledTimes(1);
    const [frames, timing] = animate.mock.calls[0]! as [Keyframe[], KeyframeAnimationOptions];
    expect(frames.map((frame) => frame.transform)).toEqual(["translate(13px, 4px)", "translate(16px, 0px)"]);
    expect(timing.duration).toBeGreaterThan(0);
    engine.destroy();
  });

  it("col movimento ridotto va al suo posto subito, senza scivolare", () => {
    setReducedMotionPreference(true);
    const { engine, host } = mounted(BOARD);
    const animate = vi.fn();
    (cardOf(host, "a") as HTMLElement & { animate: unknown }).animate = animate;
    dragA(host, 13, 4);
    expect(nodeOf(engine, "a")).toMatchObject({ x: 16, y: 0 });
    expect(animate).not.toHaveBeenCalled();
    engine.destroy();
  });

  it("Alt tenuto al rilascio lo spegne: la scheda resta dove l'hai lasciata", () => {
    const { engine, host } = mounted(BOARD);
    dragA(host, 13, 4, { altUp: true });
    expect(nodeOf(engine, "a")).toMatchObject({ x: 13, y: 4 });
    engine.destroy();
  });

  it("il passo della griglia viene da «Passo della griglia»; «Nessuna griglia» aggancia solo alle schede vicine", () => {
    const { engine, host } = mounted(BOARD);
    setPreferences({ snapStep: "32" });
    dragA(host, 13, 40);
    expect(nodeOf(engine, "a")).toMatchObject({ x: 0, y: 32 });
    dragA(host, 20, 40);
    expect(nodeOf(engine, "a")).toMatchObject({ x: 32, y: 64 });
    setPreferences({ snapStep: "none" });
    dragA(host, 13, 21);
    expect(nodeOf(engine, "a")).toMatchObject({ x: 45, y: 85 });
    // Senza griglia la guida aggancia ancora: il bordo in alto torna su quello di «b».
    dragA(host, 3, -82);
    expect(nodeOf(engine, "a")).toMatchObject({ x: 48, y: 0 });
    engine.destroy();
  });

  it("il ridimensionamento usa lo stesso passo", () => {
    const { engine, host } = mounted(BOARD);
    setPreferences({ snapStep: "32" });
    pointer(handleOf(host, "a"), "pointerdown", { pointerId: 1, button: 0, buttons: 1, ...screenOf(host, 20, 10) });
    pointer(viewportOf(host), "pointerup", { pointerId: 1, button: 0, buttons: 0, ...screenOf(host, 20, 10) });
    const grip = host.querySelector<HTMLElement>('[data-corner="se"]')!;
    expect(grip).not.toBeNull();
    pointer(grip, "pointerdown", { pointerId: 2, button: 0, buttons: 1, ...screenOf(host, 200, 100) });
    pointer(viewportOf(host), "pointermove", { pointerId: 2, buttons: 1, ...screenOf(host, 213, 150) });
    pointer(viewportOf(host), "pointerup", { pointerId: 2, button: 0, buttons: 0, ...screenOf(host, 213, 150) });
    expect(nodeOf(engine, "a")).toMatchObject({ width: 224, height: 160 });
    engine.destroy();
  });
});

describe("la barra della scelta durante lo zoom (#411 C-06)", () => {
  /** Una rotella con Ctrl (ingrandisce); `ctrlKey` e il punto a mano: l'evento di happy-dom non li porta. */
  function zoomWheel(viewport: HTMLElement, deltaY: number): void {
    const event = new WheelEvent("wheel", { bubbles: true, cancelable: true, composed: true, deltaY, clientX: 300, clientY: 200 });
    for (const [name, value] of [["ctrlKey", true], ["clientX", 300], ["clientY", 200]] as const) Object.defineProperty(event, name, { value });
    viewport.dispatchEvent(event);
  }

  it("la rotella che ingrandisce non toglie la barra: la barra segue la scheda a ogni passo, e lo spostamento la toglie", () => {
    vi.useFakeTimers();
    try {
      const { engine, host } = mounted(BOARD);
      pointer(handleOf(host, "a"), "pointerdown", { pointerId: 1, button: 0, buttons: 1, ...screenOf(host, 20, 10) });
      pointer(viewportOf(host), "pointerup", { pointerId: 1, button: 0, buttons: 0, ...screenOf(host, 20, 10) });
      const bar = host.querySelector<HTMLElement>(".canvas-selection-bar")!;
      expect(bar.hidden).toBe(false);
      const before = { left: bar.style.left, top: bar.style.top };
      const relabelled = vi.spyOn(bar, "querySelectorAll");
      zoomWheel(viewportOf(host), -100);
      // A rotella che gira la barra c'è, e si è spostata con la scheda.
      expect(bar.hidden).toBe(false);
      expect({ left: bar.style.left, top: bar.style.top }).not.toEqual(before);
      const camera = cameraOf(host);
      // La barra sta centrata sulla scheda (larga 200, centro a 100): segue il centro sullo schermo.
      const placedLeft = parseFloat(bar.style.left);
      zoomWheel(viewportOf(host), -100);
      const next = cameraOf(host);
      expect(next.zoom).not.toBe(camera.zoom);
      expect(parseFloat(bar.style.left) - placedLeft).toBeCloseTo((100 * next.zoom + next.x) - (100 * camera.zoom + camera.x), 5);
      expect(bar.hidden).toBe(false);
      // Il passo di zoom sposta la barra senza rifarne i pulsanti.
      expect(relabelled).not.toHaveBeenCalled();
      vi.advanceTimersByTime(2000);
      expect(bar.hidden).toBe(false);
      // Spostare la scheda è un gesto sulle schede: la barra si toglie.
      pointer(handleOf(host, "a"), "pointerdown", { pointerId: 2, button: 0, buttons: 1, ...screenOf(host, 20, 10) });
      pointer(viewportOf(host), "pointermove", { pointerId: 2, buttons: 1, ...screenOf(host, 60, 50) });
      expect(bar.hidden).toBe(true);
      pointer(viewportOf(host), "pointerup", { pointerId: 2, button: 0, buttons: 0, ...screenOf(host, 60, 50) });
      expect(bar.hidden).toBe(false);
      engine.destroy();
    } finally {
      vi.useRealTimers();
    }
  });
});
