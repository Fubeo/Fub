// Il campo `date_picker` delle viste del kernel (il pannello Proprietà, i
// moduli dei plugin), nella lingua di Fub (UX-313), e il campo data e ora del
// nodo `fub.date_time`.
//
// Prima era un `<input type=date>` nativo, che segue la lingua del sistema e
// non quella di Fub: con Fub in italiano su un sistema in inglese mostrava
// 01/30/2027. Adesso è il campo `.dp-in` del prototipo (`datePicker`): un
// testo che mostra la data come si legge nella lingua di Fub (30/01/2027) e
// capisce le date a parole come la testata della nota («venerdì», «20
// marzo», 30/1/2027), con accanto il calendario del riquadro `.dp`. Il
// valore che il campo manda al kernel resta il giorno ISO (`2027-01-30`):
// il file non cambia forma. Un testo che non è una data non manda niente di
// nuovo: resta scritto, segnato, e il campo rimanda il giorno di prima.
//
// # Data e ora
//
// Una data con l'ora arriva come nodo `Custom` di `ns` `fub.date_time`
// (`fub_abi::ui::DATE_TIME_NS`) col ripiego di un solo `text_input` con la
// forma del file (`2027-01-30T14:30:15+02:00`). Questa shell disegna quel
// `text_input` con lo stesso scheletro della data (`data-kind="date_time"`):
// si legge `30/01/2027 14:30` in italiano e `01/30/2027 02:30 PM` in inglese,
// come l'ora della testata; il calendario cambia il giorno e lascia l'ora. Al
// kernel torna la forma del file: il giorno e l'ora scritti, il separatore di
// prima, i secondi finché l'ora non cambia, il fuso sempre.
import { openPopover, type PopoverHandle } from "../kit";
import { resolvedLanguage, t } from "../i18n/strings";
import { firstWeekday } from "../state/dates";
import { isoDay, parseDateInput, saidDay } from "../editors/text/profiles/markdown/dates";
import { addDays, dateOf, dayButton, dayCalendar } from "../editors/text/profiles/markdown/day-calendar";
import { liveStrings } from "../editors/text/profiles/markdown/strings";
import { iconEl } from "./icons";
import { setTooltip } from "./tooltip";
import { openLifetime } from "./lifetime";

/// Il `ns` del nodo data e ora, gemello di `fub_abi::ui::DATE_TIME_NS`.
export const DATE_TIME_NS = "fub.date_time";

/// Che cosa dice il campo: un giorno, o un giorno con l'ora.
export type DateKind = "date" | "date_time";

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
/// Un istante nella forma del file: il giorno, il separatore (`T` o uno
/// spazio), `HH:MM`, e ciò che segue (i secondi, il fuso).
const STAMP = /^(\d{4}-\d{2}-\d{2})([T ])(\d{2}):(\d{2})(.*)$/;
/// Il fuso in coda a ciò che segue `HH:MM`: `Z`, `+02:00`, `-0500`, `+02`.
const ZONE = /(?:Z|[+-]\d{2}(?::?\d{2})?)$/i;

/// Il campo disegnato adesso è il ripiego di un nodo data e ora: lo dice
/// `asDateTime` mentre `ui/node.ts` disegna o riallinea quel ripiego.
let drawingDateTimeNow = false;

/// Esegue `run` (il disegno del ripiego di un nodo `Custom`) sapendo se quel
/// nodo è una data e ora: il suo `text_input` nasce allora con lo scheletro
/// della data. Un nodo `Custom` dentro, di un altro `ns`, rimette il segno a
/// posto per sé.
export function asDateTime<T>(ns: string, run: () => T): T {
  const before = drawingDateTimeNow;
  drawingDateTimeNow = ns === DATE_TIME_NS;
  try {
    return run();
  } finally {
    drawingDateTimeNow = before;
  }
}

/// Vero mentre si disegna il ripiego di un nodo data e ora.
export function drawingDateTime(): boolean {
  return drawingDateTimeNow;
}

/// Il campo è una data (o una data e ora): il suo scheletro è quello di
/// `dateSkeleton`, anche quando il nodo è il `text_input` del ripiego di
/// `fub.date_time`.
export function isDateField(el: HTMLElement): boolean {
  return el.classList.contains("ui-date-picker");
}

function validDay(iso: string): boolean {
  return ISO_DAY.test(iso) && isoDay(dateOf(iso)) === iso;
}

/// Un giorno ISO come si legge in `language`, in cifre: «30/01/2027» in
/// italiano, «01/30/2027» in inglese. Un valore che non è un giorno ISO
/// resta com'è: si vede ciò che c'è, niente si inventa.
export function shownDate(iso: string, language: string): string {
  if (!validDay(iso)) return iso;
  return new Intl.DateTimeFormat(language, { day: "2-digit", month: "2-digit", year: "numeric" }).format(dateOf(iso));
}

/// Un istante della forma del file come si legge in `language`: il giorno in
/// cifre e l'ora come la scrive la testata («30/01/2027 14:30», «01/30/2027
/// 02:30 PM»). I secondi e il fuso non si mostrano, ma restano nel file. Un
/// valore che non è un istante resta com'è.
export function shownDateTime(value: string, language: string): string {
  const stamp = STAMP.exec(value);
  if (!stamp) return shownDate(value, language);
  const [hours, minutes] = [Number(stamp[3]), Number(stamp[4])];
  if (!validDay(stamp[1]!) || hours > 23 || minutes > 59) return value;
  const clock = new Intl.DateTimeFormat(language, { hour: "2-digit", minute: "2-digit" }).format(new Date(2000, 0, 1, hours, minutes));
  return `${shownDate(stamp[1]!, language)} ${clock}`;
}

/// Il giorno ISO che il testo scritto dice, `""` per il campo vuoto, `null`
/// se non è una data. La regola è quella del campo della data della testata
/// (`parseDateInput`): le cifre si leggono nell'ordine della lingua.
export function typedDate(text: string, language: string, today: Date = new Date()): string | null {
  if (text.trim() === "") return "";
  return parseDateInput(text, today, firstWeekday(), language)?.date ?? null;
}

/// L'ora a dodici ore («2:30 PM», «12 am») come la legge `parseDateInput`, a
/// ventiquattro («14:30»). Il resto del testo resta com'è.
function twentyFourHours(text: string): string {
  const twelve = /^(.*?)\s*\b(\d{1,2})(?:[:.](\d{2}))?\s*([ap])\.?\s?m\.?$/iu.exec(text);
  if (!twelve) return text;
  const hours = Number(twelve[2]);
  if (hours < 1 || hours > 12) return text;
  const clock = (hours % 12) + (twelve[4]!.toLowerCase() === "p" ? 12 : 0);
  return `${twelve[1]} ${String(clock).padStart(2, "0")}:${twelve[3] ?? "00"}`.trim();
}

/// Il giorno `day` con l'ora `time` (`HH:MM`, o `null` per tenere quella di
/// prima), nella forma di `previous`: lo stesso separatore, i secondi finché
/// l'ora non cambia, il fuso sempre. Senza ora né prima né adesso, il giorno
/// e basta.
export function stampOf(day: string, time: string | null, previous: string): string {
  const stamp = STAMP.exec(previous);
  const was = stamp ? `${stamp[3]}:${stamp[4]}` : null;
  const clock = time ?? was;
  if (clock === null) return day;
  if (!stamp) return `${day}T${clock}`;
  const tail = clock === was ? stamp[5]! : (ZONE.exec(stamp[5]!)?.[0] ?? "");
  return `${day}${stamp[2]}${clock}${tail}`;
}

/// L'istante che il testo scritto dice, nella forma di `previous`; `""` per
/// il campo vuoto, `null` se non è una data. Capisce ciò che capisce la
/// testata («venerdì alle 9», «30/1/2027 14:30»), l'ora a dodici ore e un'ora
/// sola, che cambia l'ora del giorno di prima. Un giorno senza ora tiene
/// l'ora di prima.
export function typedDateTime(text: string, previous: string, language: string, today: Date = new Date()): string | null {
  const value = twentyFourHours(text.trim().replace(/,\s*/g, " "));
  if (value === "") return "";
  const parsed = parseDateInput(value, today, firstWeekday(), language);
  if (parsed) return stampOf(parsed.date, parsed.time, previous);
  const alone = /^(\d{1,2})[:.](\d{2})$/.exec(value);
  const stamp = STAMP.exec(previous);
  if (!alone || !stamp || Number(alone[1]) > 23 || Number(alone[2]) > 59) return null;
  return stampOf(stamp[1]!, `${alone[1]!.padStart(2, "0")}:${alone[2]}`, previous);
}

function kindOf(input: HTMLInputElement): DateKind {
  return input.closest<HTMLElement>(".ui-date-picker")?.dataset.kind === "date_time" ? "date_time" : "date";
}

function shown(value: string, kind: DateKind, language: string): string {
  return kind === "date_time" ? shownDateTime(value, language) : shownDate(value, language);
}

/// Ciò che il testo del campo dice adesso, nella forma del file.
function typed(input: HTMLInputElement, language: string): string | null {
  return kindOf(input) === "date_time"
    ? typedDateTime(input.value, input.dataset.iso ?? "", language)
    : typedDate(input.value, language);
}

/// Lo scheletro: la riga `.ui-date-row` col testo e il pulsante del
/// calendario, dentro il contenitore `.ui-date-picker` del campo.
export function dateSkeleton(kind: DateKind = "date"): HTMLElement {
  const el = document.createElement("div");
  el.className = "ui-date-picker";
  el.dataset.kind = kind;
  const row = document.createElement("div");
  row.className = "ui-date-row";
  const input = document.createElement("input");
  input.type = "text";
  input.autocomplete = "off";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "ui-date-button";
  const icon = iconEl("prop-date");
  icon?.setAttribute("aria-hidden", "true");
  if (icon) button.append(icon);
  row.append(input, button);
  el.append(row);
  // Uscendo, il testo capito torna nella forma della lingua («30/1/27» →
  // «30/01/2027»); quello non capito resta, segnato, finché lo si corregge.
  input.addEventListener("blur", () => {
    const language = resolvedLanguage();
    const value = typed(input, language);
    input.toggleAttribute("aria-invalid", value === null);
    if (value !== null) input.value = shown(value, kindOf(input), language);
  });
  input.addEventListener("input", () => input.removeAttribute("aria-invalid"));
  button.addEventListener("click", () => openCalendar(input, button));
  return el;
}

/// Scrive nel campo il valore del provider, senza toccare chi sta scrivendo.
/// Il valore del file resta sul campo: è ciò che si rimanda se il testo non
/// è una data, e la forma (separatore, secondi, fuso) di ciò che si scrive.
export function writeDate(input: HTMLInputElement, value: string): void {
  const language = resolvedLanguage();
  const kind = kindOf(input);
  input.dataset.iso = value;
  input.placeholder = t(kind === "date_time" ? "views.date_time.placeholder" : "views.date.placeholder");
  const button = input.parentElement?.querySelector<HTMLButtonElement>(".ui-date-button");
  button?.setAttribute("aria-label", t("views.date.pick"));
  if (button) setTooltip(button, t("views.date.pick"));
  if (document.activeElement === input) return;
  input.value = shown(value, kind, language);
  input.removeAttribute("aria-invalid");
}

/// Il valore da mandare, nella forma del file: ciò che il testo scritto
/// dice; se il testo non è una data, il valore di prima, e il campo lo dice.
export function readDate(input: HTMLInputElement): string {
  const value = typed(input, resolvedLanguage());
  input.toggleAttribute("aria-invalid", value === null);
  return value ?? input.dataset.iso ?? "";
}

/// Il riquadro aperto, uno per finestra.
let open: PopoverHandle | null = null;

/// Il riquadro `.dp` del prototipo sotto il campo: scelte rapide, il mese,
/// «Togli la data». Un giorno scelto va nel campo (con l'ora di prima, per
/// una data e ora) e il campo manda la sua azione, come se lo si fosse
/// scritto.
function openCalendar(input: HTMLInputElement, button: HTMLButtonElement): void {
  if (input.disabled) return;
  open?.close();
  const own = openLifetime();
  const language = resolvedLanguage();
  const kind = kindOf(input);
  const now = new Date();
  const today = isoDay(now);
  // Ciò che il campo dice adesso, anche se non è ancora mandato.
  const base = typed(input, language) || input.dataset.iso || "";
  const selected = validDay(base.slice(0, 10)) ? base.slice(0, 10) : null;

  const body = document.createElement("div");
  body.className = "cm-fub-prop-date ui-date-calendar";
  const quick = document.createElement("div");
  quick.className = "cm-fub-prop-date-quick";
  for (const [label, day] of [
    ["page.properties.date.today", today],
    ["page.properties.date.tomorrow", addDays(today, 1)],
    ["page.properties.date.week", addDays(today, 7)],
    ["page.properties.date.friday", saidDay("venerdì", now, firstWeekday(), language) ?? addDays(today, 7)],
  ] as const) {
    const choice = dayButton("cm-fub-prop-date-choice", liveStrings.t(label));
    choice.dataset.quick = day;
    own.listen(choice, "click", () => pick(day));
    quick.append(choice);
  }
  const calendar = dayCalendar(own, language, today, selected, (day) => pick(day));
  const foot = document.createElement("div");
  foot.className = "cm-fub-prop-date-foot";
  const clear = dayButton("cm-fub-prop-date-action", liveStrings.t("page.properties.date.clear"));
  clear.hidden = selected === null;
  own.listen(clear, "click", () => pick(""));
  foot.append(clear);
  body.append(quick, calendar.head, calendar.grid, foot);

  const pick = (day: string): void => {
    popover.close();
    const value = day === "" || kind === "date" ? day : stampOf(day, null, base);
    input.value = shown(value, kind, language);
    input.removeAttribute("aria-invalid");
    input.dispatchEvent(new Event("change", { bubbles: true }));
    input.focus();
  };

  const popover = openPopover({
    anchor: input.parentElement ?? button,
    content: body,
    label: t("views.date.pick"),
    role: "dialog",
    placement: "bottom",
    align: "start",
    className: "cm-fub-page-popover cm-fub-prop-popover",
    lifetime: own,
    onClose: () => {
      own.close();
      if (open === popover) open = null;
    },
  });
  open = popover;
  calendar.grid.querySelector<HTMLButtonElement>("[tabindex='0']")?.focus();
}
