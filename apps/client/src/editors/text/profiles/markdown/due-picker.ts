// La scelta della scadenza di un compito (#134): si apre dal pulsante
// «Scadenza» del gruppo «Compito» della barra e da «Cambia la data…» nel menu
// della scadenza. È il riquadro `.dp` del prototipo (`datePicker`): il campo
// che capisce le date a parole («venerdì», «fra due settimane», «20 marzo»),
// le scelte rapide, il mese che comincia dal giorno scelto
// nelle impostazioni e in fondo «Togli la data»
// e «Aggiungi l'ora». Il file riceve `📅 AAAA-MM-GG`, la forma del plugin
// Tasks: la scadenza di un compito non ha ora, quindi «Aggiungi l'ora» passa
// al promemoria dello stesso giorno, che l'ora ce l'ha. Ciò che non si capisce
// resta scritto e lo dice, senza toccare la scadenza di prima.
import { EditorView } from "@codemirror/view";
import { openPopover, type PopoverAnchor, type PopoverHandle } from "../../../../kit";
import { resolvedLanguage } from "../../../../i18n/strings";
import { iconEl } from "../../../../ui/icons";
import { openLifetime } from "../../../../ui/lifetime";
import { firstWeekday } from "../../../../state/dates";
import { declareUnsent } from "../../../../state/open-fields";
import { composingKey } from "../../../../kit/ime";
import { isoDay, parseDateInput, saidDay } from "./dates";
import { addDays, dateOf, dayButton, dayCalendar } from "./day-calendar";
import { openReminderPicker } from "./reminder-picker";
import { liveStrings } from "./strings";
import { dueTaskAt, writeDue } from "./task-due-write";

/// Il riquadro aperto, uno per finestra: aprirne un altro chiude questo.
let open: PopoverHandle | null = null;

/// Una scadenza come si legge: «16 novembre 2026».
export function dueLong(date: string, language: string): string {
  return new Intl.DateTimeFormat(language, { day: "numeric", month: "long", year: "numeric" }).format(dateOf(date));
}

/// Apre la scelta della scadenza del compito sulla riga di `pos`, ancorata
/// ad `anchor`. `false` se lì non c'è un compito o la nota non si scrive.
export function openDuePicker(view: EditorView, pos: number, anchor: PopoverAnchor): boolean {
  if (view.state.readOnly || !view.state.facet(EditorView.editable)) return false;
  const task = dueTaskAt(view.state, pos);
  if (!task) return false;
  open?.close();
  const own = openLifetime();
  const language = resolvedLanguage();
  const now = new Date();
  const today = isoDay(now);
  const firstDay = firstWeekday();
  const original = task.due?.date ?? null;
  const boxFrom = task.boxFrom;

  const body = document.createElement("div");
  body.className = "cm-fub-prop-date cm-fub-due-picker";
  const field = document.createElement("div");
  field.className = "cm-fub-prop-date-field";
  const icon = iconEl("prop-date");
  icon?.setAttribute("aria-hidden", "true");
  const input = document.createElement("input");
  input.type = "text";
  input.autocomplete = "off";
  input.placeholder = liveStrings.t("page.properties.date.placeholder");
  input.setAttribute("aria-label", liveStrings.t("page.properties.date.input"));
  field.append(...(icon ? [icon] : []), input);

  const quick = document.createElement("div");
  quick.className = "cm-fub-prop-date-quick";
  for (const [label, day] of [
    ["page.properties.date.today", today],
    ["page.properties.date.tomorrow", addDays(today, 1)],
    ["page.properties.date.week", addDays(today, 7)],
    // Il venerdì che viene, con la regola delle parole: mai oggi.
    ["page.properties.date.friday", saidDay("venerdì", now, firstDay, language) ?? addDays(today, 7)],
  ] as const) {
    const choice = dayButton("cm-fub-prop-date-choice", liveStrings.t(label));
    choice.dataset.quick = day;
    choice.title = dueLong(day, language);
    own.listen(choice, "click", () => write(day));
    quick.append(choice);
  }

  const calendar = dayCalendar(own, language, today, original, (day) => write(day));

  const note = document.createElement("p");
  note.className = "cm-fub-prop-note";
  note.setAttribute("role", "alert");
  const say = (text: string | null) => {
    note.hidden = text === null;
    note.textContent = text ?? "";
  };
  say(null);

  const foot = document.createElement("div");
  foot.className = "cm-fub-prop-date-foot";
  const clear = dayButton("cm-fub-prop-date-action", liveStrings.t("page.properties.date.clear"));
  // «Togli la data» c'è soltanto dove c'è una scadenza da togliere.
  clear.hidden = task.due === null;
  const addTime = dayButton("cm-fub-prop-date-action", "");
  // L'orologio davanti al testo, come nel prototipo: decorativo, il nome del
  // pulsante resta il testo.
  const clock = iconEl("clock");
  clock?.setAttribute("aria-hidden", "true");
  addTime.append(...(clock ? [clock] : []), liveStrings.t("page.properties.date.add_time"));
  foot.append(clear, addTime);
  body.append(field, quick, calendar.head, calendar.grid, note, foot);

  /// Il compito di adesso, se è ancora quello su cui si è aperto il riquadro.
  const fresh = () => {
    const now = dueTaskAt(view.state, Math.min(pos, view.state.doc.length));
    return now && now.boxFrom === boxFrom ? now : null;
  };

  /// Scrive la scadenza (o la toglie con `null`) sul compito di adesso: se
  /// intanto la riga non è più quel compito, non scrive e lo dice.
  const write = (date: string | null): void => {
    const current = fresh();
    if (!current) {
      say(liveStrings.t("due.picker.gone"));
      return;
    }
    const spec = writeDue(view.state, current, date);
    popover.close();
    if (spec) view.dispatch(spec);
    view.focus();
  };

  const understood = () => parseDateInput(input.value, new Date(), firstDay, language)?.date ?? null;
  // Mentre si scrive, il giorno capito si vede scelto nel suo mese; il campo
  // vuoto torna alla scadenza di prima.
  own.listen(input, "input", () => {
    const day = understood();
    const empty = input.value.trim() === "";
    input.toggleAttribute("aria-invalid", !empty && !day);
    say(null);
    if (day || empty) calendar.show(day ?? original);
  });
  own.listen(input, "keydown", (event) => {
    if (event.key !== "Enter" || composingKey(event)) return;
    event.preventDefault();
    if (input.value.trim() === "") return;
    const day = understood();
    if (!day) {
      calendar.show(original);
      say(liveStrings.t("due.picker.invalid", { text: input.value.trim() }));
      return;
    }
    write(day);
  });
  own.listen(clear, "click", () => write(null));
  // L'ora sta nel promemoria: si passa a quello, sul giorno già scelto.
  own.listen(addTime, "click", () => {
    const day = calendar.selected() ?? original ?? today;
    popover.close();
    openReminderPicker(view, pos, anchor, day);
  });

  const label = original
    ? liveStrings.t("due.picker.label_set", { when: dueLong(original, language) })
    : liveStrings.t("due.picker.label");
  const popover = openPopover({
    anchor,
    content: body,
    label,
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
  // Un clic fuori lascia la scadenza di prima: chi chiude Fub si ferma sul testo.
  own.add(declareUnsent({
    name: () => label,
    field: () => input,
    holds: () => input.value.trim() !== "",
    gesture: "confirm",
  }));
  input.focus();
  return true;
}
