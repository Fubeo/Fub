// @vitest-environment happy-dom
// La riga «Trova» (T27) sopra un documento finto: quando si cerca, che cosa si
// sceglie, che cosa si sostituisce. Che i risultati siano giusti lo prova il
// motore (`crates/fub-docx-wasm/tests/find.rs`).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPartContext, type DxStateValue } from "../context";
import type { DocFound, DocPos, DocSelection } from "../engine/protocol";
import { FIND_QUIET_MS, mount } from "./find";

const notify = vi.hoisted(() => vi.fn());
vi.mock("../../../ui/notify", () => ({ notify }));

const at = (off: number): DocPos => ({ story: { k: "body" }, path: [0], off }) as unknown as DocPos;
const span = (from: number, to = from): DocSelection => ({ anchor: at(from), focus: at(to) });
const off = (pos: DocPos): number => (pos as unknown as { off: number }).off;

function setup(text: string, state: Partial<DxStateValue> = {}) {
  document.body.innerHTML = '<div class="root"><div class="content"><div class="dx-hits"></div></div><div class="chrome"></div><div class="stage"><textarea></textarea></div></div>';
  const q = <T extends HTMLElement>(sel: string): T => document.querySelector<T>(sel)!;
  const live = {
    text,
    selection: span(0),
    selected: null as string | null,
    revision: 1,
    answer: null as null | ((found: DocFound) => Promise<DocFound>),
  };
  const docListeners = new Set<(opened: boolean) => void>();
  const paneListeners = new Set<() => void>();
  const changed = (next: string): void => {
    live.text = next;
    live.revision += 1;
    for (const listener of [...docListeners]) listener(false);
  };
  const found = (word: string, from: DocPos | null): DocFound => {
    const hits: { start: DocPos; end: DocPos; rects: { page: number; x: number; y: number; w: number; h: number }[] }[] = [];
    for (let i = live.text.indexOf(word); i >= 0; i = live.text.indexOf(word, i + word.length)) {
      hits.push({ start: at(i), end: at(i + word.length), rects: [{ page: 0, x: i, y: 10, w: word.length, h: 10 }] });
    }
    const next = hits.findIndex((hit) => off(hit.start) >= (from ? off(from) : 0));
    return { hits, total: hits.length, next: hits.length === 0 ? null : Math.max(0, next), revision: live.revision } as unknown as DocFound;
  };
  const doc = {
    busy: vi.fn(() => false),
    find: vi.fn((word: string, from: DocPos | null) => {
      const answer = found(word, from);
      return live.answer ? live.answer(answer) : Promise.resolve(answer);
    }),
    state: vi.fn(async () => ({ selected: live.selected, revision: live.revision })),
    caret: vi.fn(async () => {}),
    undo: vi.fn(async () => {}),
    cmd: vi.fn(async (command: string, p: { text: string; with: string }, options: { selection: DocSelection | (() => Promise<DocSelection>) }) => {
      const chosen = typeof options.selection === "function" ? await options.selection() : options.selection;
      const n = live.text.split(p.text).length - 1;
      if (command === "edit.replaceAll") {
        changed(live.text.split(p.text).join(p.with));
        return { result: { replaced: n }, revision: live.revision };
      }
      const from = off(chosen.anchor);
      live.selection = span(from + p.with.length);
      changed(live.text.slice(0, from) + p.with + live.text.slice(off(chosen.focus)));
      return { result: { replaced: 1, remaining: n - 1, selected: n > 1 }, revision: live.revision };
    }),
    subscribe: (listener: (opened: boolean) => void) => {
      docListeners.add(listener);
      return () => docListeners.delete(listener);
    },
  };
  const scroller = { scrollTop: 0, clientHeight: 400, scrollTo: vi.fn() };
  const pane = {
    selection: () => live.selection,
    setSelection: vi.fn((next: DocSelection) => {
      live.selection = next;
      for (const listener of [...paneListeners]) listener();
    }),
    view: () => ({ u: 1, tops: [0], widths: [600], heights: [800] }),
    scroller,
    subscribe: (listener: () => void) => {
      paneListeners.add(listener);
      return () => paneListeners.delete(listener);
    },
  };
  const handle = createPartContext({
    doc: doc as never,
    file: {} as never,
    pane: pane as never,
    painter: {} as never,
    layers: { root: q(".root"), content: q(".content"), chrome: q(".chrome"), stage: q(".stage"), ime: q("textarea") } as never,
    shell: { requestMode: vi.fn(), requestLook: vi.fn(), showPanel: vi.fn() },
    initial: { mode: "pagina", readonly: false, broken: null, ...state } as unknown as DxStateValue,
    dev: true,
  });
  expect(handle.mountParts([{ name: "find", mount }])).toEqual([]);
  const ctx = handle.context;
  const input = () => q<HTMLInputElement>(".of-fr:not(.of-fr2) .of-fi");
  return {
    ctx, doc, pane, live, scroller, handle, changed, input, q,
    open: () => handle.offers.find(),
    count: () => q(".of-fn").textContent,
    button: (f: string) => q<HTMLButtonElement>(`[data-f="${f}"]`),
    boxes: () => [...document.querySelectorAll<HTMLElement>(".dx-hits > .dx-r")].map((box) => box.hasAttribute("data-cur")),
    chosen: () => [off(live.selection.anchor), off(live.selection.focus)],
    type: async (word: string) => {
      input().value = word;
      input().dispatchEvent(new Event("input", { bubbles: true }));
      await vi.advanceTimersByTimeAsync(FIND_QUIET_MS);
    },
  };
}

const press = (target: EventTarget, key: string, mods: KeyboardEventInit = {}): KeyboardEvent => {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...mods });
  target.dispatchEvent(event);
  return event;
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  notify.mockClear();
  document.body.replaceChildren();
});

describe("cercare", () => {
  it("aspetta che la tastiera stia ferma, poi sceglie il primo risultato dal cursore e li segna tutti", async () => {
    const t = setup("uno due uno tre uno");
    t.live.selection = span(5);
    expect(t.open()).toBe(true);
    expect(document.activeElement).toBe(t.input());
    t.input().value = "un";
    t.input().dispatchEvent(new Event("input", { bubbles: true }));
    expect(t.count()).toBe("");
    await t.type("uno");
    expect(t.doc.find).toHaveBeenCalledTimes(1);
    expect(t.chosen()).toEqual([8, 11]);
    expect(t.boxes()).toEqual([false, true, false]);
    expect(t.count()).toMatch(/2.*3/);
    expect(t.doc.caret).toHaveBeenCalled();
  });

  it("Invio va avanti e ricomincia, Maiusc Invio torna indietro", async () => {
    const t = setup("uno due uno");
    t.open();
    await t.type("uno");
    expect(t.chosen()).toEqual([0, 3]);
    press(t.input(), "Enter");
    expect(t.chosen()).toEqual([8, 11]);
    press(t.input(), "Enter");
    expect(t.chosen()).toEqual([0, 3]);
    press(t.input(), "Enter", { shiftKey: true });
    expect(t.chosen()).toEqual([8, 11]);
    expect(t.doc.find).toHaveBeenCalledTimes(1);
  });

  it("con delle lettere in fila si sostituisce il risultato dov'è finito, o niente", async () => {
    const t = setup("uno due uno");
    t.open();
    await t.type("uno");
    press(t.input(), "h", { ctrlKey: true });
    const replace = t.q<HTMLInputElement>(".of-fr2 .of-fi");
    replace.value = "sei";
    // Il motore ha già le lettere scritte prima, la riga di Trova non ancora.
    t.doc.busy.mockReturnValue(true);
    t.live.text = "ab uno due uno";
    press(replace, "Enter");
    await vi.advanceTimersByTimeAsync(FIND_QUIET_MS);
    expect(t.live.text).toBe("ab sei due uno");

    t.live.text = "uno ab sei due uno";
    press(replace, "Enter");
    await vi.advanceTimersByTimeAsync(FIND_QUIET_MS);
    expect(t.live.text).toBe("uno ab sei due uno");
  });

  it("la risposta di una parola vecchia non prende il posto della nuova", async () => {
    const t = setup("uno due");
    t.open();
    let late = (): void => {};
    t.live.answer = (found) => new Promise((resolve) => {
      late = () => resolve(found);
    });
    await t.type("uno");
    t.live.answer = null;
    await t.type("due");
    late();
    await vi.advanceTimersByTimeAsync(0);
    expect(t.chosen()).toEqual([4, 7]);
  });

  it("la parola scelta nel testo è quella che si cerca; ciò che si scrive intanto vince", async () => {
    const t = setup("uno due uno");
    t.live.selection = span(4, 7);
    t.live.selected = "due";
    t.open();
    await vi.advanceTimersByTimeAsync(0);
    expect(t.input().value).toBe("due");
    expect(t.chosen()).toEqual([4, 7]);

    const u = setup("uno due uno");
    u.live.selection = span(4, 7);
    u.live.selected = "due";
    u.open();
    await u.type("uno");
    expect(u.input().value).toBe("uno");
  });

  it("se il documento cambia, il conto si rifà senza muovere il cursore, una ricerca alla volta", async () => {
    const t = setup("uno due uno");
    t.open();
    await t.type("uno");
    t.pane.setSelection.mockClear();
    const answers: (() => void)[] = [];
    t.live.answer = (found) => new Promise((resolve) => answers.push(() => resolve(found)));
    t.changed("uno due uno uno");
    t.changed("uno due uno uno uno");
    expect(t.doc.find).toHaveBeenCalledTimes(2);
    answers[0]!();
    await vi.advanceTimersByTimeAsync(0);
    expect(t.doc.find).toHaveBeenCalledTimes(3);
    answers[1]!();
    await vi.advanceTimersByTimeAsync(0);
    expect(t.count()).toMatch(/1.*4/);
    expect(t.pane.setSelection).not.toHaveBeenCalled();
  });

  it("un risultato fuori vista ci viene portato", async () => {
    const t = setup("uno");
    t.scroller.scrollTop = 900;
    t.open();
    await t.type("uno");
    expect(t.scroller.scrollTo).toHaveBeenCalledWith(expect.objectContaining({ top: 10 - 400 * 0.35 }));
  });

  it("se il motore non risponde lo dice, e i segni vecchi se ne vanno", async () => {
    const t = setup("uno");
    t.open();
    await t.type("uno");
    t.live.answer = () => Promise.reject(new Error("guasto"));
    await t.type("un");
    expect(notify).toHaveBeenCalledWith(expect.any(String), "guasto", undefined, expect.anything());
    expect(t.boxes()).toEqual([]);
  });
});

describe("sostituire", () => {
  it("Ctrl H apre anche la seconda riga, e non nella shell", () => {
    const t = setup("uno");
    const event = press(t.ctx.layers.ime, "h", { ctrlKey: true });
    expect(event.defaultPrevented).toBe(true);
    expect(t.q(".of-fr2").hidden).toBe(false);
  });

  it("sostituisce il risultato segnato anche se il cursore è altrove, e passa al seguente", async () => {
    const t = setup("uno due uno");
    press(t.ctx.layers.ime, "h", { ctrlKey: true });
    await t.type("uno");
    t.live.selection = span(6);
    t.q<HTMLInputElement>(".of-fr2 .of-fi").value = "sei";
    t.button("one").click();
    await vi.advanceTimersByTimeAsync(0);
    expect(t.live.text).toBe("sei due uno");
    expect(t.chosen()).toEqual([8, 11]);
    expect(t.boxes()).toEqual([true]);
  });

  it("«Tutto» dice quante, e «Annulla» vale finché è l'ultima modifica", async () => {
    const t = setup("uno due uno");
    press(t.ctx.layers.ime, "h", { ctrlKey: true });
    await t.type("uno");
    t.button("all").focus();
    t.button("all").click();
    await vi.advanceTimersByTimeAsync(0);
    expect(document.activeElement).toBe(t.input());
    expect(t.live.text).toBe(" due ");
    const [message, , action] = notify.mock.calls[0] as unknown as [string, string, { run: () => void }];
    expect(message).toContain("2");
    action.run();
    await vi.advanceTimersByTimeAsync(0);
    expect(t.doc.undo).toHaveBeenCalledTimes(1);
    t.changed("altro");
    action.run();
    await vi.advanceTimersByTimeAsync(0);
    expect(t.doc.undo).toHaveBeenCalledTimes(1);
  });

  it("in Lettura si cerca soltanto; tornando a scrivere la riga resta con la sua parola", async () => {
    const t = setup("uno due uno", { mode: "lettura" });
    press(t.ctx.layers.ime, "h", { ctrlKey: true });
    await t.type("uno");
    expect(t.button("rep").hidden).toBe(true);
    expect(t.q(".of-fr2").hidden).toBe(true);
    t.ctx.state.set({ mode: "pagina" });
    await vi.advanceTimersByTimeAsync(0);
    expect(document.querySelectorAll(".of-find")).toHaveLength(1);
    expect(t.button("rep").hidden).toBe(false);
    expect(t.input().value).toBe("uno");
    expect(t.count()).toMatch(/1.*2/);
  });
});

describe("chiudere", () => {
  it("Esc toglie riga e segni e torna al testo, senza arrivare alla shell", async () => {
    const t = setup("uno");
    t.open();
    await t.type("uno");
    const shell = vi.fn();
    document.body.addEventListener("keydown", shell, { once: true });
    press(t.input(), "Escape");
    expect(shell).not.toHaveBeenCalled();
    document.body.removeEventListener("keydown", shell);
    expect(document.querySelector(".of-find")).toBeNull();
    expect(t.boxes()).toEqual([]);
    expect(document.activeElement).toBe(t.ctx.layers.ime);
    expect(t.chosen()).toEqual([0, 3]);
  });

  it("smontata, non resta niente e non si apre più", async () => {
    const t = setup("uno");
    t.open();
    await t.type("uno");
    t.handle.close();
    expect(document.querySelector(".of-find")).toBeNull();
    expect(t.open()).toBe(false);
    press(t.ctx.layers.root, "h", { ctrlKey: true });
    expect(document.querySelector(".of-find")).toBeNull();
  });
});
