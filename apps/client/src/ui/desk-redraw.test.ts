// @vitest-environment happy-dom
// Ciò che resta quando la Scrivania si ridisegna: il fuoco, la corsa dei
// riquadri spostati, lo scorrimento e le misure (`desk-redraw.ts`).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActionRef } from "../host/contract";
import { DESK_NS, registerDeskBoardRenderer, type DeskBoardPayload } from "./desk-board";
import { LIFT } from "./lift";
import { mountTree } from "./node";
import { state } from "../state/store";

const setViewState = vi.fn(async (_key: string, _value: unknown, _vault?: string | null) => {});
const viewState = vi.fn(async (_key: string, _vault?: string | null): Promise<unknown> => null);
const motion = vi.hoisted(() => ({ reduced: false }));

vi.mock("../host/ipc", () => ({
  api: {
    viewState: (key: string, vault?: string | null) => viewState(key, vault),
    setViewState: (key: string, value: unknown, vault?: string | null) => setViewState(key, value, vault),
  },
}));
vi.mock("../theme/reduced-motion", async (original) => ({
  ...(await original<typeof import("../theme/reduced-motion")>()),
  reducedMotion: () => motion.reduced,
}));

const act = (action: string, payload: unknown = null): ActionRef => ({ action, payload });
interface Task { doc: string; at: number; text: string; late?: boolean; done?: boolean }
const row = (x: Task) => ({
  done: false, late: false, ...x, title: x.doc, day: "2026-11-12",
  toggle: act("desk.toggle", { doc: x.doc, at: x.at }), open: act("desk.open", { doc: x.doc }),
});
const PAGE = { doc: "a.md", title: "A", folder: "", mtime: "0", open: act("desk.open", { doc: "a.md" }) };

function payload(cols: [string[], string[]], tasks: Task[] = [], hidden: string[] = []): DeskBoardPayload {
  const rows = tasks.map(row);
  const data = (tile: string): unknown =>
    tile === "tasks"
      ? { late: rows.filter((x) => x.late), today: rows.filter((x) => !x.late), more: 0, unread: 0 }
      : { items: [PAGE], more: 0 };
  return {
    v: 1,
    desk: "main",
    head: { today: "2026-11-12", week: 46, daily: null, daily_action: act("desk.day"), late: 0, today_open: 0 },
    cols: cols.map((tiles, own) =>
      tiles.map((tile) => ({
        tile,
        hide: act("desk.hide", { tile }),
        drop: cols.map((c, col) =>
          Array.from({ length: c.length + (col === own ? 0 : 1) }, (_, to) => act("desk.move", { tile, col, to }))),
        n: null,
        data: data(tile),
      }))) as unknown as DeskBoardPayload["cols"],
    hidden: hidden.map((tile) => ({ tile, show: [0, 1].map((col) => act("desk.show", { tile, col })) })) as unknown as DeskBoardPayload["hidden"],
  };
}

const COLS: [string[], string[]] = [["pinned", "recent", "tasks"], []];
const TASKS: Task[] = [
  { doc: "t.md", at: 1, text: "Uno", late: true },
  { doc: "t.md", at: 9, text: "Due", late: true },
  { doc: "u.md", at: 4, text: "Tre" },
];

let host: HTMLElement;
let onAction: (ref: ActionRef) => void | Promise<void>;
const show = (p: DeskBoardPayload): void =>
  mountTree(host, { node: "custom", ns: DESK_NS, payload: p, fallback: [] }, (ref) => onAction(ref));
const at = (selector: string): HTMLElement => host.querySelector<HTMLElement>(selector)!;
const task = (text: string): HTMLElement =>
  [...host.querySelectorAll<HTMLElement>(".d-task")].find((x) => x.querySelector(".d-name")!.textContent === text)!;
const turn = (): Promise<void> => new Promise((done) => setTimeout(done, 0));
const press = (el: Element, key: string, chord = false): void =>
  void el.dispatchEvent(new KeyboardEvent("keydown", { key, ctrlKey: chord, shiftKey: chord, bubbles: true, cancelable: true }));

beforeEach(() => {
  registerDeskBoardRenderer();
  onAction = () => {};
  motion.reduced = false;
  host = document.createElement("div");
  document.body.append(host);
});
afterEach(() => {
  host.remove();
  document.body.innerHTML = "";
  setViewState.mockClear();
  viewState.mockReset();
  viewState.mockResolvedValue(null);
  vi.restoreAllMocks();
});

describe("il fuoco su un compito spuntato", () => {
  it("resta sulla stessa riga, anche se il ridisegno arriva più tardi", async () => {
    show(payload(COLS, TASKS));
    task("Tre").focus();
    press(task("Tre"), " ");
    await turn();
    await turn();
    show(payload(COLS, TASKS.map((x) => (x.text === "Tre" ? { ...x, done: true } : x))));
    await turn();
    expect(document.activeElement).toBe(task("Tre"));
    expect(document.activeElement!.getAttribute("aria-checked")).toBe("true");
  });

  it("la ritrova anche se il testo sopra è cresciuto", async () => {
    show(payload(COLS, TASKS));
    task("Due").focus();
    show(payload(COLS, [{ doc: "t.md", at: 1, text: "Nuovo", late: true }, ...TASKS.map((x) => ({ ...x, at: x.at + 20 }))]));
    await turn();
    expect(document.activeElement).toBe(task("Due"));
  });

  it("se la riga se ne va passa a quella che ne ha preso il posto, poi alla precedente, poi alla testata", async () => {
    show(payload(COLS, TASKS));
    task("Due").focus();
    show(payload(COLS, [TASKS[0]!, TASKS[2]!]));
    await turn();
    expect(document.activeElement).toBe(task("Tre"));
    show(payload(COLS, [TASKS[0]!]));
    await turn();
    expect(document.activeElement).toBe(task("Uno"));
    show(payload(COLS, []));
    await turn();
    expect(document.activeElement).toBe(at('[data-tile="tasks"] .box-grip'));
  });

  it("non lo toglie a chi è andato altrove", async () => {
    show(payload(COLS, TASKS));
    task("Due").focus();
    press(task("Due"), "Enter");
    const outside = document.createElement("button");
    document.body.append(outside);
    outside.focus();
    show(payload(COLS, [TASKS[0]!]));
    await turn();
    expect(document.activeElement).toBe(outside);
  });
});

describe("il fuoco su un riquadro tolto o rimesso", () => {
  const grip = (tile: string): HTMLElement => at(`[data-tile="${tile}"] .box-grip`);
  const chip = (tile: string): HTMLElement => at(`[data-desk-show="${tile}"]`);
  /// «Togli» come lo dà la tastiera: il menu dei tre puntini e la sua voce. Il
  /// ridisegno arriva più tardi, a menu chiuso.
  async function remove(tile: string, next: DeskBoardPayload): Promise<void> {
    const asked: ActionRef[] = [];
    onAction = (ref) => void asked.push(ref);
    const more = at(`[data-tile="${tile}"] .box-more`);
    more.focus();
    more.click();
    [...document.querySelectorAll<HTMLElement>('[role^="menuitem"]')].find((x) => x.textContent!.includes("Togli"))!.click();
    await turn();
    expect(asked).toEqual([act("desk.hide", { tile })]);
    show(next);
    await turn();
  }

  it("«Togli» lo dà al riquadro che ne prende il posto, poi al precedente, poi all'altra colonna", async () => {
    show(payload(COLS));
    await remove("recent", payload([["pinned", "tasks"], []], [], ["recent"]));
    expect(document.activeElement).toBe(grip("tasks"));
    await remove("tasks", payload([["pinned"], []], [], ["recent", "tasks"]));
    expect(document.activeElement).toBe(grip("pinned"));
    show(payload([["pinned"], ["recent"]], [], ["tasks"]));
    await turn();
    await remove("pinned", payload([[], ["recent"]], [], ["pinned", "tasks"]));
    expect(document.activeElement).toBe(grip("recent"));
  });

  it("tolto l'ultimo, passa al bottone che lo rimette", async () => {
    show(payload([[], ["tasks"]], [], ["pinned"]));
    await remove("tasks", payload([[], []], [], ["pinned", "tasks"]));
    expect(document.activeElement).toBe(chip("tasks"));
  });

  it("un bottone di «Rimetti:» lo dà al riquadro tornato, e un ridisegno prima di allora lo lascia lì", async () => {
    show(payload([["pinned"], []], [], ["recent", "tasks"]));
    chip("tasks").focus();
    chip("tasks").click();
    const same = payload([["pinned"], []], [], ["recent", "tasks"]);
    show({ ...same, head: { ...same.head, late: 1 } });
    await turn();
    expect(document.activeElement).toBe(chip("tasks"));
    show(payload([["pinned"], ["tasks"]], TASKS, ["recent"]));
    await turn();
    expect(document.activeElement).toBe(grip("tasks"));
  });
});

describe("un riquadro spostato", () => {
  const plays: { el: Element; frames: Keyframe[]; options: KeyframeAnimationOptions }[] = [];
  /// Ogni riquadro è alto 100: la sua cima la dà il posto nella colonna.
  let running = false;
  beforeEach(() => {
    plays.length = 0;
    running = false;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const col = this.closest(".d-col");
      const place = this.parentElement === col && col ? [...col.children].indexOf(this) : 0;
      const left = col ? [...col.parentElement!.children].indexOf(col) * 400 : 0;
      return new DOMRect(left, place * 100 + (running ? 30 : 0), 380, 90);
    });
    HTMLElement.prototype.animate = function (this: HTMLElement, frames: Keyframe[], options: KeyframeAnimationOptions) {
      plays.push({ el: this, frames, options });
      return { finished: new Promise(() => {}), cancel() {} } as unknown as Animation;
    } as never;
    HTMLElement.prototype.getAnimations = () =>
      (running ? [{ id: "lift", playState: "running", cancel() {} }] : []) as unknown as Animation[];
  });
  afterEach(() => {
    delete (HTMLElement.prototype as Partial<HTMLElement>).animate;
    delete (HTMLElement.prototype as Partial<HTMLElement>).getAnimations;
  });
  const swapped: [string[], string[]] = [["recent", "pinned", "tasks"], []];
  const from = (tile: string): unknown => plays.find((x) => x.el === at(`[data-tile="${tile}"]`))?.frames[0]?.transform;

  it("da tastiera corre dal posto di prima a quello nuovo, coi vicini e la curva del trascinamento", async () => {
    show(payload(COLS));
    at('[data-tile="pinned"] .box-grip').focus();
    press(document.activeElement!, "ArrowDown", true);
    show(payload(swapped));
    await turn();
    expect(from("pinned")).toBe("translate(0px,-100px)");
    expect(from("recent")).toBe("translate(0px,100px)");
    expect(from("tasks")).toBeUndefined();
    expect(plays[0]!.options).toMatchObject({ duration: LIFT.ms, easing: LIFT.ease, id: "lift" });
    expect(document.activeElement).toBe(at('[data-tile="pinned"] .box-grip'));
  });

  it("col movimento ridotto ci arriva subito, e un ridisegno che non sposta niente non muove niente", async () => {
    show(payload(COLS));
    show(payload(COLS, TASKS));
    await turn();
    expect(plays).toHaveLength(0);
    motion.reduced = true;
    show(payload(swapped));
    await turn();
    expect(plays).toHaveLength(0);
  });

  it("un ridisegno a metà corsa la riprende da dov'era", async () => {
    show(payload(COLS));
    running = true;
    show(payload(COLS, TASKS));
    running = false;
    await turn();
    // Le misure nuove si prendono a riposo; le vecchie erano 30 px più sotto.
    expect(from("pinned")).toBe("translate(0px,30px)");
  });

  it("tiene il fuoco nel riquadro anche da una riga e da ciò che non si ritrova", async () => {
    show(payload(COLS));
    at('[data-tile="recent"] .d-row').focus();
    show(payload(swapped));
    await turn();
    expect(document.activeElement).toBe(at('[data-tile="recent"] .d-row'));
    const own = document.createElement("button");
    at('[data-tile="recent"] .box-rows').append(own);
    own.focus();
    show(payload(COLS));
    await turn();
    expect(document.activeElement).toBe(at('[data-tile="recent"] .box-grip'));
  });

  it("due pressioni prima della risposta sono due passi, e una mossa fallita non ne lascia", async () => {
    const asked: unknown[] = [];
    let answer = (): void => {};
    onAction = (ref) => {
      asked.push((ref.payload as { to: number }).to);
      return new Promise<void>((done) => { answer = done; });
    };
    show(payload(COLS));
    const grip = at('[data-tile="pinned"] .box-grip');
    press(grip, "ArrowDown", true);
    press(grip, "ArrowDown", true);
    press(grip, "ArrowDown", true);
    // Una alla volta: una risposta vecchia non può arrivare dopo la nuova.
    expect(asked).toEqual([1]);
    show(payload(swapped));
    answer();
    await turn();
    expect(asked).toEqual([1, 2]);
    // La seconda è ancora in viaggio: la terza parte da dove quella lo porta.
    press(at('[data-tile="pinned"] .box-grip'), "ArrowUp", true);
    answer();
    await turn();
    expect(asked).toEqual([1, 2, 1]);
    answer();
    await turn();
    // Nessun ridisegno dopo l'ultima: conta di nuovo il posto che si vede.
    press(at('[data-tile="pinned"] .box-grip'), "ArrowUp", true);
    expect(asked).toEqual([1, 2, 1, 0]);
  });
});

it("scorrimento e misure passano al ridisegno, anche una misura non ancora salvata", async () => {
  viewState.mockResolvedValue({ v: 1, split: 0.4, h: { pinned: 300 } });
  show(payload(COLS));
  await turn();
  at(".d-scroll").scrollTop = 120;
  press(at('[data-tile="pinned"] .box-size'), "ArrowDown");
  show(payload(COLS, TASKS));
  await Promise.resolve();
  expect(at('[data-tile="pinned"]').style.getPropertyValue("--h")).toBe("316px");
  await turn();
  expect(at('[data-tile="pinned"]').style.getPropertyValue("--h")).toBe("316px");
  expect(at(".d-board").style.getPropertyValue("--dsplit")).toBe("0.4000");
  expect(at(".d-scroll").scrollTop).toBe(120);
});

describe("le misure e la lettura di quelle salvate", () => {
  const boxHeight = (tile: string): string => at(`[data-tile="${tile}"]`).style.getPropertyValue("--h");
  const written = (): unknown => setViewState.mock.lastCall?.[1];
  const later = (): Promise<void> => new Promise((done) => setTimeout(done, 300));

  it("una misura data prima della risposta non copre le altre", async () => {
    let answer: (raw: unknown) => void = () => {};
    viewState.mockReturnValue(new Promise((done) => { answer = done; }));
    show(payload(COLS));
    press(at('[data-tile="pinned"] .box-size'), "Home");
    await later();
    // Finché non si sa che cosa c'è sul disco non ci si scrive sopra.
    expect(setViewState).not.toHaveBeenCalled();
    answer({ v: 1, split: 0.4, h: { pinned: 300, recent: 240 } });
    await turn();
    expect([boxHeight("pinned"), boxHeight("recent")]).toEqual(["76px", "240px"]);
    expect(at(".d-board").style.getPropertyValue("--dsplit")).toBe("0.4000");
    expect(written()).toEqual({ v: 1, split: 0.4, h: { pinned: 76, recent: 240 } });
  });

  it("chiusa prima della risposta, scrive la misura data insieme alle altre", async () => {
    let answer: (raw: unknown) => void = () => {};
    viewState.mockReturnValue(new Promise((done) => { answer = done; }));
    show(payload(COLS));
    press(at('[data-tile="pinned"] .box-size'), "Home");
    mountTree(host, { node: "text", text: "altro" } as never, () => {});
    answer({ v: 1, split: 0.4, h: { recent: 240 } });
    await turn();
    expect(written()).toEqual({ v: 1, split: 0.4, h: { pinned: 76, recent: 240 } });
  });

  it("se la lettura fallisce non scrive quelle di serie sopra le salvate", async () => {
    viewState.mockRejectedValue(new Error("disco"));
    show(payload(COLS));
    await turn();
    press(at('[data-tile="pinned"] .box-size'), "Home");
    await later();
    expect(setViewState).not.toHaveBeenCalled();
    // Alla prossima misura si rilegge, e si scrive tutto.
    viewState.mockResolvedValue({ v: 1, split: 0.4, h: { recent: 240 } });
    press(at('[data-tile="pinned"] .box-size'), "Home");
    await later();
    expect(written()).toEqual({ v: 1, split: 0.4, h: { pinned: 76, recent: 240 } });
  });

  it("una misura ereditata e già scritta non copre quelle lette dopo", async () => {
    let answer: (raw: unknown) => void = () => {};
    viewState.mockReturnValue(new Promise((done) => { answer = done; }));
    show(payload(COLS));
    press(at('[data-tile="pinned"] .box-size'), "Home");
    show(payload(COLS, TASKS));
    answer({ v: 1, split: 0.4, h: {} });
    await turn();
    viewState.mockResolvedValue({ v: 1, split: 0.4, h: { pinned: 300 } });
    show(payload(COLS));
    await turn();
    expect(boxHeight("pinned")).toBe("300px");
  });

  it("una scrittura rimasta indietro non copre quella di una Scrivania più nuova", async () => {
    const answers: ((raw: unknown) => void)[] = [];
    viewState.mockImplementation(() => new Promise((done) => { answers.push(done); }));
    show(payload(COLS));
    press(at('[data-tile="pinned"] .box-size'), "Home");
    show(payload(COLS, TASKS));
    press(at('[data-tile="recent"] .box-size'), "Home");
    await later();
    answers[1]!({ v: 1, split: 0.4, h: {} });
    await turn();
    const newer = written();
    expect(newer).toEqual({ v: 1, split: 0.4, h: { pinned: 76, recent: 76 } });
    answers[0]!({ v: 1, split: 0.4, h: {} });
    await turn();
    expect(written()).toEqual(newer);
  });

  it("le legge e le scrive nel vault di questa Scrivania, e non le passa a un altro", async () => {
    const before = state.vaultRoot;
    try {
      state.vaultRoot = "/uno";
      show(payload(COLS));
      await turn();
      press(at('[data-tile="pinned"] .box-size'), "Home");
      state.vaultRoot = "/due";
      show(payload(COLS, TASKS));
      await turn();
      expect(viewState.mock.calls.map((call) => call[1])).toEqual(["/uno", "/due"]);
      expect(setViewState.mock.calls.map((call) => call[2])).toEqual(["/uno"]);
      expect(boxHeight("pinned")).not.toBe("76px");
    } finally {
      state.vaultRoot = before;
    }
  });
});
