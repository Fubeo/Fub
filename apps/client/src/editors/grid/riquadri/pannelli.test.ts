// @vitest-environment happy-dom
// I riquadri della barra destra col motore (T46): quando leggono, quando
// tacciono, dove portano i clic e che cosa resta dopo lo smontaggio.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const notify = vi.hoisted(() => vi.fn());
vi.mock("../../../ui/notify", () => ({ notify }));

import type { GridEngine, GridRun } from "../engine";
import { createGridSidePanels, GRID_SIDE_CELL, GRID_SIDE_COMMENTS, GRID_SIDE_PROPERTIES } from "./pannelli";

/// L'osservatore di happy-dom non richiama mai: questo lo comanda la prova.
class Seen {
  static all: Seen[] = [];
  live = true;
  constructor(private readonly call: (entries: { isIntersecting: boolean }[]) => void) {
    Seen.all.push(this);
  }
  observe(): void {}
  disconnect(): void {
    this.live = false;
  }
  show(isIntersecting: boolean): void {
    if (this.live) this.call([{ isIntersecting }]);
  }
}

const cell = (display: string, extra: object = {}) =>
  JSON.stringify({ kind: "cell", cell: "B4", sheetName: "Conti", display, value: "number", format: "general", ...extra });
const comments = JSON.stringify({
  comments: [
    { sheet: "s1", cell: "B4", display: "680", author: "Anna", text: "Torna?", when: null, replies: [], resolved: false },
    { sheet: "s2", cell: "A1", display: "3", author: "Luca", text: "Altro foglio", when: null, replies: [], resolved: false },
  ],
});

function setup(readOnly = false) {
  const engine = {
    query: vi.fn(async (id: string): Promise<string | null> =>
      id === "fub.comments" ? comments : id === "fub.cellSide" ? cell("680") : JSON.stringify({ sheets: ["Conti"] })),
    command: vi.fn(() => true),
    run: vi.fn(async (): Promise<GridRun> => ({ ok: true, result: null })),
    sheets: () => [{ id: "s1", name: "Conti" }, { id: "s2", name: "Altro" }],
    hiddenSheets: () => [{ id: "s3", name: "Segreto" }],
    activeSheetId: () => "s1",
    readOnly: () => readOnly,
    offers: () => true,
    selectionRefs: () => ({ active: "B4" }),
    dragging: vi.fn(() => false),
    focus: vi.fn(),
  };
  const side = createGridSidePanels(engine as unknown as GridEngine, "Dati/Conti.xlsx");
  const mount = (id: string) => {
    const host = document.createElement("div");
    document.body.append(host);
    const unmount = side.panels.list().find((panel) => panel.id === id)!.mount(host);
    return { host, unmount, seen: Seen.all[Seen.all.length - 1]! };
  };
  return { engine, side, mount };
}

const settle = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

describe("editors/grid/riquadri/pannelli", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    Seen.all = [];
    vi.stubGlobal("IntersectionObserver", Seen);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.body.replaceChildren();
    notify.mockReset();
  });

  it("nascosto non legge, e a vista legge una volta sola", async () => {
    const { engine, side, mount } = setup();
    const { host, seen } = mount(GRID_SIDE_CELL);
    seen.show(false);
    for (let i = 0; i < 5; i += 1) side.refresh();
    await settle(2000);
    expect(engine.query).not.toHaveBeenCalled();
    seen.show(true);
    await settle();
    expect(engine.query).toHaveBeenCalledTimes(1);
    expect(host.textContent).toContain("680");
    // Nascosto e mostrato senza cambi: niente da rileggere.
    seen.show(false);
    seen.show(true);
    await settle(2000);
    expect(engine.query).toHaveBeenCalledTimes(1);
  });

  it("aspetta la quiete: una raffica di cambi è una lettura, le proprietà più tardi", async () => {
    const { engine, side, mount } = setup();
    for (const id of [GRID_SIDE_CELL, GRID_SIDE_PROPERTIES]) mount(id).seen.show(true);
    await settle();
    engine.query.mockClear();
    for (let i = 0; i < 20; i += 1) {
      side.refresh();
      await settle(50);
    }
    expect(engine.query).not.toHaveBeenCalled();
    await settle(200);
    expect(engine.query.mock.calls).toEqual([["fub.cellSide"]]);
    await settle(300);
    expect(engine.query.mock.calls).toEqual([["fub.cellSide"], ["fub.bookFacts"]]);
  });

  it("durante un trascinamento non legge, e finito legge una volta", async () => {
    const { engine, side, mount } = setup();
    mount(GRID_SIDE_CELL).seen.show(true);
    await settle();
    engine.query.mockClear();
    engine.dragging.mockReturnValue(true);
    side.refresh();
    await settle(3000);
    expect(engine.query).not.toHaveBeenCalled();
    engine.dragging.mockReturnValue(false);
    await settle(3000);
    expect(engine.query).toHaveBeenCalledTimes(1);
  });

  it("una risposta vecchia non si disegna, e le letture non si accavallano", async () => {
    const { engine, side, mount } = setup();
    const answers: ((json: string) => void)[] = [];
    engine.query.mockImplementation(() => new Promise((done) => answers.push(done)));
    const { host, seen } = mount(GRID_SIDE_CELL);
    seen.show(true);
    side.refresh();
    await settle(1000);
    expect(answers).toHaveLength(1);
    answers[0]!(cell("vecchio"));
    await settle();
    expect(host.textContent).not.toContain("vecchio");
    expect(answers).toHaveLength(2);
    answers[1]!(cell("nuovo"));
    await settle(1000);
    expect(host.textContent).toContain("nuovo");
    expect(answers).toHaveLength(2);
  });

  it("porta a un altro foglio, dice quante celle legge e su un foglio nascosto avvisa", async () => {
    const { engine, mount } = setup();
    const link = (sheet: string, label: string, cells: number) => ({ sheet, label, range: "A1", cells, text: cells > 1 ? null : "3" });
    engine.query.mockResolvedValue(cell("680", {
      precedents: [link("s2", "Altro!A1:A12", 12), link("s3", "Segreto!A1", 1)], precedentsTotal: 2,
    }));
    const { host, seen } = mount(GRID_SIDE_CELL);
    seen.show(true);
    await settle();
    const rows = Array.from(host.querySelectorAll<HTMLElement>(".xl-go"));
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toContain("12 celle");
    rows[0]!.click();
    expect(engine.command).toHaveBeenCalledWith("selection.set", JSON.stringify({ sheet: "Altro", range: "A1" }));
    expect(engine.focus).toHaveBeenCalledTimes(1);
    rows[1]!.click();
    expect(engine.command).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith(expect.stringContaining("«Segreto»"));
  });

  it("un foglio eliminato intanto non porta sulle celle di quello aperto", async () => {
    const { engine, mount } = setup();
    engine.query.mockResolvedValue(cell("680", {
      precedents: [{ sheet: "s9", label: "Tolto!A1", range: "A1", cells: 1, text: "3" }], precedentsTotal: 1,
    }));
    const { host, seen } = mount(GRID_SIDE_CELL);
    seen.show(true);
    await settle();
    host.querySelector<HTMLElement>(".xl-go")!.click();
    expect(engine.command).not.toHaveBeenCalled();
  });

  it("dei commenti mostra quelli del foglio aperto col testo della cella, e il cestino solo se si scrive", async () => {
    for (const readOnly of [false, true]) {
      const { engine, mount } = setup(readOnly);
      const { host, seen } = mount(GRID_SIDE_COMMENTS);
      seen.show(true);
      await settle();
      expect(host.textContent).toContain("680");
      expect(host.textContent).not.toContain("Altro foglio");
      const trash = host.querySelector<HTMLElement>(".dx-ca");
      if (readOnly) {
        expect(trash).toBeNull();
      } else {
        trash!.click();
        expect(engine.run).toHaveBeenCalledWith("review.deleteComment", JSON.stringify({ cell: "B4" }));
      }
    }
  });

  it("un commento che non si elimina dice perché, nella lingua di chi guarda", async () => {
    const { engine, mount } = setup();
    engine.run.mockResolvedValue({ ok: false, error: "there are no comments in this workbook" });
    const { host, seen } = mount(GRID_SIDE_COMMENTS);
    seen.show(true);
    await settle();
    host.querySelector<HTMLElement>(".dx-ca")!.click();
    await settle();
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0]![0]).toContain("In questa cartella non ci sono commenti.");
  });

  it("eliminato un commento dal cestino, il fuoco va alla scheda rimasta, e senza schede al foglio", async () => {
    const { engine, side, mount } = setup();
    const note = (at: string) => ({ sheet: "s1", cell: at, display: "", author: "Anna", text: at, when: null, replies: [], resolved: false });
    let left = [note("A1"), note("B4")];
    engine.query.mockImplementation(async () => JSON.stringify({ comments: left }));
    const { host, seen } = mount(GRID_SIDE_COMMENTS);
    seen.show(true);
    await settle();
    host.querySelector<HTMLElement>(".dx-ca")!.focus();
    left = [note("B4")];
    side.refresh();
    await settle(200);
    expect(document.activeElement).toBe(host.querySelector(".note-card"));
    expect(engine.focus).not.toHaveBeenCalled();
    left = [];
    side.refresh();
    await settle(200);
    expect(engine.focus).toHaveBeenCalledTimes(1);
  });

  it("dal riquadro «Cella» si arriva al commento anche se i commenti erano fuori vista", async () => {
    const { engine, side, mount } = setup();
    const note = (at: string) => ({ sheet: "s1", cell: at, display: "", author: "Anna", text: at, when: null, replies: [], resolved: false });
    engine.query.mockImplementation(async (id) =>
      id === "fub.comments" ? JSON.stringify({ comments: [note("A1"), note("B4")] }) : cell("680", { comment: { author: "Anna", replies: 0 } }));
    const side1 = mount(GRID_SIDE_CELL);
    side1.seen.show(true);
    const side2 = mount(GRID_SIDE_COMMENTS);
    side2.seen.show(false);
    await settle();
    const open = () => [...side1.host.querySelectorAll<HTMLElement>(".xl-go")].pop()!.click();
    open();
    await settle();
    expect(document.activeElement).toBe(side2.host.querySelector('[aria-current="true"]'));
    expect(document.activeElement?.textContent).toContain("B4");
    // Cambiata la cella, i commenti fuori vista sono ancora quelli di prima.
    engine.selectionRefs = () => ({ active: "A1" });
    side.refresh();
    await settle(200);
    open();
    await settle();
    expect(document.activeElement?.textContent).toContain("A1");
  });

  it("smontati o distrutti non leggono, non disegnano e non osservano più", async () => {
    const { engine, side, mount } = setup();
    const one = mount(GRID_SIDE_CELL);
    const two = mount(GRID_SIDE_COMMENTS);
    one.seen.show(true);
    two.seen.show(true);
    await settle();
    engine.query.mockClear();
    side.refresh();
    one.unmount();
    expect(one.seen.live).toBe(false);
    expect(one.host.childElementCount).toBe(0);
    side.destroy();
    expect(two.seen.live).toBe(false);
    side.refresh();
    expect(vi.getTimerCount()).toBe(0);
    await settle(2000);
    expect(engine.query).not.toHaveBeenCalled();
    expect(side.panels.list()).toEqual([]);
  });
});
