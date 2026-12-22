// La scena del calendario della cornice (`fub:calendar`, `piano/cornice-margine` T6):
// novembre 2026 con oggi il 19, note del giorno con 1, 2 e 3 righe, un compito
// in ritardo, uno aperto, uno fatto e due «In arrivo». La nota del 17 è la guida
// di Fub, che il vault finto ha davvero: aperta quella, il giorno è `data-open`.
import type { UiNode, ViewUpdate } from "../src/host/contract";
import type { CalendarDay, CalendarPayload, CalendarTask, CalendarWeek } from "../src/ui/calendar";
import { calendarTree } from "./calendar-fixture";

const TODAY = "2026-11-19";

function isoOf(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

function isoWeek(d: Date): number {
  const copy = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = copy.getUTCDay() || 7;
  copy.setUTCDate(copy.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(copy.getUTCFullYear(), 0, 1));
  return Math.ceil((((copy.getTime() - yearStart.getTime()) / 86_400_000) + 1) / 7);
}

const NOTES: Record<string, { title: string; lines: number; doc?: string }> = {
  "2026-11-03": { title: "2026-11-03", lines: 1 },
  "2026-11-12": { title: "2026-11-12", lines: 2 },
  "2026-11-17": { title: "2026-11-17", lines: 1, doc: "Guida/Sintassi di Fub.md" },
  "2026-11-19": { title: "2026-11-19", lines: 3 },
};

const INITIAL_TASKS: readonly CalendarTask[] = [
  {
    day: "2026-11-12",
    text: "Spedire le bozze",
    doc: "Progetti/Mostra.md",
    title: "Mostra",
    done: false,
    toggle: { action: "calendar.toggle", payload: { doc: "Progetti/Mostra.md", at: 0 } },
  },
  {
    day: "2026-11-19",
    text: "Rileggere la prefazione",
    doc: "Progetti/Mostra.md",
    title: "Mostra",
    done: false,
    toggle: { action: "calendar.toggle", payload: { doc: "Progetti/Mostra.md", at: 1 } },
  },
  {
    day: "2026-11-19",
    text: "Controllare le misure",
    doc: "Progetti/Mostra.md",
    title: "Mostra",
    done: true,
    toggle: { action: "calendar.toggle", payload: { doc: "Progetti/Mostra.md", at: 2 } },
  },
  {
    day: "2026-11-24",
    text: "Chiamare la tipografia",
    doc: "Progetti/Mostra.md",
    title: "Mostra",
    done: false,
    toggle: { action: "calendar.toggle", payload: { doc: "Progetti/Mostra.md", at: 3 } },
  },
  {
    day: "2026-12-03",
    text: "Consegna catalogo",
    doc: "Progetti/Mostra.md",
    title: "Mostra",
    done: false,
    toggle: { action: "calendar.toggle", payload: { doc: "Progetti/Mostra.md", at: 4 } },
  },
];

export interface CalendarBenchScene {
  render(): UiNode;
  act(action: string, payload: unknown): ViewUpdate;
}

export function createCalendarBenchScene(): CalendarBenchScene {
  let year = 2026;
  let month = 11;
  const doneSet = new Set<number>([2]);
  const notes = { ...NOTES };

  const buildPayload = (): CalendarPayload => {
    const first = new Date(Date.UTC(year, month - 1, 1));
    const dow = first.getUTCDay() || 7; // lunedì = 1
    const offset = dow - 1;
    const len = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const weekCount = Math.ceil((offset + len) / 7);
    const start = new Date(Date.UTC(year, month - 1, 1 - offset));

    const tasks = INITIAL_TASKS.map((item, idx) => ({
      ...item,
      done: doneSet.has(idx),
    }));

    const weeks: CalendarWeek[] = [];
    for (let w = 0; w < weekCount; w++) {
      const days: CalendarDay[] = [];
      let monday = new Date(start.getTime() + w * 7 * 86_400_000);
      for (let d = 0; d < 7; d++) {
        const cur = new Date(start.getTime() + (w * 7 + d) * 86_400_000);
        const iso = isoOf(cur);
        const noteInfo = notes[iso] ?? null;
        const dayTasks = tasks.filter((x) => x.day === iso);
        const open = dayTasks.filter((x) => !x.done).length;
        days.push({
          date: iso,
          day: cur.getUTCDate(),
          out: cur.getUTCMonth() + 1 !== month,
          note: noteInfo ? { doc: noteInfo.doc ?? `Daily/${iso}.md`, title: noteInfo.title } : null,
          lines: noteInfo ? noteInfo.lines : 0,
          tasks: dayTasks.length,
          open,
          late: open > 0 && iso < TODAY,
          open_action: { action: "calendar.open", payload: { date: iso } },
        });
      }
      weeks.push({ week: isoWeek(monday), days });
    }

    const lastIso = weeks[weeks.length - 1]!.days[6]!.date;
    const firstIso = weeks[0]!.days[0]!.date;
    return {
      v: 1,
      year,
      month,
      first_dow: 1,
      today: TODAY,
      weeks,
      tasks: tasks.filter((x) => x.day >= firstIso && x.day <= lastIso),
      upcoming: tasks.filter((x) => !x.done && x.day > lastIso).slice(0, 3),
      unread: 0,
      tasks_unserved: false,
      prev: { action: "calendar.prev", payload: null },
      next: { action: "calendar.next", payload: null },
      today_action: { action: "calendar.today", payload: null },
    };
  };

  const render = (): UiNode => ({
    node: "custom",
    ns: "fub:calendar",
    payload: buildPayload(),
    fallback: [calendarTree()],
  });

  const act = (action: string, payload: unknown): ViewUpdate => {
    if (action === "calendar.prev") {
      if (month === 1) {
        year -= 1;
        month = 12;
      } else {
        month -= 1;
      }
      return { kind: "replace", root: render() };
    }
    if (action === "calendar.next") {
      if (month === 12) {
        year += 1;
        month = 1;
      } else {
        month += 1;
      }
      return { kind: "replace", root: render() };
    }
    if (action === "calendar.today") {
      year = 2026;
      month = 11;
      return { kind: "replace", root: render() };
    }
    if (action === "calendar.open" && payload && typeof payload === "object") {
      // Un giorno vuoto: nasce la nota, come fa il componente vero.
      const { date } = payload as { date?: string };
      if (date && !(date in notes)) notes[date] = { title: date, lines: 1 };
      return { kind: "replace", root: render() };
    }
    if (action === "calendar.toggle" && payload && typeof payload === "object") {
      const at = (payload as { at?: number }).at;
      if (typeof at === "number") {
        if (doneSet.has(at)) doneSet.delete(at);
        else doneSet.add(at);
      }
      return { kind: "replace", root: render() };
    }
    return { kind: "replace", root: render() };
  };

  return { render, act };
}
