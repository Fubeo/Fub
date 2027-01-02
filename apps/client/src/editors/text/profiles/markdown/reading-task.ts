import { t } from "../../../../i18n/strings";
import { taskChecked } from "../../../../rules/mirrored";
import { symbolEnd } from "./task-toggle";
import { dueLook, localDay, projectedDue, readingProjection, taskDueClass } from "./task-due";

/// Una casella cliccata in Lettura cambia un solo carattere: si cambia quella
/// casella sul posto, senza rifare la pagina (immagini, diagrammi e formule
/// resterebbero un attimo vuoti). Dice `false`, e chi chiama ridisegna tutto,
/// se la pagina ha blocchi che leggono le attività del vault (`block-query`)
/// o se la casella non c'è più.
export function patchReadingTask(reading: HTMLElement, offset: number, insert: string): boolean {
  if (reading.querySelector(".block-query")) return false;
  const box = reading.querySelector<HTMLInputElement>(`input[type="checkbox"][data-md-task="${offset}"]`);
  const item = box?.parentElement;
  if (!box || !item || item.dataset.task === undefined) return false;
  const done = taskChecked(insert);
  const symbol = insert === " " ? "" : insert;
  item.dataset.task = symbol;
  box.indeterminate = false;
  box.checked = done;
  // Il clic sulla casella ha il gesto annullato (`mount.ts`), e il browser a
  // fine clic la rimette com'era: lo stato giusto torna subito dopo.
  queueMicrotask(() => {
    if (box.isConnected && item.dataset.task === symbol) box.checked = done;
  });
  const key = done ? "editor.task.completed" : "editor.task.pending";
  box.dataset.i18nLabel = key;
  box.setAttribute("aria-label", t(key));
  // La scadenza di un compito fatto non è più urgente, e torna a esserlo.
  const pill = [...item.querySelectorAll<HTMLElement>(".task-due")].find((each) => each.closest("li") === item.closest("li"));
  const due = pill && projectedDue(readingProjection(item).projection);
  if (due) pill.className = taskDueClass(dueLook(due, done, localDay()));
  return true;
}

/// Il simbolo da scrivere nella casella al punto `offset` del testo (` ` o
/// `x`), o `null` se lì non c'è più una casella `[?]`.
export function taskToggleAt(text: string, offset: number): string | null {
  if (!Number.isSafeInteger(offset) || offset < 1 || offset >= text.length) return null;
  if (!/^\[[^\]\r\n]\]$/u.test(text.slice(offset - 1, symbolEnd(text, offset) + 1))) return null;
  return taskChecked(text.slice(offset, symbolEnd(text, offset))) ? " " : "x";
}

/// La casella cliccata in Lettura, finché la sua battuta passa: `during` la
/// annota attorno al comando, `applied` la cambia sul posto se il testo nuovo
/// è proprio quello col solo simbolo cambiato (la ricorrenza, che aggiunge la
/// volta dopo, no: lì si ridisegna; e così un simbolo di due unità, che
/// sposta tutto ciò che segue).
export function readingTaskPatcher() {
  let task: { offset: number; insert: string; expected: string } | null = null;
  return {
    during(text: string, offset: number, insert: string, run: () => void): void {
      task = { offset, insert, expected: text.slice(0, offset) + insert + text.slice(offset + 1) };
      try {
        run();
      } finally {
        task = null;
      }
    },
    applied(reading: HTMLElement, text: string): boolean {
      return !!task && text === task.expected && patchReadingTask(reading, task.offset, task.insert);
    },
  };
}
