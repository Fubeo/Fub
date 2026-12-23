// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActionRef } from "../host/contract";
import {
  acceptsCalendar,
  calendarGrid,
  renderCalendar,
  type CalendarDay,
  type CalendarPayload,
} from "./calendar";
import { openLifetime } from "./lifetime";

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
