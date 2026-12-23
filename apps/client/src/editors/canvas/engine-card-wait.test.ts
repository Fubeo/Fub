// @vitest-environment happy-dom
// Invio (o il doppio clic) su una scheda che si sta ancora caricando: a
// caricamento finito la scheda si attiva, se la scelta e il fuoco sono ancora
// lì. La scheda di nota è quella vera (`noteCardRenderer`); della shell si
// finge solo la porta che legge il file, con le risposte in mano alla prova.
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { LIVE_ZOOM_MIN, type CardContext, type CardMode, type CardRenderer, type CardView } from "../core/cards/contract";
import { noteCardRenderer } from "../core/cards/kinds/note";
import type { CanvasNode } from "./model";
import { WHEEL_SETTLE_MS, type CanvasEngine, type CanvasEngineOptions } from "./engine";
import { canvasCoreReady } from "./wasm/core";
import { BOARD, activeOf, boardSource, bodyOf, card, cardsOf, enterWithKeys, focused, liveOf, mounted, panStart, press, probeRenderer, syncNode, wheelTick, zoomOf } from "./engine-cards-test-support";

beforeAll(async () => {
  await canvasCoreReady();
});

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

/** Lascia correre le promesse e gli osservatori del DOM. */
async function flush(): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

/** La lavagna con le note vere, ognuna in attesa del suo file. */
function loadingBoard(options: Partial<CanvasEngineOptions> = {}, edit?: CardView["edit"]) {
  const asked: { path: string; host: HTMLElement; resolve: () => void; reject: (error: unknown) => void }[] = [];
  const notes = noteCardRenderer({
    show: (path, _heading, host) => new Promise<void>((resolve, reject) => {
      asked.push({ path, host, resolve, reject });
    }),
    watch: () => () => {},
  });
  const others: CardRenderer = { kinds: ["pdf", "image"], mount: (...args) => probeRenderer().renderer.mount(...args) };
  const opened: string[] = [];
  const nodes = [...BOARD, { id: "m", type: "file", x: 0, y: 120, width: 200, height: 100, file: "Note/altra.md" }];
  const board = mounted(boardSource(nodes), {
    cards: cardsOf(edit ? { kinds: notes.kinds, mount: (...args) => Object.assign(notes.mount(...args), { edit }) } : notes, others),
    onOpenPath: (path) => {
      opened.push(path);
    },
    ...options,
  });
  const of = (path: string) => asked.filter((each) => each.path === path).pop()!;
  /** Il file di `path` arriva: la nota si mostra. */
  const arrive = async (path = "Note/idea.md"): Promise<void> => {
    const call = of(path);
    call.host.textContent = "il testo della nota";
    call.resolve();
    await flush();
  };
  const fail = async (error: unknown): Promise<void> => {
    of("Note/idea.md").reject(error);
    await flush();
  };
  return { ...board, arrive, fail, opened };
}

function stateOf(host: HTMLElement, id: string): string | undefined {
  return bodyOf(host, id).querySelector<HTMLElement>(":scope > [data-card-state]")?.dataset.cardState;
}

describe("Invio su una scheda che si carica", () => {
  it("la attiva a caricamento finito, col fuoco dentro", async () => {
    const { engine, host, arrive } = loadingBoard();
    expect(stateOf(host, "n")).toBe("loading");
    enterWithKeys(host, "n");
    await flush();
    expect(activeOf(host)).toEqual([]);
    await arrive();
    expect(stateOf(host, "n")).toBe("content");
    expect(activeOf(host)).toEqual(["n"]);
    expect(focused()).toBe(bodyOf(host, "n"));
    expect(host.querySelector(".canvas-field-editor")).toBeNull();
    engine.destroy();
  });

  it("vale anche per il doppio clic, e due gesti non la attivano due volte", async () => {
    const { engine, host, arrive } = loadingBoard();
    enterWithKeys(host, "n");
    card(host, "n").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    await arrive();
    expect(activeOf(host)).toEqual(["n"]);
    press(focused(), "Escape");
    expect(activeOf(host)).toEqual([]);
    await flush();
    expect(activeOf(host)).toEqual([]);
    engine.destroy();
  });

  it("il doppio clic scrive dove è caduto; se la scheda si è spostata il punto non vale più", async () => {
    for (const moved of [false, true]) {
      const points: unknown[] = [];
      const { engine, host, arrive } = loadingBoard({}, (_from, point) => {
        points.push(point);
        return true;
      });
      const article = card(host, "n");
      let left = 10;
      article.getBoundingClientRect = () => new DOMRect(left, 20, 200, 100);
      enterWithKeys(host, "n");
      article.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, clientX: 41, clientY: 52 }));
      if (moved) left = 30;
      await arrive();
      expect(points).toEqual([moved ? undefined : { x: 41, y: 52 }]);
      engine.destroy();
    }
  });

  it("senza il gesto il caricamento non attiva niente", async () => {
    const { engine, host, arrive } = loadingBoard();
    card(host, "n").focus();
    await arrive();
    expect(activeOf(host)).toEqual([]);
    engine.destroy();
  });

  it("chi intanto ha scelto un'altra scheda non si vede attivare la prima", async () => {
    const { engine, host, arrive } = loadingBoard();
    enterWithKeys(host, "n");
    card(host, "t").focus();
    await arrive();
    expect(activeOf(host)).toEqual([]);
    expect(focused()).toBe(card(host, "t"));
    engine.destroy();
  });

  it("vale l'ultima scheda chiesta", async () => {
    const { engine, host, arrive } = loadingBoard();
    enterWithKeys(host, "n");
    enterWithKeys(host, "m");
    await arrive("Note/idea.md");
    expect(activeOf(host)).toEqual([]);
    await arrive("Note/altra.md");
    expect(activeOf(host)).toEqual(["m"]);
    engine.destroy();
  });

  it("la scelta tolta o allargata la ferma, anche col fuoco fermo", async () => {
    const { engine, host, arrive } = loadingBoard();
    enterWithKeys(host, "n");
    card(host, "n").dispatchEvent(new KeyboardEvent("keydown", { key: "a", ctrlKey: true, bubbles: true, cancelable: true }));
    expect(host.querySelectorAll(".canvas-node.selected").length).toBeGreaterThan(1);
    await arrive();
    expect(activeOf(host)).toEqual([]);
    engine.destroy();
  });

  it("Esc la ferma", async () => {
    const { engine, host, arrive } = loadingBoard();
    enterWithKeys(host, "n");
    press(card(host, "n"), "Escape");
    card(host, "n").focus();
    await arrive();
    expect(activeOf(host)).toEqual([]);
    engine.destroy();
  });

  it("il fuoco spostato fuori la ferma, anche se poi torna", async () => {
    const outside = document.createElement("input");
    document.body.append(outside);
    const { engine, host, arrive } = loadingBoard();
    enterWithKeys(host, "n");
    outside.focus();
    card(host, "n").focus();
    await arrive();
    expect(activeOf(host)).toEqual([]);
    engine.destroy();
  });

  it("chiusa la lavagna, il file che arriva non fa niente", async () => {
    const { engine, host, arrive } = loadingBoard();
    enterWithKeys(host, "n");
    const board = card(host, "n");
    engine.destroy();
    await arrive();
    expect(board.dataset.cardActive).toBeUndefined();
  });

  it("un caricamento fallito chiude l'attesa: niente si apre, e se poi riesce non si attiva da sé", async () => {
    const { engine, host, fail, opened } = loadingBoard();
    enterWithKeys(host, "n");
    await fail(new Error("illeggibile"));
    expect(stateOf(host, "n")).toBe("unreadable");
    expect(activeOf(host)).toEqual([]);
    expect(opened).toEqual([]);
    expect(host.querySelector(".canvas-field-editor")).toBeNull();
    bodyOf(host, "n").querySelector<HTMLElement>("[data-card-state]")!.dataset.cardState = "content";
    await flush();
    expect(activeOf(host)).toEqual([]);
    engine.destroy();
  });

  it("un file che manca chiude l'attesa senza chiedere un altro file", async () => {
    const asked: unknown[] = [];
    const { engine, host, fail } = loadingBoard({
      onPickFile: (name) => {
        asked.push(name);
        return null;
      },
    });
    enterWithKeys(host, "n");
    await fail({ kind: "not_found", message: "il file non c'è" });
    expect(card(host, "n").dataset.cardMissing).toBeDefined();
    expect(asked).toEqual([]);
    expect(activeOf(host)).toEqual([]);
    engine.destroy();
  });

  it("la scheda che cambia file lascia l'attesa", async () => {
    const { engine, host, arrive } = loadingBoard();
    enterWithKeys(host, "n");
    syncNode(engine, "n", { file: "Note/terza.md" });
    await arrive("Note/terza.md");
    expect(activeOf(host)).toEqual([]);
    engine.destroy();
  });

  const penna = (type: string, x: number, y: number, extra: PointerEventInit = {}): PointerEvent => new PointerEvent(type, {
    bubbles: true, cancelable: true, composed: true, isPrimary: true, pointerId: 7, pointerType: "pen", altitudeAngle: Math.PI / 2,
    pressure: 0.5, buttons: 1, button: type === "pointermove" ? -1 : 0, clientX: x, clientY: y, ...extra,
  });

  it.each([["nel vuoto", 500, 520], ["sulla scheda", 150, 300]])("la penna messa giù %s la ferma, a tratto in corso e dopo", async (_dove, x, y) => {
    const { engine, host, viewport, arrive } = loadingBoard();
    enterWithKeys(host, "n");
    viewport.dispatchEvent(penna("pointerdown", x, y));
    viewport.dispatchEvent(penna("pointermove", x + 20, y + 5));
    await arrive();
    expect(activeOf(host)).toEqual([]);
    viewport.dispatchEvent(penna("pointerup", x + 20, y + 5, { buttons: 0 }));
    await flush();
    expect(activeOf(host)).toEqual([]);
    engine.destroy();
  });

  const comando = (engine: CanvasEngine, id: string): void => engine.commands().find((one) => one.id === id)!.run();

  it("un altro strumento la ferma, dal tasto o dalla colonna", async () => {
    for (const cambia of [
      (_engine: CanvasEngine, host: HTMLElement) => press(card(host, "n"), "p"),
      (engine: CanvasEngine) => comando(engine, "canvas.tool.pen"),
      (engine: CanvasEngine) => { comando(engine, "canvas.tool.pen"); comando(engine, "canvas.tool.select"); },
    ]) {
      const { engine, host, arrive } = loadingBoard();
      enterWithKeys(host, "n");
      cambia(engine, host);
      await arrive();
      expect(activeOf(host)).toEqual([]);
      engine.destroy();
    }
  });

  it("«Collega…» la ferma: il filo resta da chiudere", async () => {
    const { engine, host, arrive } = loadingBoard();
    enterWithKeys(host, "n");
    comando(engine, "canvas.connect");
    await arrive();
    expect(activeOf(host)).toEqual([]);
    expect(engine.tool).toBe("connect");
    engine.destroy();
  });

  it("un altro tasto della lavagna la ferma; un modificatore da solo no", async () => {
    const { engine, host, arrive } = loadingBoard();
    enterWithKeys(host, "n");
    press(card(host, "n"), "ArrowRight");
    await arrive();
    expect(activeOf(host)).toEqual([]);
    engine.destroy();
    const altra = loadingBoard();
    enterWithKeys(altra.host, "n");
    press(card(altra.host, "n"), "Shift");
    await altra.arrive();
    expect(activeOf(altra.host)).toEqual(["n"]);
    altra.engine.destroy();
  });

  it("se la nota arriva mentre la vista si muove, si attiva a gesto finito", async () => {
    const { engine, host, viewport, arrive } = loadingBoard();
    enterWithKeys(host, "n");
    const release = panStart(viewport, 5, 5);
    await arrive();
    expect(activeOf(host)).toEqual([]);
    release();
    await new Promise<void>((resolve) => setTimeout(resolve, 50));
    expect(activeOf(host)).toEqual(["n"]);
    engine.destroy();
  });

  it("lo stesso con la rotella", async () => {
    const { engine, host, viewport, arrive } = loadingBoard();
    enterWithKeys(host, "n");
    wheelTick(viewport, true);
    await arrive();
    expect(activeOf(host)).toEqual([]);
    await new Promise<void>((resolve) => setTimeout(resolve, WHEEL_SETTLE_MS + 60));
    expect(activeOf(host)).toEqual(["n"]);
    engine.destroy();
  });

  it("una scheda che si spegne prima di arrivare non si riaccende da sé", async () => {
    const { engine, host, viewport } = loadingBoard();
    enterWithKeys(host, "n");
    while (zoomOf(host) >= LIVE_ZOOM_MIN) wheelTick(viewport, false);
    await new Promise<void>((resolve) => setTimeout(resolve, WHEEL_SETTLE_MS + 60));
    expect(stateOf(host, "n")).toBe("placeholder");
    expect(activeOf(host)).toEqual([]);
    engine.destroy();
  });

  it("una scheda che si accende per il gesto e dice no perché carica (il foglio) si attiva quando c'è, senza il campo", async () => {
    let root: HTMLElement | null = null;
    const sheet: CardRenderer = {
      kinds: ["sheet"],
      mount(_node: CanvasNode, host: HTMLElement, mode: CardMode, _context: CardContext): CardView {
        const own = document.createElement("div");
        root = own;
        own.dataset.cardState = mode === "live" ? "loading" : "placeholder";
        host.append(own);
        return {
          setMode: (next) => {
            if (next === "live" && own.dataset.cardState === "placeholder") own.dataset.cardState = "loading";
          },
          enter: () => own.dataset.cardState === "content",
          destroy: () => {},
        };
      },
    };
    const { engine, host, viewport } = mounted(boardSource([{ id: "s", type: "file", x: 0, y: 0, width: 400, height: 200, file: "Conti/voti.xlsx" }]), { cards: cardsOf(sheet) });
    // Da lontano la scheda è ferma: Invio la accende.
    while (zoomOf(host) >= LIVE_ZOOM_MIN) wheelTick(viewport, false);
    await new Promise<void>((resolve) => setTimeout(resolve, WHEEL_SETTLE_MS + 60));
    expect(liveOf(host)).toEqual([]);
    root!.dataset.cardState = "placeholder";
    enterWithKeys(host, "s");
    expect(root!.dataset.cardState).toBe("loading");
    expect(host.querySelector(".canvas-field-editor")).toBeNull();
    root!.dataset.cardState = "content";
    await flush();
    expect(activeOf(host)).toEqual(["s"]);
    engine.destroy();
  });
});
