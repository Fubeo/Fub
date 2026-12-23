// @vitest-environment happy-dom
// L'intestazione e il piè di pagina in modifica e i margini che si mostrano (T25), sopra un motore finto
// che tiene solo la selezione. La superficie vera e il motore hanno le loro prove.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPartContext, type DxPartContext } from "../context";
import { DocCommandSkipped } from "../engine/client";
import type { DocPageSize, DocPos, DocSelection, DocStory } from "../engine/protocol";
import { GUIDES_MS, mountGuides } from "./guides";
import { mountHeaderFooter } from "./header-footer";
import { createManualDriver, liveState, setMotionDriver } from "../../../moto";

const page = (over: Partial<DocPageSize> = {}): DocPageSize => ({
  widthPt: 595, heightPt: 842, section: 0, margins: [72, 72, 72, 72], body: [72, 770],
  header: { story: 4, y: [36, 50] }, footer: { story: null, y: [792, 806] }, ...over,
});
const caretIn = (story: DocStory): DocSelection => ({ anchor: { story, path: [0], off: 0 }, focus: { story, path: [0], off: 0 } });

function rig(pages: DocPageSize[] = [page()], readonly = false) {
  const make = (name: string): HTMLElement => Object.assign(document.createElement("div"), { className: name });
  const root = make("dx");
  const stage = make("dx-stage");
  const content = make("dx-over");
  const layer = make("dx-hfz");
  const ime = document.createElement("textarea");
  content.append(layer);
  stage.append(content, ime);
  root.append(stage);
  document.body.append(root);
  Object.defineProperty(root, "clientHeight", { get: () => 900 });
  const listeners = new Set<() => void>();
  const now = {
    pages, selection: caretIn("body"), status: "open",
    /** Il testo della pagina che si vede sotto il puntatore, e ciò che c'è lì mentre si scrive l'intestazione. */
    seen: null as DocPos | null, band: caretIn({ part: 4 }).focus,
    /** Le caselle della pagina: la loro storia, e se stanno nell'intestazione. */
    boxes: [] as { parts: number[]; hf: boolean }[],
  };
  const tell = (): void => {
    for (const listener of [...listeners]) listener();
  };
  let queue: Promise<unknown> = Promise.resolve();
  const cmd = vi.fn((command: string, given?: unknown, extra?: { onlyIf?: Promise<boolean>; decide?: () => unknown }) => {
    const next = queue.then(async () => {
      if (extra?.onlyIf && !(await extra.onlyIf)) throw new DocCommandSkipped("prima");
      const params = extra?.decide ? await extra.decide() : given;
      if (extra?.decide && params === null) throw new DocCommandSkipped("niente");
      apply(command, params);
    });
    queue = next.catch(() => {});
    return next;
  });
  const apply = (command: string, params?: unknown): void => {
    if (command === "insert.editHeader") now.selection = caretIn({ part: 4 });
    if (command === "insert.editFooter") {
      now.pages = now.pages.map((size) => ({ ...size, footer: { ...size.footer, story: 5 } }));
      now.selection = caretIn({ part: 5 });
    }
    if (command === "insert.closeHeader") now.selection = caretIn("body");
    if (command === "caret.set") now.selection = caretIn((params as { pos: DocPos }).pos.story);
    tell();
  };
  const hit = vi.fn(async () => now.band);
  const seen = vi.fn(async (_page: number, _x: number, _y: number) => now.seen);
  const setWriting = vi.fn();
  const handle = createPartContext({
    doc: { cmd, hit, seen, objects: async () => ({ objects: now.boxes, revision: 1 }), subscribe: () => () => {} },
    file: { status: () => now.status },
    pane: {
      selection: () => now.selection,
      caret: () => ({ caret: { page: 0, x: 10, top: 20, height: 10, width: 1 }, rects: [], selection: now.selection }),
      view: () => ({ u: 1, tops: now.pages.map((_, i) => i * 856), widths: now.pages.map(() => 595), heights: now.pages.map(() => 842), pages: now.pages }),
      scroller: root,
      subscribe(listener: () => void) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    painter: { setWriting },
    layers: { root, stage, content, ime },
    shell: {},
    initial: { mode: "pagina", look: null, readonly, broken: false, tab: null, hf: false, tool: null, dock: null, zoom: 1, ink: "light", selectedObject: null, chosen: null },
    dev: true,
  } as unknown as Parameters<typeof createPartContext>[0]);
  const ctx: DxPartContext = handle.context;
  let t = 0;
  const down = (y: number, init: PointerEventInit = {}): boolean => {
    const event = new PointerEvent("pointerdown", { clientX: 200, clientY: y, button: 0, ...init });
    Object.defineProperty(event, "timeStamp", { value: (t += 100) });
    return ctx.pointer.dispatch(event);
  };
  return { ctx, root, stage, layer, cmd, hit, seen, setWriting, now, tell, down, close: () => handle.close(), commands: () => cmd.mock.calls.map((call) => call[0]) };
}
const settle = async (): Promise<void> => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("requestAnimationFrame", (run: () => void) => setTimeout(run, 0));
  vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe("l'intestazione e il piè di pagina (T25)", () => {
  /** Il puntatore si ferma lì, e il motore risponde. */
  const rest = async (fx: ReturnType<typeof rig>, clientX: number, clientY: number): Promise<void> => {
    fx.stage.dispatchEvent(new PointerEvent("pointermove", { clientX, clientY }));
    vi.runAllTimers();
    await settle();
  };

  it("fermandocisi sopra si vede la cornice col suo nome, e nel testo no", async () => {
    const fx = rig();
    mountHeaderFooter(fx.ctx);
    await rest(fx, 200, 40);
    expect(fx.layer.textContent).toBe("Intestazione · doppio clic per modificare");
    expect(fx.layer.querySelector<HTMLElement>(".dx-hf")!.dataset).toMatchObject({ k: "hdr" });
    expect(fx.layer.querySelector(".dx-hf")!.getAttribute("style")!.replace(/\s/g, "")).toMatch(/^--x:64.00;--y:32.00;--w:467.00;--h:22.00;?$/);
    await rest(fx, 200, 400);
    expect(fx.layer.childElementCount).toBe(0);
  });

  it("dove si vede del testo della pagina la cornice non compare, con una domanda sola quando ci si ferma", async () => {
    const fx = rig();
    mountHeaderFooter(fx.ctx);
    fx.now.seen = caretIn({ part: 9 }).focus;
    for (let x = 100; x < 200; x += 10) {
      fx.stage.dispatchEvent(new PointerEvent("pointermove", { clientX: x, clientY: 40 }));
      vi.advanceTimersByTime(16);
    }
    expect(fx.seen).not.toHaveBeenCalled();
    await rest(fx, 200, 40);
    expect(fx.seen.mock.calls).toEqual([[0, 200, 40]]);
    expect(fx.layer.childElementCount).toBe(0);
    fx.now.seen = null;
    await rest(fx, 300, 40);
    expect(fx.layer.childElementCount).toBe(1);
    fx.now.seen = caretIn({ part: 9 }).focus;
    await rest(fx, 200, 40);
    expect(fx.layer.childElementCount).toBe(0);
  });

  it("il numero di una sua casella passato a una del corpo: il modo si chiede di nuovo", async () => {
    const fx = rig();
    mountHeaderFooter(fx.ctx);
    const named = (storyName: string): DocSelection => ({ ...caretIn({ part: 9 }), storyName });
    fx.now.boxes = [{ parts: [9], hf: true }];
    fx.now.selection = named("1");
    fx.tell();
    await settle();
    expect(fx.ctx.state.get().hf).toBe(true);
    fx.now.boxes = [{ parts: [9], hf: false }];
    fx.now.selection = named("2");
    fx.tell();
    await settle();
    expect(fx.ctx.state.get().hf).toBe(false);
  });

  it("un doppio clic la apre sulla pagina del clic, e il clic resta del testo, che poi ci mette il cursore", async () => {
    const fx = rig([page(), page({ section: 1 })]);
    mountHeaderFooter(fx.ctx);
    expect([fx.down(856 + 40), fx.down(856 + 40)]).toEqual([false, false]);
    await settle();
    expect(fx.cmd.mock.calls.map((call) => [call[0], (call[2] as { page?: number }).page])).toEqual([["insert.editHeader", 1]]);
    expect(fx.now.selection.focus.story).toEqual({ part: 4 });
    expect(fx.ctx.state.get().hf).toBe(true);
    expect(fx.setWriting).toHaveBeenLastCalledWith("header");
    expect([...fx.layer.querySelectorAll(".dx-hf[data-on]")].map((el) => el.textContent)).toEqual([
      "Intestazione · sezione 1", "Piè di pagina · sezione 1", "Intestazione · sezione 2", "Piè di pagina · sezione 2",
    ]);
  });

  it("dove si vede del testo della pagina, come una casella nel margine, un doppio clic non la apre", async () => {
    const fx = rig();
    mountHeaderFooter(fx.ctx);
    fx.now.seen = caretIn({ part: 9 }).focus;
    fx.down(40);
    fx.down(40);
    await settle();
    expect(fx.now.selection.focus.story).toBe("body");
    expect(fx.ctx.state.get().hf).toBe(false);
  });

  it("un clic nel corpo mentre si apre la richiude, e il modo resta quello del cursore", async () => {
    const fx = rig();
    mountHeaderFooter(fx.ctx);
    fx.down(40);
    fx.down(40);
    fx.now.boxes = [{ parts: [9], hf: false }];
    expect(fx.down(400)).toBe(false);
    void fx.cmd("caret.set", { pos: caretIn({ part: 9 }).focus }).catch(() => {});
    // Sul punto fuori dalla fascia non c'è una casella dell'intestazione.
    await settle();
    await settle();
    expect(fx.commands()).toEqual(["insert.editHeader", "insert.closeHeader", "caret.set"]);
    expect(fx.now.selection.focus.story).toEqual({ part: 9 });
    expect(fx.ctx.state.get().hf).toBe(false);
  });

  it("una sua casella fuori dalla fascia: un clic non la chiude, e il cursore che ci va tiene il modo", async () => {
    const fx = rig();
    mountHeaderFooter(fx.ctx);
    fx.now.selection = caretIn({ part: 4 });
    fx.tell();
    fx.now.boxes = [{ parts: [9], hf: true }, { parts: [8], hf: false }];
    fx.now.band = caretIn({ part: 9 }).focus;
    expect(fx.down(400)).toBe(false);
    await settle();
    expect(fx.now.selection.focus.story).toEqual({ part: 4 });
    fx.now.selection = caretIn({ part: 9 });
    fx.tell();
    await settle();
    expect(fx.ctx.state.get().hf).toBe(true);
    // Una casella del corpo, dove porta un annullamento o una ricerca, lo lascia senza spostare il cursore.
    fx.now.selection = caretIn({ part: 8 });
    fx.tell();
    await settle();
    expect(fx.ctx.state.get().hf).toBe(false);
    expect(fx.now.selection.focus.story).toEqual({ part: 8 });
    // E una dell'intestazione lo riapre.
    fx.now.selection = caretIn({ part: 9 });
    fx.tell();
    await settle();
    expect(fx.ctx.state.get().hf).toBe(true);
  });

  it("un clic fuori torna al testo e lascia il clic a chi mette il cursore; Esc anche", async () => {
    const fx = rig();
    mountHeaderFooter(fx.ctx);
    for (const leave of [
      () => expect(fx.down(400)).toBe(false),
      () => expect(fx.ctx.keys.dispatch(new KeyboardEvent("keydown", { key: "Escape" }))).toBe(true),
    ]) {
      fx.now.selection = caretIn({ part: 4 });
      fx.tell();
      expect(fx.ctx.state.get().hf).toBe(true);
      leave();
      await settle();
      expect(fx.ctx.state.get().hf).toBe(false);
      expect(fx.commands().pop()).toBe("insert.closeHeader");
    }
    expect(fx.setWriting).toHaveBeenLastCalledWith("body");
    expect(fx.ctx.keys.depth()).toBe(0);
    expect(fx.layer.childElementCount).toBe(0);
  });

  it("mentre si scrive, un clic sull'altra parte che manca la comincia; su quella che c'è resta al testo", async () => {
    const fx = rig();
    mountHeaderFooter(fx.ctx);
    fx.now.selection = caretIn({ part: 4 });
    fx.tell();
    expect(fx.down(40)).toBe(false);
    expect(fx.down(800)).toBe(false);
    await settle();
    expect(fx.commands()).toEqual(["insert.editFooter"]);
    expect(fx.now.selection.focus.story).toEqual({ part: 5 });
  });

  it("il modo segue la selezione, ma una nota non è un'intestazione", async () => {
    const fx = rig();
    mountHeaderFooter(fx.ctx);
    fx.now.selection = caretIn({ part: 9 });
    fx.tell();
    await settle();
    expect(fx.ctx.state.get().hf).toBe(false);
    fx.now.selection = caretIn({ part: 4 });
    fx.tell();
    expect(fx.ctx.state.get().hf).toBe(true);
    fx.now.selection = caretIn("body");
    fx.tell();
    expect(fx.ctx.state.get().hf).toBe(false);
    expect(fx.cmd).not.toHaveBeenCalled();
  });

  it("in sola lettura non si apre e non si vede", () => {
    const fx = rig([page()], true);
    mountHeaderFooter(fx.ctx);
    fx.stage.dispatchEvent(new PointerEvent("pointermove", { clientX: 200, clientY: 40 }));
    vi.runAllTimers();
    expect(fx.layer.childElementCount).toBe(0);
    expect([fx.down(40), fx.down(40)]).toEqual([false, false]);
    expect(fx.cmd).not.toHaveBeenCalled();
  });
});

describe("i margini che si mostrano (T25)", () => {
  it("quando cambiano, per un secondo e mezzo; non all'apertura, né per un testo più lungo", () => {
    const fx = rig();
    const off = mountGuides(fx.ctx);
    fx.now.status = "opening";
    fx.tell();
    fx.now.status = "open";
    fx.now.pages = [page(), page()];
    fx.tell();
    expect(fx.root.dataset.guides).toBeUndefined();
    fx.now.pages = [page({ margins: [36, 36, 36, 36] })];
    fx.tell();
    expect(fx.root.dataset.guides).toBe("");
    vi.advanceTimersByTime(GUIDES_MS);
    expect(fx.root.dataset.guides).toBeUndefined();
    fx.now.pages = [page({ widthPt: 842, heightPt: 595 })];
    fx.tell();
    off();
    expect(fx.root.dataset.guides).toBeUndefined();
  });

  it("la pagina rifatta sfuma dentro anche se il pittore ne rifà le tessere, e un ritorno a metà prosegue da dov'è", () => {
    const driver = createManualDriver();
    setMotionDriver(driver);
    try {
      const fx = rig();
      const papers = [0, 1].map(() => {
        const paper = Object.assign(document.createElement("div"), { className: "dx-paper" });
        paper.append(Object.assign(document.createElement("canvas"), { className: "dx-tile" }));
        fx.stage.append(paper);
        return paper;
      });
      const veil = () => liveState(papers[0]!, "::after")?.pose.opacity;
      const off = mountGuides(fx.ctx);
      fx.tell();
      expect(driver.plays).toHaveLength(0);

      fx.now.pages = [page({ widthPt: 842, heightPt: 595 })];
      fx.tell();
      // La seconda carta non ha più una pagina: se ne sta andando, e non si vela.
      expect(driver.plays.map((play) => [play.el, play.timing.pseudo])).toEqual([[papers[0], "::after"]]);
      papers[0]!.replaceChildren(document.createElement("canvas"));
      driver.advance(40);
      const half = veil()!;
      expect(half).toBeGreaterThan(0.05);
      expect(half).toBeLessThan(0.75);

      fx.now.pages = [page()];
      fx.tell();
      expect(veil()).toBeCloseTo(half, 5);
      driver.advance(220);
      expect(veil()).toBeUndefined();
      off();
    } finally {
      setMotionDriver(null);
    }
  });

  it("in Scrittura restano nascosti", () => {
    const fx = rig();
    mountGuides(fx.ctx);
    fx.tell();
    fx.ctx.state.set({ mode: "scrittura" });
    fx.now.pages = [page({ margins: [36, 36, 36, 36] })];
    fx.tell();
    expect(fx.root.dataset.guides).toBeUndefined();
  });
});
