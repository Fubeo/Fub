// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActionRef } from "../host/contract";
import {
  acceptsCalendar,
  calendarGrid,
  registerCalendarRenderer,
  renderCalendar,
  type CalendarDay,
  type CalendarPayload,
} from "./calendar";
import { openLifetime } from "./lifetime";
import { mountTree, unmountTree } from "./node";

function act(action: string, payload?: unknown): ActionRef {
  return { action, payload: payload ?? null };
}

function makeDay(
  date: string,
  day: number,
  overrides: Partial<CalendarDay> = {},
): CalendarDay {
  return {
    date,
    day,
    out: false,
    note: null,
    lines: 0,
    tasks: 0,
    open: 0,
    late: false,
    open_action: act("calendar.open", { date }),
    ...overrides,
  };
}

function samplePayload(overrides: Partial<CalendarPayload> = {}): CalendarPayload {
  return {
    v: 1,
    year: 2026,
    month: 11,
    first_dow: 1,
    today: "2026-11-15",
    weeks: [
      {
        week: 46,
        days: [
          makeDay("2026-11-09", 9),
          makeDay("2026-11-10", 10, {
            note: { doc: "Daily/2026-11-10.md", title: "2026-11-10" },
            lines: 2,
            tasks: 2,
            open: 1,
            late: true,
          }),
          makeDay("2026-11-11", 11),
          makeDay("2026-11-12", 12, { tasks: 1, open: 0, late: false }),
          makeDay("2026-11-13", 13),
          makeDay("2026-11-14", 14),
          makeDay("2026-11-15", 15, { tasks: 1, open: 1, late: false }),
        ],
      },
      {
        week: 47,
        days: [
          makeDay("2026-11-16", 16),
          makeDay("2026-11-17", 17),
          makeDay("2026-11-18", 18),
          makeDay("2026-11-19", 19),
          makeDay("2026-11-20", 20),
          makeDay("2026-11-21", 21),
          makeDay("2026-12-01", 1, { out: true }),
        ],
      },
    ],
    tasks: [
      {
        day: "2026-11-10",
        text: "In ritardo",
        doc: "Progetto.md",
        title: "Progetto",
        done: false,
        toggle: act("calendar.toggle", { doc: "Progetto.md", at: 0 }),
      },
      {
        day: "2026-11-15",
        text: "Compito di oggi",
        doc: "Progetto.md",
        title: "Progetto",
        done: false,
        toggle: act("calendar.toggle", { doc: "Progetto.md", at: 1 }),
      },
      {
        day: "2026-11-18",
        text: "Prossimo 1",
        doc: "Progetto.md",
        title: "Progetto",
        done: false,
        toggle: act("calendar.toggle", { doc: "Progetto.md", at: 2 }),
      },
    ],
    upcoming: [
      {
        day: "2026-12-02",
        text: "Prossimo 2",
        doc: "Progetto.md",
        title: "Progetto",
        done: false,
        toggle: act("calendar.toggle", { doc: "Progetto.md", at: 3 }),
      },
      {
        day: "2026-12-05",
        text: "Prossimo 3",
        doc: "Progetto.md",
        title: "Progetto",
        done: false,
        toggle: act("calendar.toggle", { doc: "Progetto.md", at: 4 }),
      },
      {
        day: "2026-12-09",
        text: "Quarto escluso",
        doc: "Progetto.md",
        title: "Progetto",
        done: false,
        toggle: act("calendar.toggle", { doc: "Progetto.md", at: 5 }),
      },
    ],
    unread: 0,
    tasks_unserved: false,
    prev: act("calendar.prev"),
    next: act("calendar.next"),
    today_action: act("calendar.today"),
    ...overrides,
  };
}

describe("ui/calendar (fub:calendar)", () => {
  let host: HTMLElement;

  beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
  });

  afterEach(() => {
    host.remove();
  });

  it("validates payload via acceptsCalendar", () => {
    expect(acceptsCalendar(samplePayload())).toBe(true);
    expect(acceptsCalendar(null)).toBe(false);
    expect(acceptsCalendar({ ...samplePayload(), v: 2 })).toBe(false);
    expect(acceptsCalendar({ ...samplePayload(), month: 13 })).toBe(false);
  });

  it("renders month grid with note lines, task states, today ring, and respects first_dow", () => {
    const onAction = vi.fn();
    const unmount = renderCalendar(host, samplePayload(), onAction);

    const headers = [...host.querySelectorAll('.cal-dow [role="columnheader"]')].map((e) =>
      e.textContent?.trim(),
    );
    expect(headers).toEqual(["L", "M", "M", "G", "V", "S", "D"]);

    const d10 = host.querySelector<HTMLButtonElement>('.cal-day[data-day="2026-11-10"]')!;
    expect(d10.hasAttribute("data-note")).toBe(true);
    expect(d10.querySelectorAll("i.ln")).toHaveLength(2);
    expect(d10.dataset.task).toBe("late");

    const d12 = host.querySelector<HTMLButtonElement>('.cal-day[data-day="2026-11-12"]')!;
    expect(d12.dataset.task).toBe("done");

    const d15 = host.querySelector<HTMLButtonElement>('.cal-day[data-day="2026-11-15"]')!;
    expect(d15.hasAttribute("data-today")).toBe(true);
    expect(d15.hasAttribute("data-sel")).toBe(true);
    expect(d15.dataset.task).toBe("open");

    unmount();

    // Domenica come primo giorno della settimana
    const life = openLifetime();
    const sunGrid = calendarGrid(samplePayload({ first_dow: 7 }), {
      onAction,
      lifetime: life,
    });
    const sunHeaders = [...sunGrid.querySelectorAll('.cal-dow [role="columnheader"]')].map((e) =>
      e.textContent?.trim(),
    );
    expect(sunHeaders[0]).toBe("D");
    expect(sunHeaders[1]).toBe("L");
    life.close();
  });

  it("renders agenda with daily note/create row, tasks toggle, and top 3 upcoming tasks", () => {
    const onAction = vi.fn();
    const unmount = renderCalendar(host, samplePayload(), onAction);

    // 2026-11-15 non ha nota -> riga Crea la nota del giorno
    const createRow = host.querySelector<HTMLElement>('[data-day-new="2026-11-15"]');
    expect(createRow).not.toBeNull();
    createRow!.click();
    expect(onAction).toHaveBeenCalledWith(act("calendar.open", { date: "2026-11-15" }), []);

    // Spunta compito di oggi
    const boxes = host.querySelectorAll<HTMLButtonElement>(".cal-agenda .row-box");
    expect(boxes.length).toBe(4); // 1 oggi + 3 in arrivo (il quarto escluso)
    boxes[0]!.click();
    expect(onAction).toHaveBeenCalledWith(
      act("calendar.toggle", { doc: "Progetto.md", at: 1 }),
      [],
    );
    expect(host.textContent).not.toContain("Quarto escluso");

    // Clic su giorno con nota (10) la apre e aggiorna l'agenda
    const d10 = host.querySelector<HTMLButtonElement>('.cal-day[data-day="2026-11-10"]')!;
    d10.click();
    expect(onAction).toHaveBeenCalledWith(act("calendar.open", { date: "2026-11-10" }), []);
    expect(host.querySelector('[data-day-new="2026-11-10"]')).toBeNull();
    expect(host.textContent).toContain("2026-11-10");

    unmount();
  });

  it("la casella di un compito fatto è piena, quella di uno aperto è vuota", () => {
    const base = samplePayload();
    const unmount = renderCalendar(
      host,
      samplePayload({ tasks: [...base.tasks.filter((x) => x.day !== base.today), ...[false, true].map((done, at) => ({
        day: base.today,
        text: done ? "Fatto" : "Aperto",
        doc: "Progetto.md",
        title: "Progetto",
        done,
        toggle: act("calendar.toggle", { doc: "Progetto.md", at }),
      }))] }),
      vi.fn(),
    );
    const box = (name: string) => host.querySelector<HTMLElement>(`.row-box[aria-label="${name}"]`)!;
    expect(box("Aperto").hasAttribute("data-on")).toBe(false);
    expect(box("Fatto").hasAttribute("data-on")).toBe(true);
    expect(box("Fatto").closest(".tree-row")!.hasAttribute("data-done")).toBe(true);
    unmount();
  });

  it("supports keyboard navigation and month switching, plus unserved/unread notices", () => {
    const onAction = vi.fn();
    const unmount = renderCalendar(
      host,
      samplePayload({ tasks_unserved: true, unread: 4 }),
      onAction,
    );
    expect(host.querySelector(".cal-notice")?.textContent).toContain("indice");

    const d15 = host.querySelector<HTMLButtonElement>('.cal-day[data-day="2026-11-15"]')!;
    d15.focus();
    d15.dispatchEvent(new KeyboardEvent("keydown", { key: "PageDown", bubbles: true }));
    expect(onAction).toHaveBeenCalledWith(act("calendar.next"), []);

    const prevBtn = host.querySelector<HTMLButtonElement>('[data-cal-nav="-1"]')!;
    prevBtn.click();
    expect(onAction).toHaveBeenCalledWith(act("calendar.prev"), []);

    unmount();
  });

  it("la riga delle altre note si accorda col numero", () => {
    const said = (unread: number) => {
      const unmount = renderCalendar(host, samplePayload({ unread }), vi.fn());
      const text = host.querySelector(".cal-notice")?.textContent;
      unmount();
      return text;
    };
    expect(said(4)).toBe("e altre 4 note con compiti");
    expect(said(1)).toBe("e un'altra nota con compiti");
  });

  it("handles PageDown Jan 30 -> Feb 28, Home with Sunday first_dow, and escapes <b> in note titles", () => {
    const onAction = vi.fn();
    const janPayload = samplePayload({
      year: 2026,
      month: 1,
      first_dow: 7,
      today: "2026-01-30",
      weeks: [
        {
          week: 5,
          days: [
            makeDay("2026-01-25", 25),
            makeDay("2026-01-26", 26),
            makeDay("2026-01-27", 27),
            makeDay("2026-01-28", 28),
            makeDay("2026-01-29", 29),
            makeDay("2026-01-30", 30, {
              note: { doc: "Daily/2026-01-30.md", title: "<b>Titolo</b>" },
              lines: 1,
            }),
            makeDay("2026-01-31", 31),
          ],
        },
      ],
    });
    const unmount = renderCalendar(host, janPayload, onAction);

    // Titolo con <b> resta testo, non crea un elemento <b>.
    expect(host.querySelector(".cal-agenda b")).toBeNull();
    expect(host.querySelector(".cal-agenda")?.textContent).toContain("<b>Titolo</b>");

    // Home con domenica primo giorno porta a domenica 2026-01-25.
    const d30 = host.querySelector<HTMLButtonElement>('.cal-day[data-day="2026-01-30"]')!;
    d30.focus();
    d30.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }));
    const selAfterHome = host.querySelector<HTMLButtonElement>(".cal-day[data-sel]")!;
    expect(selAfterHome.dataset.day).toBe("2026-01-25");

    // PageDown dal 30 gennaio sceglie il 28 febbraio ed esegue next.
    const d30Again = host.querySelector<HTMLButtonElement>('.cal-day[data-day="2026-01-30"]')!;
    d30Again.dispatchEvent(new KeyboardEvent("keydown", { key: "PageDown", bubbles: true }));
    expect(onAction).toHaveBeenCalledWith(act("calendar.next"), []);

    unmount();
  });
});

/// Un mese intero, com'è quello che manda l'host: settimane piene, da lunedì.
function wholeMonth(year: number, month: number, today = "2026-11-15"): CalendarPayload {
  const iso = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const first = new Date(year, month - 1, 1);
  const cursor = new Date(year, month - 1, 1 - ((first.getDay() + 6) % 7));
  const weeks: CalendarPayload["weeks"][number][] = [];
  do {
    const days: CalendarDay[] = [];
    for (let i = 0; i < 7; i++) {
      days.push(makeDay(iso(cursor), cursor.getDate(), { out: cursor.getMonth() !== month - 1 }));
      cursor.setDate(cursor.getDate() + 1);
    }
    weeks.push({ week: weeks.length + 1, days });
  } while (cursor.getMonth() === month - 1);
  return samplePayload({ year, month, today, weeks, tasks: [], upcoming: [] });
}

describe("il calendario montato come lo monta l'app", () => {
  let container: HTMLElement;
  const onAction = vi.fn();
  // Ogni payload nuovo arriva in un elemento nuovo, come nell'app.
  const show = async (payload: CalendarPayload): Promise<void> => {
    mountTree(container, { node: "custom", ns: "fub:calendar", payload, fallback: [] } as never, onAction);
    await Promise.resolve();
  };
  const cell = (iso: string) => container.querySelector<HTMLButtonElement>(`.cal-day[data-day="${iso}"]`)!;
  const chosen = () => container.querySelector<HTMLElement>(".cal-day[data-sel]")?.dataset.day;
  const press = (key: string, repeat = false) =>
    document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, repeat, bubbles: true }));
  const asked = () => onAction.mock.calls.map(([ref]) => (ref as ActionRef).action);

  beforeEach(() => {
    registerCalendarRenderer();
    onAction.mockClear();
    container = document.createElement("div");
    document.body.append(container);
  });
  afterEach(() => {
    unmountTree(container);
    container.remove();
  });

  it("PagGiù porta giorno scelto e fuoco nel mese che arriva", async () => {
    await show(wholeMonth(2026, 11));
    cell("2026-11-15").focus();
    press("PageDown");
    expect(asked()).toEqual(["calendar.next"]);
    await show(wholeMonth(2026, 12));
    expect(chosen()).toBe("2026-12-15");
    expect(document.activeElement).toBe(cell("2026-12-15"));
  });

  it("un ridisegno per altro non riporta il giorno scelto a oggi e non toglie il fuoco", async () => {
    await show(wholeMonth(2026, 11));
    cell("2026-11-20").click();
    expect(document.activeElement).toBe(cell("2026-11-20"));
    await show({ ...wholeMonth(2026, 11), unread: 3 });
    expect(chosen()).toBe("2026-11-20");
    expect(document.activeElement).toBe(cell("2026-11-20"));
  });

  it("un ridisegno arrivato prima del mese chiesto non fa perdere il giorno d'arrivo", async () => {
    await show(wholeMonth(2026, 11));
    cell("2026-11-30").click();
    press("ArrowRight");
    await show({ ...wholeMonth(2026, 11), unread: 3 });
    await show(wholeMonth(2026, 12));
    expect(chosen()).toBe("2026-12-01");
  });

  it("chi è andato altrove col fuoco ci resta", async () => {
    await show(wholeMonth(2026, 11));
    cell("2026-11-15").focus();
    press("PageDown");
    const field = document.createElement("input");
    document.body.append(field);
    field.focus();
    await show(wholeMonth(2026, 12));
    expect(document.activeElement).toBe(field);
    field.remove();
  });

  it("dopo ‹ › il giorno scelto sta nel mese mostrato, con la riga della sua nota", async () => {
    await show(wholeMonth(2026, 11));
    const next = () => container.querySelector<HTMLElement>('[data-cal-nav="1"]')!;
    next().focus();
    next().click();
    await show(wholeMonth(2026, 12));
    // Il fuoco resta sul bottone: premuto ancora, gira un altro mese.
    expect(document.activeElement).toBe(next());
    expect(chosen()).toBe("2026-12-15");
    expect(container.querySelector('[data-day-new="2026-12-15"]')).not.toBeNull();
  });

  it("dal giorno di un altro mese la freccia va verso quel mese", async () => {
    // Novembre 2026 comincia di domenica: Inizio porta al 26 ottobre.
    await show(wholeMonth(2026, 11));
    cell("2026-11-01").click();
    press("Home");
    expect(chosen()).toBe("2026-10-26");
    press("ArrowRight");
    expect(asked()).toEqual(["calendar.prev"]);
    await show(wholeMonth(2026, 10));
    expect(chosen()).toBe("2026-10-27");
  });

  it("un tasto tenuto premuto non salta un mese", async () => {
    await show(wholeMonth(2026, 11));
    cell("2026-11-30").click();
    press("ArrowRight");
    press("ArrowRight", true);
    press("ArrowRight", true);
    expect(asked()).toEqual(["calendar.next"]);
  });

  it("PagGiù e PagSu contano dal giorno col fuoco, anche se è di un altro mese", async () => {
    // Dicembre finisce di giovedì: nella sua ultima settimana c'è il 3 gennaio.
    await show(wholeMonth(2026, 12));
    cell("2026-12-30").click();
    press("End");
    expect(document.activeElement).toBe(cell("2027-01-03"));
    press("PageUp");
    expect(chosen()).toBe("2026-12-03");
    expect(asked()).toEqual([]);

    cell("2026-12-30").click();
    press("End");
    press("PageDown");
    expect(onAction).toHaveBeenCalledWith(act("calendar.next", { months: 2 }), []);
    await show(wholeMonth(2027, 2));
    expect(chosen()).toBe("2027-02-03");
    expect(document.activeElement).toBe(cell("2027-02-03"));

    onAction.mockClear();
    cell("2027-02-10").click();
    press("PageUp");
    expect(onAction).toHaveBeenCalledWith(act("calendar.prev"), []);
  });

  it("«Oggi» nel mese mostrato sceglie oggi e ci mette il fuoco", async () => {
    await show(wholeMonth(2026, 11));
    cell("2026-11-20").click();
    container.querySelector<HTMLElement>('[data-cal-nav="0"]')!.click();
    expect(chosen()).toBe("2026-11-15");
    expect(document.activeElement).toBe(cell("2026-11-15"));
  });

  it("«Oggi» scorre verso oggi: avanti da un mese passato, indietro da uno futuro", () => {
    const direction = (payload: CalendarPayload): number | undefined => {
      const onMove = vi.fn();
      const lifetime = openLifetime();
      const grid = calendarGrid(payload, { onAction, lifetime, onMove });
      grid.querySelector<HTMLElement>('[data-cal-nav="0"]')!.click();
      lifetime.close();
      return onMove.mock.calls[0]?.[0].dir;
    };
    expect(direction(wholeMonth(2025, 12))).toBe(1);
    expect(direction(wholeMonth(2027, 1))).toBe(-1);
  });

  it("chi stava su oggi ci resta dopo mezzanotte", async () => {
    await show(wholeMonth(2026, 11));
    await show(wholeMonth(2026, 11, "2026-11-16"));
    expect(chosen()).toBe("2026-11-16");
  });

  it("spuntato un compito, il fuoco resta sulla sua riga", async () => {
    const day = "2026-11-15";
    const task = (at: number, done: boolean) => ({
      day, text: "Uguale", doc: "A.md", title: "A", done, toggle: act("calendar.toggle", { doc: "A.md", at }),
    });
    await show({ ...wholeMonth(2026, 11), tasks: [task(0, false), task(9, false)] });
    const rows = () => [...container.querySelectorAll<HTMLElement>('.cal-agenda [role="treeitem"]')];
    rows()[2]!.focus();
    await show({ ...wholeMonth(2026, 11), tasks: [task(0, false), task(9, true)] });
    expect(document.activeElement).toBe(rows()[2]);
  });

  it("«In arrivo» tiene due compiti con le stesse parole", async () => {
    const task = (at: number) => ({
      day: "2026-11-18", text: "Uguale", doc: "A.md", title: "A", done: false, toggle: act("calendar.toggle", { doc: "A.md", at }),
    });
    await show({ ...wholeMonth(2026, 11), tasks: [task(0), task(9)], upcoming: [task(9)] });
    expect(container.querySelectorAll(".cal-agenda .row-box")).toHaveLength(2);
  });
});
