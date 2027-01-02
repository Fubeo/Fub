// La scelta del giorno e dell'ora di un promemoria (E10, T36): si apre dalla
// pastiglia `⏰`, dal gruppo «Compito» della barra e dal «/». È il riquadro
// della data delle proprietà (T10, `.dp` del prototipo), con l'ora sempre in
// vista: il campo capisce le parole di T10 con un'ora («venerdì 9», «domani
// alle 18:30»), i giorni vicini e il mese scelgono il giorno all'ora del
// campo dell'ora, e ciò che non si capisce resta scritto e lo dice, senza
// toccare il promemoria di prima. Si carica al primo uso.
import { EditorView } from "@codemirror/view";
import { openPopover, type PopoverAnchor, type PopoverHandle } from "../../../../kit";
import { resolvedLanguage } from "../../../../i18n/strings";
import { openLifetime } from "../../../../ui/lifetime";
import { DEFAULT_REMINDER_TIME } from "../../../../rules/mirrored";
import { firstWeekday } from "../../../../state/dates";
import { declareUnsent } from "../../../../state/open-fields";
import { isoDay, saidDay } from "./dates";
import { addDays, dayButton, dayCalendar } from "./day-calendar";
import { liveStrings } from "./strings";
import {
  alarmFigure,
  reminderLong,
  reminderNotificationsOn,
  reminderTaskAt,
  reminderTimeOf,
  saidReminder,
  writeReminder,
  type ReminderTime,
} from "./task-reminder";
import { composingKey } from "../../../../kit/ime";

/// Il riquadro aperto, uno per finestra: aprirne un altro chiude questo.
let open: PopoverHandle | null = null;

/// Apre la scelta del promemoria del compito sulla riga di `pos`, ancorata ad
/// `anchor`. `false` se lì non c'è un compito o la nota non si scrive. `day`
/// è il giorno già scelto quando il compito non ha un promemoria: la scelta
/// della scadenza lo passa con «Aggiungi l'ora».
export function openReminderPicker(view: EditorView, pos: number, anchor: PopoverAnchor, day: string | null = null): boolean {
  if (view.state.readOnly || !view.state.facet(EditorView.editable)) return false;
  const task = reminderTaskAt(view.state, pos);
  if (!task) return false;
  open?.close();
  const own = openLifetime();
  const language = resolvedLanguage();
  const now = new Date();
  const today = isoDay(now);
  const firstDay = firstWeekday();
  const original = reminderTimeOf(task.reminder?.when ?? null);
  const boxFrom = task.boxFrom;
  /// Il giorno segnato finché non se ne scrive un altro.
  const given = original?.date ?? day;

  const body = document.createElement("div");
  body.className = "cm-fub-prop-date cm-fub-reminder-picker";
  const field = document.createElement("div");
  field.className = "cm-fub-prop-date-field";
  const input = document.createElement("input");
  input.type = "text";
  input.autocomplete = "off";
  input.placeholder = liveStrings.t("reminder.picker.placeholder");
  input.setAttribute("aria-label", liveStrings.t("reminder.picker.input"));
  field.append(alarmFigure(), input);

  const quick = document.createElement("div");
  quick.className = "cm-fub-prop-date-quick";
  for (const [label, day] of [
    ["page.properties.date.today", today],
    ["page.properties.date.tomorrow", addDays(today, 1)],
    ["page.properties.date.week", addDays(today, 7)],
    ["page.properties.date.friday", saidDay("venerdì", now, firstDay, language) ?? addDays(today, 7)],
  ] as const) {
    const choice = dayButton("cm-fub-prop-date-choice", liveStrings.t(label));
    choice.dataset.quick = day;
    own.listen(choice, "click", () => write({ date: day, time: clock() }));
    quick.append(choice);
  }

  const calendar = dayCalendar(own, language, today, given, (day) => write({ date: day, time: clock() }));

  const timeRow = document.createElement("label");
  timeRow.className = "cm-fub-prop-date-time";
  const timeLabel = document.createElement("span");
  timeLabel.textContent = liveStrings.t("reminder.picker.time");
  const timeInput = document.createElement("input");
  timeInput.type = "time";
  timeInput.value = original?.time ?? DEFAULT_REMINDER_TIME;
  timeRow.append(timeLabel, timeInput);

  const note = document.createElement("p");
  note.className = "cm-fub-prop-note";
  note.setAttribute("role", "alert");
  const say = (text: string | null) => {
    note.hidden = text === null;
    note.textContent = text ?? "";
  };
  say(null);
  // Le notifiche spente non fermano il promemoria: resta nella nota e
  // nell'elenco all'avvio. Lo si dice qui, dove lo si sceglie.
  const silent = document.createElement("p");
  silent.className = "cm-fub-reminder-silent";
  silent.textContent = liveStrings.t("reminder.picker.off");
  silent.hidden = reminderNotificationsOn();

  const foot = document.createElement("div");
  foot.className = "cm-fub-prop-date-foot";
  const clear = dayButton("cm-fub-prop-date-action", liveStrings.t("reminder.picker.clear"));
  foot.append(clear);
  // «Togli il promemoria» c'è soltanto dove c'è un promemoria da togliere.
  body.append(field, quick, calendar.head, calendar.grid, timeRow, note, silent, ...(task.reminder ? [foot] : []));

  const clock = () => (/^\d{2}:\d{2}$/.test(timeInput.value) ? timeInput.value : DEFAULT_REMINDER_TIME);

  /// Scrive il promemoria (o lo toglie con `null`) sul compito di adesso: se
  /// intanto la riga non è più quel compito, non scrive e lo dice.
  const write = (when: ReminderTime | null): void => {
    const fresh = reminderTaskAt(view.state, Math.min(pos, view.state.doc.length));
    if (!fresh || fresh.boxFrom !== boxFrom) {
      say(liveStrings.t("reminder.picker.gone"));
      return;
    }
    const spec = writeReminder(view.state, fresh, when);
    popover.close();
    if (spec) view.dispatch(spec);
    view.focus();
  };

  const understood = () => saidReminder(input.value, new Date(), firstDay, language);
  // Mentre si scrive, il giorno capito si vede scelto nel suo mese e l'ora
  // nel suo campo; il campo vuoto torna al promemoria di prima.
  own.listen(input, "input", () => {
    const parsed = understood();
    const empty = input.value.trim() === "";
    input.toggleAttribute("aria-invalid", !empty && !parsed);
    say(null);
    if (parsed || empty) {
      calendar.show(parsed?.date ?? given);
      timeInput.value = parsed?.time ?? original?.time ?? DEFAULT_REMINDER_TIME;
    }
  });
  own.listen(input, "keydown", (event) => {
    if (event.key !== "Enter" || composingKey(event)) return;
    event.preventDefault();
    if (input.value.trim() === "") return;
    const parsed = understood();
    if (!parsed) {
      calendar.show(given);
      timeInput.value = original?.time ?? DEFAULT_REMINDER_TIME;
      say(liveStrings.t("reminder.picker.invalid", { text: input.value.trim() }));
      return;
    }
    write(parsed);
  });
  own.listen(timeInput, "keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    write({ date: calendar.selected() ?? calendar.cursor(), time: clock() });
  });
  own.listen(clear, "click", () => write(null));

  const label = original
    ? liveStrings.t("reminder.picker.label_set", { when: reminderLong(original, language) })
    : liveStrings.t("reminder.picker.label");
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
  // Un clic fuori lascia il promemoria di prima: chi chiude Fub si ferma sul
  // testo, o sull'ora cambiata.
  const typed = () => input.value.trim() !== "";
  own.add(declareUnsent({
    name: () => label,
    field: () => (typed() ? input : timeInput),
    holds: () => typed() || timeInput.value !== (original?.time ?? DEFAULT_REMINDER_TIME),
    gesture: "confirm",
  }));
  input.focus();
  return true;
}

/// Il punto del cursore come ancora: per la barra e il «/», che non hanno
/// una pastiglia sotto la mano.
export function caretAnchor(view: EditorView, pos: number): PopoverAnchor {
  return {
    getBoundingClientRect: () => {
      const box = view.coordsAtPos(Math.min(pos, view.state.doc.length));
      const fallback = view.contentDOM.getBoundingClientRect();
      return box
        ? { left: box.left, top: box.top, width: Math.max(1, box.right - box.left), height: box.bottom - box.top }
        : { left: fallback.left, top: fallback.top, width: 1, height: 1 };
    },
  };
}
