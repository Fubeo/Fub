// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ActionRef } from "../host/contract";
import { createManualDriver, setMotionDriver } from "../moto/driver";
import * as commands from "./commands";
import { customRenderer, registerCustomRenderer } from "./custom";
import { registerIcon } from "./icons";
import { mountTree } from "./node";
import {
  DESK_NS,
  registerDeskBoardRenderer,
  renderDeskBoard,
  type DeskBoardPayload,
} from "./desk-board";

const setViewState = vi.fn(async (_key: string, _value: unknown) => {});
const viewState = vi.fn(async (_key: string) => null);

vi.mock("../host/ipc", () => ({
  api: {
    viewState: (key: string) => viewState(key),
    setViewState: (key: string, value: unknown) => setViewState(key, value),
  },
}));

function makePayload(overrides: Partial<DeskBoardPayload> = {}): DeskBoardPayload {
  const act = (action: string, payload?: unknown): ActionRef => ({
    action,
    payload: payload ?? null,
  });
  return {
    v: 1,
    desk: "main",
    head: {
      today: "2026-11-12",
      week: 46,
      daily: { doc: "Daily/2026-11-12.md", title: "2026-11-12" },
      daily_action: act("desk.day", { date: "2026-11-12" }),
      late: 2,
      today_open: 1,
    },
    cols: [
      [
        {
          tile: "pinned",
          hide: act("desk.hide", { tile: "pinned" }),
          drop: [
            [act("desk.move", { tile: "pinned", col: 0, to: 0 })],
            [
              act("desk.move", { tile: "pinned", col: 1, to: 0 }),
              act("desk.move", { tile: "pinned", col: 1, to: 1 }),
            ],
          ],
          n: 1,
          data: {
            items: [
              {
                doc: "a.md",
                title: "<b>Sicuro</b>",
                excerpt: "Nota importante",
                folder: "Lavoro",
                open: act("desk.open", { doc: "a.md" }),
              },
            ],
            more: 0,
          },
        },
        {
          tile: "tasks",
          hide: act("desk.hide", { tile: "tasks" }),
          drop: [
            [
              act("desk.move", { tile: "tasks", col: 0, to: 0 }),
              act("desk.move", { tile: "tasks", col: 0, to: 1 }),
            ],
            [act("desk.move", { tile: "tasks", col: 1, to: 0 })],
          ],
          n: 3,
          data: {
            late: [
              {
                text: "Scaduto",
                doc: "t.md",
                title: "Todo",
                at: 1,
                day: "2026-11-10",
                late: true,
                done: false,
                toggle: act("desk.toggle", { doc: "t.md", at: 1 }),
                open: act("desk.open", { doc: "t.md" }),
              },
            ],
            today: [],
            more: 0,
            unread: 0,
            unserved: false,
            failed: false,
          },
        },
      ],
      [
        {
          tile: "base",
          hide: act("desk.hide", { tile: "base" }),
          drop: [
            [act("desk.move", { tile: "base", col: 0, to: 0 })],
            [act("desk.move", { tile: "base", col: 1, to: 0 })],
          ],
          n: null,
          data: {
            chosen: { doc: "Libri.base", title: "Libri" },
            missing: null,
            no_files: false,
            choices: [{ doc: "Libri.base", title: "Libri" }],
            set: act("desk.base"),
            open: act("desk.open", { doc: "Libri.base" }),
          },
        },
      ],
    ],
    hidden: [
      {
        tile: "recent",
        show: [
          act("desk.show", { tile: "recent", col: 0 }),
          act("desk.show", { tile: "recent", col: 1 }),
        ],
      },
    ],
    ...overrides,
  };
}

describe("desk-board (T12)", () => {
  afterEach(() => {
    vi.useRealTimers();
    setViewState.mockClear();
    viewState.mockClear();
    document.body.innerHTML = "";
  });

  it("rejects v !== 1 payloads so customRenderer falls back", () => {
    registerDeskBoardRenderer();
    expect(customRenderer(DESK_NS, { v: 2, desk: "x", cols: [[], []], hidden: [] })).toBeUndefined();
    expect(customRenderer(DESK_NS, makePayload())).toBeDefined();
  });

  it("renders head summary, escapes HTML titles, toggles tasks, moves tile with Ctrl+Shift+Right, mounts/tears down fub:base, and restores hidden tile", () => {
    const baseTeardown = vi.fn();
    registerCustomRenderer(
      "fub:base",
      (host) => {
        const el = document.createElement("div");
        el.className = "fake-base-view";
        host.append(el);
        return baseTeardown;
      },
      () => true,
    );

    const actions: ActionRef[] = [];
    const onAction = (ref: ActionRef) => actions.push(ref);
    const { element, teardown } = renderDeskBoard(makePayload(), onAction);
    document.body.append(element);

    // Testata: 1 compito per oggi · 2 in ritardo · la nota di oggi c'è già
    const lead = element.querySelector(".d-lead")!.textContent!;
    expect(lead).toContain("1 compito per oggi");
    expect(lead).toContain("2 in ritardo");
    expect(lead).toContain("la nota di oggi c'è già");

    // Titolo con <b> resta testo puro (nessun tag <b> figlio del titolo)
    const cardTitle = element.querySelector(".d-card-h b")!;
    expect(cardTitle.textContent).toBe("<b>Sicuro</b>");
    expect(cardTitle.querySelector("b")).toBeNull();

    // Click su .d-task invoca desk.toggle
    element.querySelector<HTMLElement>(".d-task")!.click();
    expect(actions.some((a) => a.action === "desk.toggle")).toBe(true);

    // Ctrl+Shift+ArrowRight su pinned invoca drop[1][0]
    const pinnedGrip = element.querySelector<HTMLElement>('.tile[data-tile="pinned"] .box-grip')!;
    pinnedGrip.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "ArrowRight",
        ctrlKey: true,
        shiftKey: true,
        bubbles: true,
      }),
    );
    expect(actions.some((a) => a.action === "desk.move" && (a.payload as { col: number }).col === 1)).toBe(true);

    // Base vera montata e smontata al teardown
    expect(element.querySelector(".fake-base-view")).not.toBeNull();

    // Rimetti sceglie la colonna più corta (entrambe 0px in happy-dom → col 0)
    element.querySelector<HTMLButtonElement>('[data-desk-show="recent"]')!.click();
    expect(actions.some((a) => a.action === "desk.show")).toBe(true);

    teardown();
    expect(baseTeardown).toHaveBeenCalledTimes(1);
  });

  const board = (payload = makePayload()) => {
    const made = renderDeskBoard(payload, () => {});
    document.body.append(made.element);
    return made;
  };
  const task = (over: object) => ({
    text: "Compito",
    doc: "t.md",
    title: "Todo",
    at: 2,
    day: "2026-11-12",
    late: false,
    done: false,
    toggle: { action: "desk.toggle", payload: null },
    open: { action: "desk.open", payload: null },
    ...over,
  });
  const withTasks = (late: object[], today: object[]): DeskBoardPayload => {
    const payload = makePayload();
    Object.assign(payload.cols[0][1]!.data as object, { late, today });
    return payload;
  };

  it("righe e schede portano il foglio davanti al nome", () => {
    const payload = makePayload();
    const pinned = payload.cols[0][0]!;
    const items = [{ doc: "r.md", title: "Recente", folder: "Casa", at: 0, open: { action: "desk.open", payload: null } }];
    Object.assign(payload.cols[0], { 1: { ...pinned, tile: "recent", data: { items } } });
    const made = board(payload);
    expect(made.element.querySelectorAll(".d-card-h > svg")).toHaveLength(1);
    expect(made.element.querySelectorAll(".d-row > svg")).toHaveLength(1);
    made.teardown();
  });

  it("un compito in ritardo dice il giorno a parole, e «Oggi» c'è solo per staccarlo dai ritardi", () => {
    const forget = registerIcon("check", ["M5.5 12.5l4.25 4.25L18.5 7.5"]);
    const subs = (el: HTMLElement) => [...el.querySelectorAll(".d-sub")].map((x) => x.textContent);
    const both = board(withTasks([task({ day: "2026-11-11", late: true })], [task({ done: true })]));
    expect(both.element.querySelector(".late")!.textContent).toBe("ieri");
    expect(subs(both.element)).toEqual(["In ritardo", "Oggi"]);
    // La spunta c'è sempre, e la mostra il CSS: così può comparire senza ridisegno.
    expect(both.element.querySelectorAll(".row-box > svg")).toHaveLength(2);
    expect(both.element.querySelectorAll(".row-box[data-on]")).toHaveLength(1);
    both.teardown();
    const only = board(withTasks([], [task({})]));
    expect(subs(only.element)).toEqual([]);
    only.teardown();
    forget();
  });

  it("la scorciatoia la porta solo «Apri una nota»", () => {
    const entry = (id: string, binding: string) => ({ id, title: id, binding, run: () => {} }) as never;
    const all = vi
      .spyOn(commands, "allCommands")
      .mockReturnValue([entry("shell.note.new", "Mod+N"), entry("note.from_template", "Mod+T"), entry("shell.switcher", "Mod+O")]);
    const { element, teardown } = board();
    const acts = [...element.querySelectorAll<HTMLElement>(".d-act")];
    expect(acts).toHaveLength(4);
    expect(acts.map((x) => x.querySelector("kbd") !== null)).toEqual([false, false, false, true]);
    teardown();
    all.mockRestore();
  });

  it("il divisore corre fino a metà, ma la misura salvata è già quella d'arrivo; chiudere non la perde", async () => {
    const driver = createManualDriver();
    setMotionDriver(driver);
    const { element, teardown } = board();
    const split = element.querySelector<HTMLElement>(".d-split")!;
    const shown = () => Number(element.querySelector<HTMLElement>(".d-board")!.style.getPropertyValue("--dsplit"));
    const arrow = () => split.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    arrow();
    driver.advance(50);
    expect(shown()).toBeGreaterThan(0.5);
    expect(shown()).toBeLessThan(0.54);
    // Il secondo passo si somma al primo, non a dov'è arrivata la corsa.
    arrow();
    expect(split.getAttribute("aria-valuenow")).toBe("58");
    driver.advance(3000);
    expect(shown()).toBeCloseTo(0.58, 4);

    split.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    driver.advance(50);
    expect(shown()).toBeGreaterThan(0.5);
    expect(shown()).toBeLessThan(0.58);
    teardown();
    // Si scrive dopo aver letto le misure salvate, anche a Scrivania chiusa.
    await vi.waitFor(() =>
      expect(setViewState).toHaveBeenLastCalledWith("desk.sizes", { v: 1, split: 0.5, h: {} }));
    setMotionDriver(null);
  });

  it("l'altezza scelta da tastiera corre con la molla, e il passo dopo parte da quella scelta", () => {
    const driver = createManualDriver();
    setMotionDriver(driver);
    const { element, teardown } = board();
    const tile = element.querySelector<HTMLElement>('.tile[data-tile="pinned"]')!;
    Object.defineProperty(tile, "offsetHeight", {
      // A metà corsa si vede 205; a riposo, l'altezza scelta.
      get: () => (driver.plays.some((x) => x.state === "running") ? 205 : parseFloat(tile.style.getPropertyValue("--h")) || 200),
    });
    const key = (name: string) =>
      tile.querySelector(".box-size")!.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true }));
    key("ArrowDown");
    const frames = driver.plays[0]!.keyframes;
    expect(frames[0]).toMatchObject({ height: "200px" });
    expect(frames[frames.length - 1]).toMatchObject({ height: "216px" });
    key("ArrowDown");
    expect(tile.style.getPropertyValue("--h")).toBe("232px");
    expect(driver.plays[1]!.keyframes[0]).toMatchObject({ height: "205px" });
    teardown();
    expect(driver.plays.some((x) => x.state === "running")).toBe(false);
    setMotionDriver(null);
  });

  it("spostato da tastiera, il riquadro ridisegnato tiene il fuoco sulla stessa presa", async () => {
    registerDeskBoardRenderer();
    const host = document.createElement("div");
    document.body.append(host);
    const act = (): void => {};
    const show = (payload: DeskBoardPayload) =>
      mountTree(host, { node: "custom", ns: DESK_NS, payload, fallback: [] }, act);
    const at = (tile: string, part: string) => host.querySelector<HTMLElement>(`.tile[data-tile="${tile}"] ${part}`)!;
    show(makePayload());
    const old = at("pinned", ".box-grip");
    old.focus();
    const [left, right] = makePayload().cols;
    const moved = makePayload({ cols: [[...left].reverse(), right] });
    show(moved);
    await Promise.resolve();
    expect(old.isConnected).toBe(false);
    expect(document.activeElement).toBe(at("pinned", ".box-grip"));

    // Il bordo dell'altezza lo ritrova anche lui; chi è altrove ci resta.
    at("tasks", ".box-size").focus();
    show(makePayload());
    await Promise.resolve();
    expect(document.activeElement).toBe(at("tasks", ".box-size"));
    const outside = document.createElement("button");
    document.body.append(outside);
    outside.focus();
    show(moved);
    await Promise.resolve();
    expect(document.activeElement).toBe(outside);
    show(makePayload());
    host.remove();
    outside.remove();
  });

  it("il bordo in basso dice l'altezza che il riquadro ha", async () => {
    viewState.mockResolvedValueOnce({ v: 1, split: 0.5, h: { pinned: 300 } } as never);
    const { element, teardown } = board();
    const tile = element.querySelector<HTMLElement>('.tile[data-tile="pinned"]')!;
    Object.defineProperty(tile, "offsetHeight", {
      get: () => parseFloat(tile.style.getPropertyValue("--h")) || 240,
    });
    const size = tile.querySelector<HTMLElement>(".box-size")!;
    const key = (name: string) => size.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true }));
    await vi.waitFor(() => expect(size.getAttribute("aria-valuenow")).toBe("300"));
    key("ArrowDown");
    expect(size.getAttribute("aria-valuenow")).toBe("316");
    key("Home");
    expect(size.getAttribute("aria-valuenow")).toBe("76");
    key("End");
    expect(size.getAttribute("aria-valuenow")).toBe("240");
    teardown();
  });

  it("ciò che resta fuori si accorda: note al femminile, compiti al maschile", () => {
    const said = (tile: string, more: number) => {
      const payload = makePayload();
      for (const each of payload.cols[0]) Object.assign(each.data as object, { more });
      const { element, teardown } = board(payload);
      const text = element.querySelector(`.tile[data-tile="${tile}"] .d-more`)!.textContent;
      teardown();
      element.remove();
      return text;
    };
    expect(said("pinned", 3)).toBe("e altre 3");
    expect(said("pinned", 1)).toBe("e un'altra");
    expect(said("tasks", 3)).toBe("e altri 3");
    expect(said("tasks", 1)).toBe("e un altro");
    const unread = (n: number) => {
      const payload = makePayload();
      Object.assign(payload.cols[0][1]!.data as object, { unread: n });
      const { element, teardown } = board(payload);
      const text = element.querySelector('.tile[data-tile="tasks"] .d-more')!.textContent;
      teardown();
      return text;
    };
    expect(unread(2)).toBe("Altre 2 note con scadenze non lette.");
    expect(unread(1)).toBe("Un'altra nota con scadenze non letta.");
  });

  it("la presa apre il menu anche col clic di Invio, Spazio e lettori di schermo, che non ha puntatore", () => {
    const { element, teardown } = board();
    const grip = element.querySelector<HTMLElement>('.tile[data-tile="pinned"] .box-grip')!;
    grip.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
    expect(document.querySelector('[role="menu"]')).toBeNull();
    grip.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 0 }));
    expect(document.querySelector('[role="menu"]')).not.toBeNull();
    teardown();
  });

  it("smontare la Scrivania durante il ridimensionamento di un riquadro non salva nulla e pulisce #app", () => {
    const app = document.createElement("div");
    app.id = "app";
    document.body.append(app);
    const { element, teardown } = renderDeskBoard(makePayload(), () => {});
    app.append(element);

    const tile = element.querySelector<HTMLElement>('.tile[data-tile="pinned"]')!;
    const size = tile.querySelector<HTMLElement>(".box-size")!;
    size.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, clientY: 200, pointerId: 1 }));
    window.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientY: 280, pointerId: 1 }));
    expect(app.dataset.resizing).toBe("b");
    expect(tile.dataset.sizing).toBe("");

    teardown();
    expect(app.dataset.resizing).toBeUndefined();
    expect(tile.dataset.sizing).toBeUndefined();
    expect(setViewState).not.toHaveBeenCalled();

    window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, clientY: 280, pointerId: 1 }));
    expect(setViewState).not.toHaveBeenCalled();
  });

  it("smontare la Scrivania durante il trascinamento del divisore non salva nulla e pulisce #app", () => {
    const app = document.createElement("div");
    app.id = "app";
    document.body.append(app);
    const { element, teardown } = renderDeskBoard(makePayload(), () => {});
    app.append(element);

    const boardEl = element.querySelector<HTMLElement>(".d-board")!;
    boardEl.getBoundingClientRect = () => new DOMRect(0, 0, 800, 600);
    const split = element.querySelector<HTMLElement>(".d-split")!;
    split.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, clientX: 400, pointerId: 1 }));
    split.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: 300, pointerId: 1 }));
    expect(app.dataset.resizing).toBe("");
    expect(split.dataset.drag).toBe("");

    teardown();
    expect(app.dataset.resizing).toBeUndefined();
    expect(split.dataset.drag).toBeUndefined();
    expect(setViewState).not.toHaveBeenCalled();

    split.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, clientX: 300, pointerId: 1 }));
    expect(setViewState).not.toHaveBeenCalled();
  });

  it("il divisore trascinato a metà non diventa la misura scelta: né per chi ridisegna, né per ciò che si scrive", async () => {
    const { element, memory, teardown } = renderDeskBoard(makePayload(), () => {});
    document.body.append(element);
    await vi.waitFor(() => expect(memory().sizes).not.toBeNull());
    element.querySelector<HTMLElement>(".d-board")!.getBoundingClientRect = () => new DOMRect(0, 0, 800, 600);
    const split = element.querySelector<HTMLElement>(".d-split")!;
    split.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    split.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, clientX: 400, pointerId: 1 }));
    window.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: 300, pointerId: 1 }));
    expect(split.getAttribute("aria-valuenow")).toBe("37");
    expect(memory().sizes!.split).toBeCloseTo(0.54, 4);
    teardown();
    await vi.waitFor(() =>
      expect(setViewState).toHaveBeenLastCalledWith("desk.sizes", { v: 1, split: 0.54, h: {} }));
  });

  it("la Base scelta e sparita si nomina, anche se era l'unica del vault", () => {
    const said = (noFiles: boolean): string => {
      const payload = makePayload();
      const tile = payload.cols[1]![0]!;
      Object.assign(tile.data as object, { chosen: null, missing: { doc: "Liste/Vecchia.base", title: "Vecchia" }, no_files: noFiles, choices: [], open: null });
      const { element, teardown } = renderDeskBoard(payload, () => {});
      const text = element.querySelector<HTMLElement>('[data-tile="base"]')!.textContent!;
      teardown();
      return text;
    };
    expect(said(false)).toContain("«Vecchia»");
    expect(said(true)).toContain("«Vecchia»");
  });

  it("un giorno del mese senza nota apre la sua, che la Scrivania crea", () => {
    const day = (date: string, out: boolean) => ({
      date, day: Number(date.slice(-2)), out, note: null, lines: 0, tasks: 0, open: 0, late: false,
      open_action: { action: "desk.day", payload: { date } },
    });
    const month = {
      v: 1, year: 2026, month: 11, first_dow: 1, today: "2026-11-12",
      weeks: [{ week: 49, days: [day("2026-11-30", false), ...[1, 2, 3, 4, 5, 6].map((n) => day(`2026-12-0${n}`, true))] }],
      tasks: [], upcoming: [],
    };
    const base = makePayload();
    const payload = makePayload({ cols: [base.cols[0]!, [{ ...base.cols[1]![0]!, tile: "month", data: month }]] });
    const onAction = vi.fn();
    const { element, teardown } = renderDeskBoard(payload, onAction);
    document.body.append(element);
    element.querySelector<HTMLElement>('[data-day="2026-11-30"]')!.click();
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onAction.mock.calls[0]![0]).toMatchObject({ action: "desk.day", payload: { date: "2026-11-30" } });
    teardown();
  });

  it("nel mese le frecce spostano il fuoco, e oltre il bordo arriva al giorno nel mese nuovo", async () => {
    registerDeskBoardRenderer();
    const day = (date: string, out = false) => ({
      date, day: Number(date.slice(-2)), out, note: null, lines: 0, tasks: 0, open: 0, late: false,
      open_action: { action: "desk.day", payload: { date } },
    });
    const month = (number: number) => ({
      v: 1, year: 2026, month: number, first_dow: 1, today: "2026-11-12",
      weeks: [{ week: 49, days: [day("2026-11-29", number === 12), day("2026-11-30", number === 12), day("2026-12-01", number === 11)] }],
      tasks: [], upcoming: [], unread: 0, tasks_unserved: false,
      prev: { action: "desk.month.prev", payload: null }, next: { action: "desk.month.next", payload: null },
      today_action: { action: "desk.month.today", payload: null },
    });
    const base = makePayload();
    const node = (number: number) => ({
      node: "custom", ns: DESK_NS, fallback: [],
      payload: makePayload({ cols: [base.cols[0]!, [{ ...base.cols[1]![0]!, tile: "month", data: month(number) }]] }),
    });
    const container = document.createElement("div");
    document.body.append(container);
    const onAction = vi.fn();
    const press = () => document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    const here = () => (document.activeElement as HTMLElement).dataset.day;
    mountTree(container, node(11) as never, onAction);
    container.querySelector<HTMLElement>('[data-day="2026-11-29"]')!.focus();
    press();
    expect(here()).toBe("2026-11-30");
    expect(onAction).not.toHaveBeenCalled();
    press();
    expect(onAction.mock.calls.map(([ref]) => ref.action)).toEqual(["desk.month.next"]);
    mountTree(container, node(12) as never, onAction);
    await Promise.resolve();
    expect(here()).toBe("2026-12-01");
    container.remove();
  });

  it("Esc rimette il divisore dov'era, il rilascio lo salva dov'è", async () => {
    const { element, memory, teardown } = renderDeskBoard(makePayload(), () => {});
    document.body.append(element);
    await vi.waitFor(() => expect(memory().sizes).not.toBeNull());
    const boardEl = element.querySelector<HTMLElement>(".d-board")!;
    boardEl.getBoundingClientRect = () => new DOMRect(0, 0, 800, 600);
    const split = element.querySelector<HTMLElement>(".d-split")!;
    const drag = () => {
      split.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, clientX: 400, pointerId: 1 }));
      window.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: 300, pointerId: 1 }));
    };
    drag();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(boardEl.style.getPropertyValue("--dsplit")).toBe("0.5000");
    expect(split.getAttribute("aria-valuenow")).toBe("50");
    drag();
    window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, clientX: 300, pointerId: 1 }));
    expect(memory().sizes!.split).toBeCloseTo(293 / 786, 4);
    teardown();
    await vi.waitFor(() => expect(setViewState).toHaveBeenCalledTimes(1));
  });
});
