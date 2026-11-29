// Il campo `date_picker` delle viste del kernel (il pannello Proprietà, i
// moduli dei plugin), nella lingua di Fub (UX-313).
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
import { openPopover, type PopoverHandle } from "../kit";
import { resolvedLanguage, t } from "../i18n/strings";
import { firstWeekday } from "../state/dates";
import { isoDay, parseDateInput, saidDay } from "../editors/text/profiles/markdown/dates";
import { addDays, dateOf, dayButton, dayCalendar } from "../editors/text/profiles/markdown/day-calendar";
import { liveStrings } from "../editors/text/profiles/markdown/strings";
import { iconEl } from "./icons";
import { openLifetime } from "./lifetime";

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/// Un giorno ISO come si legge in `language`, in cifre: «30/01/2027» in
/// italiano, «01/30/2027» in inglese. Un valore che non è un giorno ISO
/// resta com'è: si vede ciò che c'è, niente si inventa.
export function shownDate(iso: string, language: string): string {
  if (!ISO_DAY.test(iso)) return iso;
  const date = dateOf(iso);
  if (isoDay(date) !== iso) return iso;
  return new Intl.DateTimeFormat(language, { day: "2-digit", month: "2-digit", year: "numeric" }).format(date);
}

/// Il giorno ISO che il testo scritto dice, `""` per il campo vuoto, `null`
/// se non è una data. La regola è quella del campo della data della testata
/// (`parseDateInput`): le cifre si leggono nell'ordine della lingua.
export function typedDate(text: string, language: string, today: Date = new Date()): string | null {
  if (text.trim() === "") return "";
  return parseDateInput(text, today, firstWeekday(), language)?.date ?? null;
}

/// Lo scheletro: la riga `.ui-date-row` col testo e il pulsante del
/// calendario, dentro il contenitore `.ui-date-picker` del campo.
export function dateSkeleton(): HTMLElement {
  const el = document.createElement("div");
  el.className = "ui-date-picker";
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
    const day = typedDate(input.value, resolvedLanguage());
    input.toggleAttribute("aria-invalid", day === null);
    if (day !== null) input.value = shownDate(day, resolvedLanguage());
  });
  input.addEventListener("input", () => input.removeAttribute("aria-invalid"));
  button.addEventListener("click", () => openCalendar(input, button));
  return el;
}

/// Scrive nel campo il valore del provider, senza toccare chi sta scrivendo.
/// Il giorno ISO resta sul campo: è ciò che si rimanda se il testo non è una
/// data.
export function writeDate(input: HTMLInputElement, value: string): void {
  const language = resolvedLanguage();
  input.dataset.iso = value;
  input.placeholder = t("views.date.placeholder");
  const button = input.parentElement?.querySelector<HTMLButtonElement>(".ui-date-button");
  button?.setAttribute("aria-label", t("views.date.pick"));
  if (button) button.title = t("views.date.pick");
  if (document.activeElement === input) return;
  input.value = shownDate(value, language);
  input.removeAttribute("aria-invalid");
}

/// Il valore da mandare: il giorno ISO del testo scritto; se il testo non è
/// una data, il giorno di prima, e il campo lo dice.
export function readDate(input: HTMLInputElement): string {
  const day = typedDate(input.value, resolvedLanguage());
  input.toggleAttribute("aria-invalid", day === null);
  return day ?? input.dataset.iso ?? "";
}

/// Il riquadro aperto, uno per finestra.
let open: PopoverHandle | null = null;

/// Il riquadro `.dp` del prototipo sotto il campo: scelte rapide, il mese,
/// «Togli la data». Un giorno scelto va nel campo e il campo manda la sua
/// azione, come se lo si fosse scritto.
function openCalendar(input: HTMLInputElement, button: HTMLButtonElement): void {
  if (input.disabled) return;
  open?.close();
  const own = openLifetime();
  const language = resolvedLanguage();
  const now = new Date();
  const today = isoDay(now);
  const current = typedDate(input.value, language) || input.dataset.iso || null;
  const selected = current && ISO_DAY.test(current) ? current : null;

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
    input.value = shownDate(day, language);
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
