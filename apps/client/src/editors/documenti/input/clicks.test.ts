// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DxPartContext } from "../context";
import { DocCommandSkipped } from "../engine/client";
import type { DocPos, DocSelection, DocStory } from "../engine/protocol";
import type { DocLinkPort } from "../ports";
import { mountClicks } from "./clicks";

const at = (off: number): DocPos => ({ story: "body", path: [0], off });

/** Da `x` 1000 in poi la carta finta mostra una casella. */
const BOX: DocStory = { part: 7 };

/** La carta finta: la lettera sotto il puntatore è la sua `x`; i fotogrammi partono a mano. */
function setup(links?: DocLinkPort, link: { url: string; from: number; to: number } | null = null, box: { deg: number } | null = null) {
  /** L'intestazione: una fascia in cima alla carta, dal `y` 100 in su; `hf` se la si scrive. */
  const now = { mode: "pagina", tool: null, hf: false, readonly: false };
  const band = (y0: number, y1: number) => ({ story: null, y: [y0, y1] });
  const page = { body: [100, 700], header: band(60, 80), footer: band(720, 740) };
  const stage = document.createElement("div");
  const scroller = document.createElement("div");
  const ime = document.createElement("textarea");
  let down: (e: PointerEvent) => boolean = () => false;
  let selection: DocSelection = { anchor: at(0), focus: at(0) };
  // `hold` tiene in sospeso le risposte del motore.
  let gate: Promise<void> = Promise.resolve();
  const asked: string[] = [];
  const picked: { clicks: number; range: number[] }[] = [];
  const state = async (_ids: readonly string[], sel?: DocSelection) => {
    const off = (sel ?? selection).focus.off;
    return { link: link && off >= link.from && off <= link.to ? { url: link.url, start: at(link.from), end: at(link.to) } : null };
  };
  const apply = async (command: string, given: unknown, extra?: { onlyIf?: Promise<boolean>; decide?: (turn: { state: typeof state }) => unknown }) => {
    if (extra?.onlyIf && !(await extra.onlyIf)) throw new DocCommandSkipped("prima");
    const p = (extra?.decide ? await extra.decide({ state }) : given) as { pos: DocPos; extend?: boolean } | null;
    if (extra?.decide && p === null) throw new DocCommandSkipped("niente");
    if (command === "select.word") selection = { anchor: at(selection.focus.off - 5), focus: at(selection.focus.off + 5) };
    else selection = { anchor: p!.extend ? selection.anchor : p!.pos, focus: p!.pos };
  };
  // La fila della superficie: un comando alla volta.
  let queue: Promise<unknown> = Promise.resolve();
  const ctx = {
    layers: { stage, ime },
    pane: { scroller, view: () => ({ u: 1, tops: [0], widths: [600], heights: [800], pages: [page] }), selection: () => selection },
    state: { get: () => now },
    file: { id: () => "Documenti/Lettera.docx" },
    bus: { emit: (_type: string, pick: { clicks: number }) => void picked.push({ clicks: pick.clicks, range: [selection.anchor.off, selection.focus.off] }) },
    pointer: { claim: (_: number, take: typeof down) => ((down = take), () => {}) },
    doc: {
      state,
      caret: async (sel: DocSelection) => ({ rects: [{ page: 0, x: sel.anchor.off, y: 100, w: sel.focus.off - sel.anchor.off, h: 20 }] }),
      hit: async (_page: number, x: number, _y: number, _header?: boolean, story?: DocStory) => (await gate, { ...at(x), story: story ?? (x >= 1000 ? BOX : "body") }),
      seen: async (_page: number, x: number) => (x >= 1000 ? { ...at(x), story: BOX } : null),
      objects: async () => ({ objects: box ? [{ textBox: true, parts: [7], ...box }] : [], revision: 1 }),
      cmd: (...args: Parameters<typeof apply>) => {
        asked.push(args[0]);
        const next = queue.then(() => apply(...args));
        queue = next.catch(() => {});
        return next;
      },
    },
  } as unknown as DxPartContext;
  const stop = mountClicks(ctx, links);
  const event = (type: string, x: number, mods: PointerEventInit = {}) => new PointerEvent(type, { ...mods, clientX: x, clientY: mods.clientY ?? 110, button: 0, pointerType: "mouse", pointerId: 1 });
  return {
    stop,
    now,
    asked,
    down: (x: number, mods?: PointerEventInit) => void down(event("pointerdown", x, mods)),
    fire: (type: string, x: number) => void stage.dispatchEvent(event(type, x)),
    picked,
    range: () => [selection.anchor.off, selection.focus.off],
    stories: () => [selection.anchor.story, selection.focus.story],
    hold: () => {
      let open = (): void => {};
      gate = new Promise((r) => (open = r));
      return () => open();
    },
  };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  let id = 0;
  vi.stubGlobal("requestAnimationFrame", () => (id += 1));
  vi.stubGlobal("cancelAnimationFrame", () => {});
});
afterEach(() => vi.unstubAllGlobals());

describe("la scelta col puntatore", () => {
  it("rilasciando prima del fotogramma l'ultimo tratto vale", async () => {
    const t = setup();
    t.down(10);
    await settle();
    t.fire("pointermove", 90);
    t.fire("pointerup", 90);
    await settle();
    expect(t.range()).toEqual([10, 90]);
  });

  it("un trascinamento più svelto del motore sceglie lo stesso", async () => {
    const t = setup();
    const open = t.hold();
    t.down(10);
    t.fire("pointermove", 90);
    t.fire("pointerup", 90);
    open();
    await settle();
    expect(t.range()).toEqual([10, 90]);
  });

  it("un clic nuovo, o il gesto annullato, chiude quello prima", async () => {
    const t = setup();
    const open = t.hold();
    t.down(10);
    t.fire("pointermove", 90);
    t.fire("pointerup", 90);
    t.down(40);
    t.fire("pointerup", 40);
    open();
    await settle();
    expect(t.range()).toEqual([40, 40]);
    t.down(200);
    await settle();
    t.fire("pointermove", 300);
    t.fire("pointercancel", 300);
    await settle();
    expect(t.range()).toEqual([200, 200]);
    // Il clic chiuso da un altro e il gesto annullato non sono scelte finite.
    expect(t.picked).toEqual([{ clicks: 1, range: [40, 40] }]);
  });

  it("dice che la scelta è finita dopo l'ultimo passo del motore, non al rilascio", async () => {
    const t = setup();
    t.down(10);
    await settle();
    t.fire("pointermove", 60);
    const open = t.hold();
    t.fire("pointerup", 90);
    await settle();
    expect(t.picked).toEqual([]);
    open();
    await settle();
    expect(t.picked).toEqual([{ clicks: 1, range: [10, 60] }]);
    t.down(300);
    t.fire("pointerup", 300);
    t.down(300);
    t.fire("pointerup", 300);
    await settle();
    expect(t.picked.slice(1)).toEqual([{ clicks: 2, range: [295, 305] }]);
  });
});

describe("il corpo e una casella", () => {
  it("un clic va nel testo che si vede, e un trascinamento resta nel suo", async () => {
    const t = setup();
    t.down(1010);
    await settle();
    expect([t.range(), t.stories()]).toEqual([[1010, 1010], [BOX, BOX]]);
    t.fire("pointermove", 400);
    t.fire("pointerup", 400);
    await settle();
    expect([t.range(), t.stories()]).toEqual([[1010, 400], [BOX, BOX]]);
    t.down(300);
    await settle();
    t.fire("pointermove", 1100);
    t.fire("pointerup", 1100);
    await settle();
    expect([t.range(), t.stories()]).toEqual([[300, 1100], ["body", "body"]]);
  });

  it("il Maiuscolo estende nello stesso testo, e nell'altro mette il cursore", async () => {
    const t = setup();
    t.down(300);
    await settle();
    t.down(340, { shiftKey: true });
    await settle();
    expect(t.range()).toEqual([300, 340]);
    t.down(1010, { shiftKey: true });
    await settle();
    expect([t.range(), t.stories()]).toEqual([[1010, 1010], [BOX, BOX]]);
    t.down(1040, { shiftKey: true });
    await settle();
    expect([t.range(), t.stories()]).toEqual([[1010, 1040], [BOX, BOX]]);
  });
});

describe("un doppio clic nella fascia dell'intestazione", () => {
  it("prende la parola di una casella del corpo che sta lì; se non c'è, e l'intestazione non si apre, niente", async () => {
    const t = setup();
    const twice = async (x: number): Promise<void> => {
      for (let i = 0; i < 2; i++) {
        t.down(x, { clientY: 70 });
        t.fire("pointerup", x);
      }
      await settle();
    };
    await twice(1010);
    expect(t.range()).toEqual([1005, 1015]);
    await twice(300);
    expect(t.range()).toEqual([300, 300]);
  });
});

describe("Ctrl e un clic su un link", () => {
  const port = () => ({ openNote: vi.fn(async () => false), openWeb: vi.fn() });

  it("apre una nota accanto o una pagina web, e il cursore resta dov'è", async () => {
    const links = port();
    const t = setup(links, { url: "[[Mostra#Date]]", from: 20, to: 60 });
    t.down(40, { ctrlKey: true });
    t.fire("pointermove", 90);
    t.fire("pointerup", 90);
    await settle();
    expect(links.openNote).toHaveBeenCalledExactlyOnceWith({ page: "Mostra", heading: "Date", block: null, path: "Mostra#Date" }, "Documenti/Lettera.docx");
    expect(t.range()).toEqual([0, 0]);
    const web = port();
    setup(web, { url: "https://fub.app/", from: 20, to: 60 }).down(40, { metaKey: true });
    await settle();
    expect(web.openWeb).toHaveBeenCalledExactlyOnceWith("https://fub.app/");
  });

  it("senza Ctrl, fuori dal link o accanto alla sua riga mette il cursore", async () => {
    const links = port();
    const t = setup(links, { url: "https://fub.app/", from: 20, to: 60 });
    t.down(40);
    await settle();
    expect(t.range()).toEqual([40, 40]);
    t.down(80, { ctrlKey: true });
    await settle();
    expect(t.range()).toEqual([80, 80]);
    t.down(50, { ctrlKey: true, clientY: 300 });
    await settle();
    expect(t.range()).toEqual([50, 50]);
    expect(links.openWeb).not.toHaveBeenCalled();
  });

  it("in una casella ruotata lo si prende dove si vede", async () => {
    const links = port();
    // La riga del link va da 1020 a 1060, col centro in (1040, 110): girata di 40° sale e scende.
    const t = setup(links, { url: "https://fub.app/", from: 1020, to: 1060 }, { deg: 40 });
    t.down(1056, { ctrlKey: true, clientY: 104 });
    await settle();
    expect(links.openWeb).not.toHaveBeenCalled();
    t.down(1052, { ctrlKey: true, clientY: 122 });
    await settle();
    expect(links.openWeb).toHaveBeenCalledTimes(1);
  });

  it("un indirizzo che Fub non segue resta fermo", async () => {
    const links = port();
    setup(links, { url: "javascript:alert(1)", from: 20, to: 60 }).down(40, { ctrlKey: true });
    await settle();
    expect(links.openWeb).not.toHaveBeenCalled();
    expect(links.openNote).not.toHaveBeenCalled();
  });
});
