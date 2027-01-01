// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ensureOfficeIcons, officePop, officePopOff } from "../../../kit/office-bar";
import type { DxPartContext, DxStateValue } from "../context";
import type { DocCommandState, DocSelection } from "../engine/protocol";
import { mountMini } from "./mini";
import { textColors } from "./spec";
import { barText } from "./strings";

const sel = (a: number, f: number): DocSelection =>
  ({ anchor: { story: "body", path: [0], off: a }, focus: { story: "body", path: [0], off: f } }) as unknown as DocSelection;

const box = (left: number, top: number, width: number, height: number): DOMRect => new DOMRect(left, top, width, height);

const frame = () => new Promise((r) => requestAnimationFrame(() => r(null)));

/** La mini-barra sopra un riquadro finto di 800×600, con la scelta disegnata a `rect`. */
function setup(over: { minibar?: string; rect?: DOMRect; comments?: false; unread?: true } = {}) {
  ensureOfficeIcons();
  const app = document.createElement("div");
  app.id = "app";
  if (over.minibar) app.dataset["minibar"] = over.minibar;
  const root = document.createElement("div");
  const chrome = document.createElement("div");
  const scroller = document.createElement("div");
  const stage = document.createElement("div");
  const content = document.createElement("div");
  const sels = document.createElement("div");
  sels.className = "dx-sels";
  const mark = document.createElement("i");
  mark.getBoundingClientRect = () => over.rect ?? box(300, 200, 100, 16);
  chrome.getBoundingClientRect = () => box(0, 0, 800, 600);
  sels.append(mark);
  content.append(sels);
  stage.append(content);
  scroller.append(stage);
  chrome.append(scroller);
  root.append(chrome);
  app.append(root);
  document.body.append(app);

  let selection: DocSelection | null = sel(0, 0);
  let state = { mode: "pagina", readonly: false, broken: false, tool: null, selectedObject: null } as unknown as DxStateValue;
  const first = { format: {}, disabled: [], selection: true, blank: false, link: null } as unknown as DocCommandState;
  let cmd: DocCommandState | null = over.unread ? null : first;
  let focused = true;
  const pane = new Set<() => void>();
  const states = new Set<() => void>();
  const reads = new Set<() => void>();
  const sent: [string, unknown][] = [];
  const comment = vi.fn();
  const link = vi.fn();
  const on = (set: Set<() => void>) => (listener: () => void) => (set.add(listener), () => void set.delete(listener));
  const emit = (set: Set<() => void>) => set.forEach((l) => l());
  const ctx = {
    layers: { root, chrome, stage, content },
    pane: { selection: () => selection, focused: () => focused, scroller, subscribe: on(pane) },
    state: { get: () => state, subscribe: on(states) },
  } as unknown as DxPartContext;
  const refresh = vi.fn(() => emit(reads));
  const send = (command: string, params?: unknown) => void sent.push([command, params]);
  const stop = mountMini(ctx, {
    source: { read: () => ({ cmd, readonly: state.readonly, broken: false, zoom: 1, chosen: null }), fresh: () => true, refresh, subscribe: on(reads) },
    colors: textColors(send),
    editable: () => state.mode !== "lettura" && !state.readonly && cmd !== null,
    send,
    ...(over.comments === false ? {} : { comment }),
    link,
  });
  const pointer = (type: string, init: PointerEventInit = {}) => stage.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, pointerType: "mouse", ...init }));
  return {
    root,
    scroller,
    sent,
    comment,
    link,
    stop,
    pointer,
    bar: () => chrome.querySelector<HTMLElement>(":scope > .of-mini"),
    btn: (id: string) => chrome.querySelector<HTMLElement>(`.of-mini [data-m="${id}"]`)!,
    /** Il gesto intero: giù, la scelta che il motore rende, su. */
    async drag(to: DocSelection = sel(0, 5), init: PointerEventInit = {}) {
      pointer("pointerdown", init);
      selection = to;
      emit(pane);
      pointer("pointerup", init);
      await frame();
    },
    pick: (to: DocSelection) => {
      selection = to;
      emit(pane);
    },
    engine: (next: Partial<DocCommandState>) => {
      cmd = { ...(cmd ?? first), ...next };
      emit(reads);
    },
    set: (next: Partial<DxStateValue>) => {
      state = { ...state, ...next };
      emit(states);
    },
    blur: () => {
      focused = false;
    },
  };
}

beforeEach(() => vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(200));
afterEach(() => {
  officePopOff();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("la mini-barra del documento", () => {
  it("nasce quando il mouse lascia una scelta, centrata e sopra", async () => {
    const t = setup();
    t.pick(sel(0, 5));
    await frame();
    expect(t.bar()).toBeNull();
    await t.drag(sel(0, 6));
    const bar = t.bar()!;
    expect(bar.getAttribute("role")).toBe("toolbar");
    expect(bar.getAttribute("aria-label")).toBe(barText("mini"));
    expect([bar.style.left, bar.style.top]).toEqual(["250px", "158px"]);
    expect([...bar.querySelectorAll("button")].map((b) => b.dataset["m"])).toEqual(["b", "i", "u", "hl", "ink", "cm", "link"]);
    for (const b of bar.querySelectorAll("button")) expect([b.childElementCount, b.tabIndex]).toEqual([1, -1]);
  });

  it("senza un pannello dei commenti manca solo il loro pulsante", async () => {
    const t = setup({ comments: false });
    await t.drag(sel(0, 6));
    expect([...t.bar()!.querySelectorAll("button")].map((b) => b.dataset["m"])).toEqual(["b", "i", "u", "hl", "ink", "link"]);
  });

  it("senza posto sopra va sotto, e non esce dai lati", async () => {
    const t = setup({ rect: box(0, 20, 40, 16) });
    await t.drag();
    expect([t.bar()!.style.left, t.bar()!.style.top]).toEqual(["8px", "44px"]);
  });

  it("aspetta la scelta del gesto: un clic dentro quella di prima non la mostra", async () => {
    const t = setup();
    t.pick(sel(0, 5));
    t.pointer("pointerdown");
    t.pointer("pointerup");
    await frame();
    expect(t.bar()).toBeNull();
    t.pick(sel(2, 2));
    t.engine({});
    await frame();
    expect(t.bar()).toBeNull();
  });

  it("col doppio clic aspetta la parola, anche se prima passa un cursore chiuso", async () => {
    const t = setup();
    // Il secondo clic mette il cursore e poi chiede la parola: fra i due il riquadro ha un cursore chiuso.
    t.pointer("pointerdown");
    t.pick(sel(2, 2));
    t.pointer("pointerup");
    t.engine({});
    await frame();
    expect(t.bar()).toBeNull();
    t.pick(sel(0, 5));
    t.engine({});
    await frame();
    expect(t.bar()).not.toBeNull();
  });

  it("appena aperto il documento aspetta la prima risposta del motore", async () => {
    const t = setup({ unread: true });
    t.pointer("pointerdown");
    t.pick(sel(2, 2));
    t.pointer("pointerup");
    t.set({ hf: true } as Partial<DxStateValue>);
    await frame();
    expect(t.bar()).toBeNull();
    t.pick(sel(0, 5));
    t.engine({});
    await frame();
    expect(t.bar()).not.toBeNull();
  });

  it("dopo un clic, una scelta fatta da tastiera o dal vassoio non la mostra", async () => {
    const gesti: ((t: ReturnType<typeof setup>) => void)[] = [
      (t) => t.root.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", shiftKey: true, bubbles: true })),
      () => document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerType: "mouse" })),
    ];
    for (const gesto of gesti) {
      const t = setup();
      t.pointer("pointerdown");
      t.pick(sel(2, 2));
      t.pointer("pointerup");
      t.engine({});
      await frame();
      gesto(t);
      t.pick(sel(2, 4));
      t.engine({});
      await frame();
      expect(t.bar()).toBeNull();
      t.stop();
      document.body.replaceChildren();
    }
  });

  it("non nasce col dito, sui soli spazi, in Lettura, senza fuoco o se l'impostazione la toglie", async () => {
    const touch = setup();
    await touch.drag(sel(0, 5), { pointerType: "touch" });
    expect(touch.bar()).toBeNull();
    const spaces = setup();
    spaces.engine({ blank: true });
    await spaces.drag();
    expect(spaces.bar()).toBeNull();
    const reading = setup();
    reading.set({ mode: "lettura" });
    await reading.drag();
    expect(reading.bar()).toBeNull();
    const away = setup();
    away.blur();
    await away.drag();
    expect(away.bar()).toBeNull();
    for (const minibar of ["menu", "off"]) {
      const none = setup({ minibar });
      await none.drag();
      expect(none.bar()).toBeNull();
      document.body.replaceChildren();
    }
  });

  it("se ne va quando si scorre, si chiude la scelta, si prende uno strumento o esce il fuoco", async () => {
    const gone: ((t: ReturnType<typeof setup>) => void)[] = [
      (t) => t.scroller.dispatchEvent(new Event("scroll")),
      (t) => t.pick(sel(3, 3)),
      (t) => t.set({ tool: "penna" } as Partial<DxStateValue>),
      (t) => t.pointer("pointerdown"),
      (t) => t.root.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: document.body })),
      (t) => t.stop(),
    ];
    for (const leave of gone) {
      const t = setup();
      await t.drag();
      expect(t.bar()).not.toBeNull();
      leave(t);
      await frame();
      expect(t.bar()).toBeNull();
      document.body.replaceChildren();
    }
  });

  it("lascia il posto a un riquadro aperto e poi torna", async () => {
    const t = setup();
    await t.drag();
    officePop(t.root, () => {});
    t.engine({});
    await frame();
    expect(t.bar()).toBeNull();
    officePopOff();
    t.engine({});
    await frame();
    expect(t.bar()).not.toBeNull();
  });

  it("dà i comandi del motore e mostra premuto e spento", async () => {
    const t = setup();
    await t.drag();
    expect(t.btn("b").getAttribute("aria-pressed")).toBe("false");
    t.btn("b").click();
    t.btn("hl").click();
    t.btn("ink").click();
    expect(t.sent).toEqual([
      ["format.bold", undefined],
      ["format.highlight", { color: "yellow" }],
      ["format.color", { color: "D93A2B" }],
    ]);
    t.sent.length = 0;
    t.engine({ format: { bold: true, highlight: "FFFF00", color: "D93A2B" }, disabled: ["format.italic"] });
    await frame();
    expect(t.btn("b").getAttribute("aria-pressed")).toBe("true");
    expect(t.btn("i").getAttribute("aria-disabled")).toBe("true");
    t.btn("i").click();
    // Già dati: il secondo clic li toglie.
    t.btn("hl").click();
    t.btn("ink").click();
    expect(t.sent).toEqual([["format.highlight", { color: "none" }], ["format.color", { color: "auto" }]]);
  });

  it("il commento la chiude; il mouse non toglie il fuoco al documento", async () => {
    const t = setup();
    await t.drag();
    const down = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    t.btn("cm").dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    t.btn("cm").click();
    expect(t.comment).toHaveBeenCalledOnce();
    expect(t.bar()).toBeNull();
  });

  it("il link la chiude e il suo modulo nasce dov'era il pulsante", async () => {
    const t = setup();
    await t.drag();
    t.btn("link").click();
    expect(t.link).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ width: expect.any(Number) }));
    expect(t.bar()).toBeNull();
    expect(t.sent).toEqual([]);
  });
});
