// Il mese da cui si sceglie un giorno, nei riquadri delle date della nota: il
// promemoria (`reminder-picker.ts`), la scadenza (`due-picker.ts`) e le
// proprietà (`page/properties/editors.ts`). È la testata `‹ mese anno ›` e la
// griglia `.dp-g` del prototipo, con le frecce, Pagina su e giù, Inizio e Fine
// per muoversi; comincia dal primo giorno della settimana di chi guarda.
import type { Lifetime } from "../../../../ui/lifetime";
import { firstWeekday } from "../../../../state/dates";
import { isoDay } from "./dates";
import { liveStrings } from "./strings";

export function dateOf(iso: string): Date {
  const [year, month, day] = iso.split("-").map(Number) as [number, number, number];
  return new Date(year, month - 1, day);
}

export function addDays(iso: string, days: number): string {
  const date = dateOf(iso);
  date.setDate(date.getDate() + days);
  return isoDay(date);
}

export function addMonths(iso: string, months: number): string {
  const date = dateOf(iso);
  const first = new Date(date.getFullYear(), date.getMonth() + months, 1);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  return isoDay(new Date(first.getFullYear(), first.getMonth(), Math.min(date.getDate(), last)));
}

export function dayButton(className: string, text: string, label?: string): HTMLButtonElement {
  const element = document.createElement("button");
  element.type = "button";
  element.className = className;
  element.textContent = text;
  if (label) element.setAttribute("aria-label", label);
  return element;
}

/// Il mese di un riquadro: la testata e la griglia da mettere nel corpo.
export interface DayCalendar {
  readonly head: HTMLElement;
  readonly grid: HTMLElement;
  /// Il giorno scelto, se c'è.
  selected(): string | null;
  /// Il giorno su cui sta il fuoco della griglia, nel mese mostrato.
  cursor(): string;
  /// Mostra `day` scelto, nel suo mese; `null` toglie la scelta e torna al
  /// mese di oggi.
  show(day: string | null): void;
}

/// Il mese, con `selected` scelto; un clic (o Invio sul giorno a fuoco)
/// chiama `pick`.
export function dayCalendar(own: Lifetime, language: string, today: string, selected: string | null, pick: (day: string) => void): DayCalendar {
  let chosen = selected;
  let cursor = chosen ?? today;
  const weekStart = firstWeekday() % 7;
  /// Quanti giorni sono passati dal primo della sua settimana.
  const intoWeek = (date: Date) => (date.getDay() - weekStart + 7) % 7;

  const head = document.createElement("div");
  head.className = "cm-fub-prop-date-head";
  const previous = dayButton("cm-fub-prop-date-nav", "‹", liveStrings.t("page.properties.date.previous"));
  const next = dayButton("cm-fub-prop-date-nav", "›", liveStrings.t("page.properties.date.next"));
  const title = document.createElement("span");
  title.setAttribute("aria-live", "polite");
  head.append(previous, title, next);

  const grid = document.createElement("div");
  grid.className = "cm-fub-prop-date-grid";
  grid.setAttribute("role", "group");

  const weekdays = (() => {
    const format = new Intl.DateTimeFormat(language, { weekday: "narrow" });
    // Il 4 gennaio 2026 è una domenica.
    return Array.from({ length: 7 }, (_, i) => format.format(new Date(2026, 0, 4 + weekStart + i)));
  })();
  const long = new Intl.DateTimeFormat(language, { weekday: "long", day: "numeric", month: "long", year: "numeric" });

  const draw = (focus: boolean) => {
    const first = dateOf(`${cursor.slice(0, 7)}-01`);
    const month = new Intl.DateTimeFormat(language, { month: "long", year: "numeric" }).format(first);
    title.textContent = month;
    grid.setAttribute("aria-label", month);
    const lead = intoWeek(first);
    const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    const cells: HTMLElement[] = weekdays.map((name) => {
      const cell = document.createElement("span");
      cell.setAttribute("aria-hidden", "true");
      cell.textContent = name;
      return cell;
    });
    for (let i = -lead; i < days; i++) {
      const day = isoDay(new Date(first.getFullYear(), first.getMonth(), i + 1));
      const cell = dayButton("cm-fub-prop-date-day", String(dateOf(day).getDate()), long.format(dateOf(day)));
      cell.dataset.day = day;
      if (i < 0) cell.dataset.outside = "";
      if (day === today) {
        cell.dataset.today = "";
        cell.setAttribute("aria-current", "date");
      }
      cell.setAttribute("aria-pressed", String(day === chosen));
      if (day === chosen) cell.dataset.selected = "";
      cell.tabIndex = day === cursor ? 0 : -1;
      cells.push(cell);
    }
    grid.replaceChildren(...cells);
    if (focus) grid.querySelector<HTMLButtonElement>(`[data-day="${cursor}"]:not([data-outside])`)?.focus();
  };

  own.listen(grid, "click", (event) => {
    const cell = (event.target as Element).closest<HTMLElement>("[data-day]");
    if (cell?.dataset.day) pick(cell.dataset.day);
  });
  own.listen(grid, "keydown", (event) => {
    const moves: Record<string, () => string> = {
      ArrowLeft: () => addDays(cursor, -1),
      ArrowRight: () => addDays(cursor, 1),
      ArrowUp: () => addDays(cursor, -7),
      ArrowDown: () => addDays(cursor, 7),
      PageUp: () => addMonths(cursor, -1),
      PageDown: () => addMonths(cursor, 1),
      Home: () => addDays(cursor, -intoWeek(dateOf(cursor))),
      End: () => addDays(cursor, 6 - intoWeek(dateOf(cursor))),
    };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    event.stopPropagation();
    cursor = move();
    draw(true);
  });
  own.listen(previous, "click", () => {
    cursor = addMonths(cursor, -1);
    draw(false);
  });
  own.listen(next, "click", () => {
    cursor = addMonths(cursor, 1);
    draw(false);
  });

  draw(false);
  return {
    head,
    grid,
    selected: () => chosen,
    cursor: () => cursor,
    show(day) {
      chosen = day;
      cursor = day ?? today;
      draw(false);
    },
  };
}
