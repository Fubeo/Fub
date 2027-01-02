// La scrittura della scadenza di un compito (#134): `📅 AAAA-MM-GG`, la forma
// del plugin Tasks di Obsidian, che la regola del contratto legge
// (`fub_abi::rules::tasks::task_due`, gemella `taskDue`). Una sola scrittura
// per la scelta della data, che si apre dal gruppo «Compito» della barra e dal
// menu della scadenza. Sta fuori da `task-due.ts`, che serve anche alla
// Lettura e non dipende dallo stato di CodeMirror.
import { syntaxTree } from "@codemirror/language";
import type { EditorState, TransactionSpec } from "@codemirror/state";
import { DUE_MARK, type TaskDue } from "../../../../rules/mirrored";
import { listItem } from "../../../../rules/syntax";
import { liveProjection, liveTaskEnd, projectedDue } from "./task-due";
import { markPlace, writeMark, type MarkPlace } from "./task-mark-write";

/// Il compito sulla riga di `pos` e la sua scadenza, letti dallo stato.
export interface DueTask {
  /// Il byte del segno del compito (`[`): la posizione dell'indice.
  readonly boxFrom: number;
  /// Dove finisce il testo del compito (il primo paragrafo).
  readonly textEnd: number;
  /// La scadenza che c'è, se c'è, e dove si riscrive.
  readonly due: (TaskDue & { source: [number, number]; place: MarkPlace }) | null;
}

/// Il compito sulla riga di `pos`, o `null` se la riga non è un compito.
export function dueTaskAt(state: EditorState, pos: number): DueTask | null {
  const row = state.doc.lineAt(pos);
  const entry = listItem(row.text);
  if (!entry || entry.symbol === null || entry.boxFrom < 0) return null;
  const boxFrom = row.from + entry.boxFrom;
  const tree = syntaxTree(state);
  const textEnd = liveTaskEnd(tree, boxFrom, row.to);
  const source = state.doc.sliceString(row.from, textEnd);
  const projection = liveProjection(tree, source, row.from, row.from + entry.boxTo, textEnd);
  const found = projectedDue(projection);
  const due = found ? { ...found, place: markPlace(projection, found.from, found.to, DUE_MARK) } : null;
  return { boxFrom, textEnd, due };
}

/// La scrittura della scadenza del compito `task` (`writeMark`): al posto di
/// quella che c'è, o in fondo al testo del compito. `null` la toglie.
export function writeDue(state: EditorState, task: DueTask, date: string | null): TransactionSpec | null {
  return writeMark(state, task.textEnd, task.due?.place ?? null, DUE_MARK, date);
}
