// Il calendario della cornice (`fub:calendar`, `piano/cornice-margine` T6).
// Disegna il mese di foglietti (`.cal`) e, nella vista Calendario, l'agenda
// del giorno scelto e i compiti in arrivo. `calendarGrid` si esporta anche
// per il riquadro «Il mese» della Scrivania (T12).
import type { ActionRef } from "../host/contract";
import { plural, t, type Key } from "../i18n/strings";
import { animate } from "../moto/animate";
import { activeDoc } from "../state/layout";
import { on } from "../state/store";
import { focusLost } from "./a11y";
import { registerCustomRenderer, type OnAction } from "./custom";
import { iconEl, registerIcon } from "./icons";
import { openLifetime, type Lifetime } from "./lifetime";
import { notify } from "./notify";
import { setTooltip } from "./tooltip";

export const CALENDAR_NS = "fub:calendar";

const SHEET_PATHS = [
  "M13 3.75H8.5a3 3 0 0 0-3 3v10.5a3 3 0 0 0 3 3h7a3 3 0 0 0 3-3V9.25",
  "M13 3.75v3.5a2 2 0 0 0 2 2h3.5",
] as const;

const BOX_PATH = "M13.5 4.5H7.5a3 3 0 0 0-3 3v9a3 3 0 0 0 3 3h9a3 3 0 0 0 3-3v-5.5";

let iconsRegistered = false;
export function ensureCalendarIcons(): void {
  if (iconsRegistered) return;
  iconsRegistered = true;
  const defs: ReadonlyArray<readonly [string, readonly string[]]> = [
    ["caret-left", ["M14.25 7.25L9.5 12l4.75 4.75"]],
    ["caret-right", ["M9.75 7.25L14.5 12l-4.75 4.75"]],
    ["day-new", [...SHEET_PATHS, "M11.75 11.75v5M9.25 14.25h5"]],
    ["task", [BOX_PATH, "M8.75 12.25l3 3L20.25 5.75"]],
  ];
  for (const [name, paths] of defs) {
    try {
      registerIcon(name, paths);
    } catch {
      // Già registrata da un altro modulo o test.
    }
  }
}

export interface CalendarDayNote {
  readonly doc: string;
  readonly title: string;
}

export interface CalendarDay {
  readonly date: string;
  readonly day: number;
  readonly out: boolean;
  readonly note: CalendarDayNote | null;
  readonly lines: number;
  readonly tasks: number;
  readonly open: number;
  readonly late: boolean;
  readonly open_action: ActionRef;
}

export interface CalendarWeek {
  readonly week: number;
  readonly days: readonly CalendarDay[];
}

export interface CalendarTask {
  readonly day: string;
  readonly text: string;
  readonly doc: string;
  readonly title: string;
  readonly done: boolean;
  readonly toggle: ActionRef;
}

export interface CalendarPayload {
  readonly v: 1;
  readonly year: number;
  readonly month: number;
  readonly first_dow: number;
  readonly today: string;
  readonly weeks: readonly CalendarWeek[];
  readonly tasks: readonly CalendarTask[];
  readonly upcoming: readonly CalendarTask[];
  readonly unread: number;
  readonly tasks_unserved: boolean;
  readonly prev: ActionRef;
  readonly next: ActionRef;
  readonly today_action: ActionRef;
  readonly notice?: "changed" | "read_only" | "failed";
}

function isAction(value: unknown): value is ActionRef {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as ActionRef).action === "string"
  );
}

export function acceptsCalendar(payload: unknown): payload is CalendarPayload {
  if (!payload || typeof payload !== "object") return false;
  const p = payload as Partial<CalendarPayload>;
  return (
    p.v === 1 &&
    typeof p.year === "number" &&
    Number.isInteger(p.year) &&
    typeof p.month === "number" &&
    Number.isInteger(p.month) &&
    p.month >= 1 &&
    p.month <= 12 &&
    typeof p.first_dow === "number" &&
    Number.isInteger(p.first_dow) &&
    p.first_dow >= 1 &&
    p.first_dow <= 7 &&
    typeof p.today === "string" &&
    Array.isArray(p.weeks) &&
    Array.isArray(p.tasks) &&
    Array.isArray(p.upcoming) &&
    typeof p.unread === "number" &&
    typeof p.tasks_unserved === "boolean" &&
    isAction(p.prev) &&
    isAction(p.next) &&
    isAction(p.today_action)
  );
}

/// Un cambio di mese chiesto e non ancora arrivato: da che parte, e il giorno
/// da scegliere all'arrivo (`null`: lo stesso di prima, se nel mese nuovo c'è).
interface MonthMove {
  readonly dir: number;
  readonly iso: string | null;
}

/// Ciò che il calendario sa e il payload no. Un payload nuovo arriva in un
/// elemento nuovo (`ui/node.ts`): chi se ne va lo lascia a chi viene dopo.
interface CalendarMemory {
  readonly payload: CalendarPayload;
  readonly sel: string;
  readonly move: MonthMove | null;
  /// Il giorno la cui nota si sta creando: il foglietto salta quando compare.
  readonly pop: string | null;
  /// Dov'era il fuoco: nel mese, su un bottone che lo gira (il suo passo), o su
  /// una riga dell'agenda (il suo posto).
  readonly focus: "month" | { readonly nav: string } | { readonly row: number } | null;
}

const calendars = new WeakMap<Element, (from: CalendarMemory) => void>();

/// Quanto un tasto aspetta il mese che ha già chiesto, prima di richiederlo.
const MONTH_WAIT_MS = 1000;

function parseIso(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y || 1970, (m || 1) - 1, d || 1);
}

function formatIso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function addDays(iso: string, delta: number): string {
  const d = parseIso(iso);
  d.setDate(d.getDate() + delta);
  return formatIso(d);
}

/// Lo stesso numero di giorno a `delta` mesi da `from` (il mese mostrato, o
/// quello del giorno stesso), o l'ultimo che quel mese ha.
function sameDayIn(iso: string, from: { readonly year: number; readonly month: number }, delta: number): string {
  const d = parseIso(iso);
  const target = new Date(from.year, from.month - 1 + delta, 1);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(d.getDate(), lastDay));
  return formatIso(target);
}

/// `iso` spostato di `delta` mesi.
function addMonths(iso: string, delta: number): string {
  const d = parseIso(iso);
  return sameDayIn(iso, { year: d.getFullYear(), month: d.getMonth() + 1 }, delta);
}

/// L'azione che porta a `away` mesi da quello mostrato. Più di uno solo da un
/// giorno di un altro mese: lo dice il payload (`month_step` in
/// `crates/fub-features/src/calendar_grid.rs`), perché due azioni di fila si
/// perderebbero il ridisegno in mezzo.
function turnTo(payload: CalendarPayload, away: number): ActionRef {
  const ref = away > 0 ? payload.next : payload.prev;
  const months = Math.abs(away);
  return months > 1 ? { ...ref, payload: { months } } : ref;
}

/// Quanti mesi dal mese mostrato al giorno `iso`: negativo se viene prima.
function monthsAway(iso: string, shown: CalendarPayload): number {
  const d = parseIso(iso);
  return monthKey(d.getFullYear(), d.getMonth() + 1) - monthKey(shown.year, shown.month);
}

function isoDow(iso: string): number {
  const js = parseIso(iso).getDay();
  return js === 0 ? 7 : js;
}

function dayDiff(a: string, b: string): number {
  return Math.round((parseIso(a).getTime() - parseIso(b).getTime()) / 86_400_000);
}

function capitalize(s: string): string {
  return s.length > 0 ? s[0]!.toUpperCase() + s.slice(1) : s;
}

function monthName(month: number): string {
  return t(`calendario.mese.${month}` as Key);
}

function weekdayName(dow: number): string {
  return t(`calendario.giorno.${dow}` as Key);
}

function dayLong(iso: string): string {
  const d = parseIso(iso);
  return `${weekdayName(isoDow(iso))} ${d.getDate()} ${monthName(d.getMonth() + 1)}`;
}

/// Il giorno di un compito rispetto a oggi: «ieri», «domani», «lun 23», «12 nov».
export function dueLabel(iso: string, today: string): string {
  const diff = dayDiff(iso, today);
  if (diff === 0) return t("calendario.oggi.rel");
  if (diff === 1) return t("calendario.domani.rel");
  if (diff === -1) return t("calendario.ieri.rel");
  const d = parseIso(iso);
  if (diff > 1 && diff < 7) {
    return `${weekdayName(isoDow(iso)).slice(0, 3)} ${d.getDate()}`;
  }
  return `${d.getDate()} ${monthName(d.getMonth() + 1).slice(0, 3)}`;
}

function daySummary(day: CalendarDay): string {
  const parts: string[] = [];
  if (day.note) parts.push(t("calendario.notaDelGiorno"));
  if (day.tasks > 0) {
    if (day.open > 0) {
      const count =
        day.open === 1
          ? t("calendario.compito", { n: day.open })
          : t("calendario.compiti", { n: day.open });
      parts.push(day.late ? `${count} ${t("calendario.inRitardo")}` : count);
    } else {
      parts.push(t("calendario.compitiFatti"));
    }
  }
  return parts.join(", ");
}

function monthKey(year: number, month: number): number {
  return year * 12 + (month - 1);
}

export interface CalendarGridOptions {
  readonly onAction: OnAction;
  readonly lifetime: Lifetime;
  readonly selected?: string;
  readonly onSelect?: (iso: string, focusGrid: boolean) => void;
  readonly keyPrefix?: string;
  /// Il mese sta per cambiare: lo dice prima dell'azione che lo chiede.
  readonly onMove?: (move: MonthMove) => void;
  readonly slideDir?: number;
  readonly popIso?: string | null;
  /// Il clic apre anche un giorno del mese senza nota: chi riceve l'azione la
  /// crea. Senza, quel giorno si sceglie soltanto.
  readonly openMissing?: boolean;
}

export function calendarGrid(
  payload: CalendarPayload,
  options: CalendarGridOptions,
): HTMLElement {
  ensureCalendarIcons();
  const { onAction, lifetime } = options;
  const sel = options.selected ?? payload.today;
  const openDoc = activeDoc();

  const root = document.createElement("div");
  root.className = "cal";
  if (options.keyPrefix) root.dataset.k = options.keyPrefix;

  // Testata: Mese Anno + ‹ Oggi ›
  const head = document.createElement("div");
  head.className = "cal-head";

  const title = document.createElement("b");
  title.className = "cal-title";
  const monthLabel = capitalize(monthName(payload.month));
  title.append(document.createTextNode(`${monthLabel} `));
  const yearSpan = document.createElement("span");
  yearSpan.textContent = String(payload.year);
  title.append(yearSpan);
  head.append(title);

  const grow = document.createElement("span");
  grow.className = "grow";
  head.append(grow);

  const prevBtn = document.createElement("button");
  prevBtn.type = "button";
  prevBtn.className = "titlebar-btn";
  prevBtn.dataset.calNav = "-1";
  prevBtn.setAttribute("aria-label", t("calendario.mesePrima"));
  setTooltip(prevBtn, t("calendario.mesePrima"));
  const prevSvg = iconEl("caret-left");
  if (prevSvg) prevBtn.append(prevSvg);
  lifetime.listen(prevBtn, "click", () => {
    options.onMove?.({ dir: -1, iso: null });
    onAction(payload.prev, []);
  });
  head.append(prevBtn);

  const nowBtn = document.createElement("button");
  nowBtn.type = "button";
  nowBtn.className = "cal-now";
  nowBtn.dataset.calNav = "0";
  nowBtn.textContent = t("calendario.oggi");
  setTooltip(nowBtn, t("calendario.tornaOggi"));
  lifetime.listen(nowBtn, "click", () => {
    const away = monthsAway(payload.today, payload);
    if (away === 0) options.onSelect?.(payload.today, true);
    else options.onMove?.({ dir: Math.sign(away), iso: payload.today });
    onAction(payload.today_action, []);
  });
  head.append(nowBtn);

  const nextBtn = document.createElement("button");
  nextBtn.type = "button";
  nextBtn.className = "titlebar-btn";
  nextBtn.dataset.calNav = "1";
  nextBtn.setAttribute("aria-label", t("calendario.meseDopo"));
  setTooltip(nextBtn, t("calendario.meseDopo"));
  const nextSvg = iconEl("caret-right");
  if (nextSvg) nextBtn.append(nextSvg);
  lifetime.listen(nextBtn, "click", () => {
    options.onMove?.({ dir: 1, iso: null });
    onAction(payload.next, []);
  });
  head.append(nextBtn);

  root.append(head);

  // Griglia del mese
  const grid = document.createElement("div");
  grid.className = "cal-grid";
  grid.setAttribute("role", "grid");
  grid.setAttribute("aria-label", `${monthLabel} ${payload.year}`);

  // Intestazione giorni della settimana nell'ordine di `first_dow`
  const dowRow = document.createElement("div");
  dowRow.className = "cal-row cal-dow";
  dowRow.setAttribute("role", "row");
  const wkSpacer = document.createElement("span");
  wkSpacer.className = "cal-wk";
  wkSpacer.setAttribute("aria-hidden", "true");
  dowRow.append(wkSpacer);
  for (let i = 0; i < 7; i++) {
    const d = ((payload.first_dow - 1 + i) % 7) + 1;
    const name = weekdayName(d);
    const col = document.createElement("span");
    col.setAttribute("role", "columnheader");
    col.setAttribute("aria-label", name);
    col.textContent = name[0]?.toUpperCase() ?? "";
    dowRow.append(col);
  }
  grid.append(dowRow);

  const allDays = payload.weeks.flatMap((w) => w.days);
  const selInGrid = allDays.some((d) => d.date === sel);
  const tabTarget = selInGrid ? sel : (allDays.find((d) => !d.out)?.date ?? allDays[0]?.date ?? "");
  const dayButtons = new Map<string, { btn: HTMLButtonElement; day: CalendarDay }>();

  for (const week of payload.weeks) {
    const row = document.createElement("div");
    row.className = "cal-row";
    row.setAttribute("role", "row");

    const wk = document.createElement("span");
    wk.className = "cal-wk";
    wk.setAttribute("role", "rowheader");
    wk.setAttribute("aria-label", t("calendario.settimana", { n: week.week }));
    wk.textContent = String(week.week);
    row.append(wk);

    for (const day of week.days) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cal-day";
      btn.setAttribute("role", "gridcell");
      btn.dataset.day = day.date;
      btn.tabIndex = day.date === tabTarget ? 0 : -1;

      if (day.note) btn.dataset.note = "";
      if (day.date === payload.today) btn.dataset.today = "";
      if (day.date === sel) {
        btn.dataset.sel = "";
        btn.setAttribute("aria-selected", "true");
      }
      if (day.note && openDoc === day.note.doc) btn.dataset.open = "";
      if (day.out) btn.dataset.out = "";
      if (day.tasks > 0) {
        btn.dataset.task = day.late ? "late" : day.open > 0 ? "open" : "done";
      }

      const long = dayLong(day.date);
      const summary = daySummary(day);
      btn.setAttribute("aria-label", summary ? `${long}, ${summary}` : long);
      setTooltip(btn, summary ? `${capitalize(long)} · ${summary}` : capitalize(long));

      const num = document.createElement("span");
      num.className = "n";
      num.textContent = String(day.day);
      btn.append(num);

      const lineCount = Math.max(0, Math.min(3, day.lines));
      for (let i = 0; i < lineCount; i++) {
        const ln = document.createElement("i");
        ln.className = "ln";
        btn.append(ln);
      }
      if (day.tasks > 0) {
        const tk = document.createElement("i");
        tk.className = "tk";
        btn.append(tk);
      }

      lifetime.listen(btn, "click", () => {
        if (day.out) {
          const dir = monthsAway(day.date, payload) > 0 ? 1 : -1;
          options.onMove?.({ dir, iso: day.date });
          onAction(dir > 0 ? payload.next : payload.prev, []);
        } else {
          options.onSelect?.(day.date, true);
        }
        if (day.note || (options.openMissing && !day.out)) {
          onAction(day.open_action, []);
        }
      });

      dayButtons.set(day.date, { btn, day });
      row.append(btn);
    }
    grid.append(row);
  }

  // Navigazione da tastiera nella griglia
  let askedAt: number | null = null;
  lifetime.listen(grid, "keydown", (e) => {
    const target = e.target instanceof Element ? e.target.closest<HTMLButtonElement>(".cal-day") : null;
    const current = target?.dataset.day;
    if (!target || !current) return;

    const offset = (isoDow(current) - payload.first_dow + 7) % 7;
    let nextIso: string;
    switch (e.key) {
      case "ArrowLeft": nextIso = addDays(current, -1); break;
      case "ArrowRight": nextIso = addDays(current, 1); break;
      case "ArrowUp": nextIso = addDays(current, -7); break;
      case "ArrowDown": nextIso = addDays(current, 7); break;
      case "PageUp": nextIso = addMonths(current, -1); break;
      case "PageDown": nextIso = addMonths(current, 1); break;
      case "Home": nextIso = addDays(current, -offset); break;
      case "End": nextIso = addDays(current, 6 - offset); break;
      default: return;
    }

    e.preventDefault();
    e.stopPropagation();
    // Il mese chiesto non è ancora arrivato: un tasto tenuto premuto lo
    // chiederebbe di nuovo, e se ne salterebbe uno.
    if (askedAt !== null && (e.repeat || performance.now() - askedAt < MONTH_WAIT_MS)) return;

    const away = monthsAway(nextIso, payload);
    // Inizio e Fine restano nella settimana che si vede.
    if (away !== 0 && e.key !== "Home" && e.key !== "End") {
      askedAt = performance.now();
      target.dataset.dayNext = nextIso;
      options.onMove?.({ dir: Math.sign(away), iso: nextIso });
      onAction(turnTo(payload, away), []);
    } else if (options.onSelect) {
      options.onSelect(nextIso, true);
    } else {
      // Chi non tiene un giorno scelto (la Scrivania) sposta solo il fuoco.
      const cell = dayButtons.get(nextIso)?.btn;
      if (!cell) return;
      for (const { btn } of dayButtons.values()) btn.tabIndex = btn === cell ? 0 : -1;
      cell.focus({ preventScroll: true });
    }
  });

  // Aggiorna `data-open` quando cambia il documento a fuoco, senza rifare la griglia.
  lifetime.add(
    on("active-doc", (doc) => {
      for (const { btn, day } of dayButtons.values()) {
        if (day.note && doc === day.note.doc) {
          btn.dataset.open = "";
        } else {
          delete btn.dataset.open;
        }
      }
    }),
  );

  root.append(grid);

  if (options.slideDir) {
    animate(grid, {
      from: { x: options.slideDir * 12, opacity: 0 },
      spring: "soft",
      whenReduced: "none",
      lifetime,
    });
  }

  if (options.popIso) {
    const cell = dayButtons.get(options.popIso)?.btn;
    if (cell) {
      animate(cell, {
        from: { scale: 0.8 },
        spring: "soft",
        whenReduced: "none",
        lifetime,
      });
    }
  }

  return root;
}

function buildAgenda(
  payload: CalendarPayload,
  sel: string,
  onAction: OnAction,
  lifetime: Lifetime,
  onCreate: (iso: string) => void,
): HTMLElement {
  const container = document.createElement("div");
  container.className = "cal-agenda";
  container.setAttribute("role", "tree");

  const allDays = payload.weeks.flatMap((w) => w.days);
  const dayInfo = allDays.find((d) => d.date === sel) ?? null;

  // Intestazione del giorno scelto
  const sec = document.createElement("div");
  sec.className = "sec";
  sec.setAttribute("role", "presentation");
  sec.append(document.createTextNode(capitalize(dayLong(sel))));
  const rel = dueLabel(sel, payload.today);
  if (
    rel === t("calendario.oggi.rel") ||
    rel === t("calendario.domani.rel") ||
    rel === t("calendario.ieri.rel")
  ) {
    sec.append(document.createTextNode(" "));
    const badge = document.createElement("span");
    badge.className = "n";
    badge.textContent = rel;
    sec.append(badge);
  }
  container.append(sec);

  // Nota del giorno oppure «Crea la nota del giorno»
  if (dayInfo?.note) {
    const row = document.createElement("div");
    row.className = "tree-row";
    row.setAttribute("role", "treeitem");
    row.tabIndex = 0;
    const svg = iconEl("calendar");
    if (svg) row.append(svg);
    const name = document.createElement("span");
    name.className = "row-name";
    name.textContent = dayInfo.note.title;
    row.append(name);
    const activate = () => onAction(dayInfo.open_action, []);
    lifetime.listen(row, "click", activate);
    lifetime.listen(row, "keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        activate();
      }
    });
    container.append(row);
  } else if (dayInfo) {
    const row = document.createElement("div");
    row.className = "tree-row";
    row.setAttribute("role", "treeitem");
    row.tabIndex = 0;
    row.dataset.dayNew = sel;
    const svg = iconEl("day-new");
    if (svg) row.append(svg);
    const name = document.createElement("span");
    name.className = "row-name";
    name.textContent = t("calendario.creaNota");
    row.append(name);
    const activate = () => {
      onCreate(sel);
      onAction(dayInfo.open_action, []);
    };
    lifetime.listen(row, "click", activate);
    lifetime.listen(row, "keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        activate();
      }
    });
    container.append(row);
  }

  const makeTaskRow = (task: CalendarTask): HTMLElement => {
    const row = document.createElement("div");
    row.className = "tree-row";
    row.setAttribute("role", "treeitem");
    row.tabIndex = -1;
    if (task.done) row.dataset.done = "";

    const box = document.createElement("button");
    box.type = "button";
    box.className = "row-box";
    box.tabIndex = -1;
    box.setAttribute("aria-pressed", String(task.done));
    box.setAttribute("aria-label", task.text);
    if (task.done) box.dataset.on = "";
    const check = iconEl("check");
    if (check) box.append(check);
    const toggle = () => onAction(task.toggle, []);
    lifetime.listen(box, "click", (e) => {
      e.stopPropagation();
      toggle();
    });
    row.append(box);

    const text = document.createElement("span");
    text.className = "row-name";
    text.textContent = task.text;
    row.append(text);

    const count = document.createElement("span");
    count.className = "row-count";
    if (!task.done && task.day < payload.today) count.classList.add("late");
    count.textContent = dueLabel(task.day, payload.today);
    row.append(count);

    lifetime.listen(row, "click", toggle);
    lifetime.listen(row, "keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        toggle();
      }
    });
    return row;
  };

  // Compiti del giorno scelto
  for (const task of payload.tasks) {
    if (task.day === sel) {
      container.append(makeTaskRow(task));
    }
  }

  // In arrivo: i primi 3 compiti aperti dopo il giorno scelto
  const seen = new Set<string>();
  const nextTasks: CalendarTask[] = [];
  const pushIfNew = (task: CalendarTask) => {
    if (task.done || task.day <= sel) return;
    // Il posto nella nota distingue due compiti con le stesse parole.
    const at = (task.toggle.payload as { at?: unknown } | null)?.at;
    const key = JSON.stringify([task.doc, task.day, task.text, at]);
    if (seen.has(key)) return;
    seen.add(key);
    nextTasks.push(task);
  };
  for (const task of payload.tasks) pushIfNew(task);
  for (const task of payload.upcoming) pushIfNew(task);
  nextTasks.sort((a, b) => a.day.localeCompare(b.day));
  const top3 = nextTasks.slice(0, 3);
  if (top3.length > 0) {
    const upSec = document.createElement("div");
    upSec.className = "sec";
    upSec.setAttribute("role", "presentation");
    upSec.textContent = t("calendario.inArrivo");
    container.append(upSec);
    for (const task of top3) {
      container.append(makeTaskRow(task));
    }
  }

  if (payload.tasks_unserved) {
    const msg = document.createElement("div");
    msg.className = "cal-notice";
    msg.textContent = t("calendario.indiceSpento");
    container.append(msg);
  } else if (payload.unread > 0) {
    const msg = document.createElement("div");
    msg.className = "cal-notice";
    msg.textContent = plural(payload.unread, "calendario.altreNote.one", "calendario.altreNote");
    container.append(msg);
  }

  // Frecce su/giù tra i treeitem dell'agenda
  lifetime.listen(container, "keydown", (e) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const items = [...container.querySelectorAll<HTMLElement>('[role="treeitem"]')];
    const idx = items.indexOf(e.target as HTMLElement);
    if (idx < 0) return;
    e.preventDefault();
    const next = items[e.key === "ArrowDown" ? Math.min(items.length - 1, idx + 1) : Math.max(0, idx - 1)];
    if (next) {
      for (const item of items) item.tabIndex = item === next ? 0 : -1;
      next.focus();
    }
  });

  return container;
}

export function renderCalendar(
  host: HTMLElement,
  raw: unknown,
  onAction: OnAction,
): () => void {
  if (!acceptsCalendar(raw)) return () => {};
  const payload = raw;
  ensureCalendarIcons();

  if (payload.notice) {
    const key = `calendario.avviso.${payload.notice}` as Key;
    notify(t(key), "guasto");
  }

  let innerLife: Lifetime | null = null;
  const inGrid = (iso: string): boolean => payload.weeks.some((w) => w.days.some((d) => d.date === iso));
  // L'agenda dice solo dei giorni che il mese porta: se quello scelto non c'è,
  // vale lo stesso giorno del mese mostrato.
  const shown = (iso: string): string => (inGrid(iso) ? iso : sameDayIn(iso, payload, 0));
  let currentSel = shown(payload.today);
  let move: MonthMove | null = null;
  let pop: string | null = null;

  const mount = (focusGrid: boolean, slide: number, popIso: string | null): void => {
    innerLife?.close();
    innerLife = openLifetime();
    host.replaceChildren();

    const cal = calendarGrid(payload, {
      onAction,
      lifetime: innerLife,
      selected: currentSel,
      slideDir: slide,
      popIso,
      onMove: (asked) => { move = asked; },
      onSelect: (iso, shouldFocus) => {
        currentSel = iso;
        move = null;
        mount(shouldFocus, 0, null);
      },
    });
    const agenda = buildAgenda(payload, currentSel, onAction, innerLife, (iso) => { pop = iso; });
    host.append(cal, agenda);

    if (focusGrid) {
      const target =
        host.querySelector<HTMLButtonElement>(`.cal-day[data-day="${currentSel}"]`) ??
        host.querySelector<HTMLButtonElement>('.cal-day[tabindex="0"]');
      target?.focus({ preventScroll: true });
    }
  };

  mount(false, 0, null);

  const agendaRows = (): HTMLElement[] =>
    [...host.querySelectorAll<HTMLElement>('.cal-agenda [role="treeitem"]')];

  const memory = (): CalendarMemory => {
    const active = document.activeElement;
    const held = active && host.contains(active) ? active : null;
    const row = held?.closest<HTMLElement>('[role="treeitem"]');
    const nav = held?.closest<HTMLElement>("[data-cal-nav]")?.dataset.calNav;
    return {
      payload,
      sel: currentSel,
      move,
      pop,
      focus: !held ? null : row ? { row: agendaRows().indexOf(row) } : nav !== undefined ? { nav } : "month",
    };
  };

  const adopt = (from: CalendarMemory): void => {
    const arrived = from.payload.year !== payload.year || from.payload.month !== payload.month;
    let slide = 0;
    if (from.move && arrived) {
      currentSel = shown(from.move.iso ?? from.sel);
      slide = from.move.dir;
    } else {
      // Il mese chiesto deve ancora arrivare: questo è un altro ridisegno.
      move = from.move;
      // Chi stava su oggi ci resta anche dopo mezzanotte.
      currentSel = shown(from.sel === from.payload.today ? payload.today : from.sel);
    }
    const born = from.pop !== null
      && payload.weeks.some((w) => w.days.some((d) => d.date === from.pop && d.note !== null));
    if (!born) pop = from.pop;
    // Chi nel frattempo è andato altrove ci resta.
    const focus = focusLost() ? from.focus : null;
    mount(focus === "month", slide, born ? from.pop : null);
    if (focus === null || focus === "month") return;
    if ("nav" in focus) {
      host.querySelector<HTMLElement>(`[data-cal-nav="${focus.nav}"]`)?.focus({ preventScroll: true });
    } else {
      const rows = agendaRows();
      const row = rows[Math.min(focus.row, rows.length - 1)];
      for (const each of rows) each.tabIndex = each === row ? 0 : -1;
      row?.focus({ preventScroll: true });
    }
  };
  calendars.set(host, adopt);

  return () => {
    const scope = host.isConnected ? host.parentElement : null;
    const left = scope && memory();
    innerLife?.close();
    innerLife = null;
    if (!scope || !left) return;
    // Chi smonta sostituisce `host` subito dopo, nello stesso giro.
    queueMicrotask(() => {
      const next = [...scope.querySelectorAll(".ui-custom")].find((el) => el !== host && calendars.has(el));
      if (next) calendars.get(next)!(left);
    });
  };
}

export function registerCalendarRenderer(): void {
  ensureCalendarIcons();
  registerCustomRenderer(CALENDAR_NS, renderCalendar, acceptsCalendar);
}
