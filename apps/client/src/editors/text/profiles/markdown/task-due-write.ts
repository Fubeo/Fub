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

/// Il compito sulla riga di `pos` e la sua scadenza, letti dallo stato.
export interface DueTask {
  /// Il byte del segno del compito (`[`): la posizione dell'indice.
  readonly boxFrom: number;
  /// Dove finisce il testo del compito (il primo paragrafo).
  readonly textEnd: number;
  /// La scadenza che c'è, se c'è; `whole` dice se il suo tratto d'origine è
  /// tutto testo, senza segni in mezzo: solo allora si riscrive al suo posto.
  readonly due: (TaskDue & { source: [number, number]; whole: boolean }) | null;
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
  const due = found ? { ...found, whole: found.source[1] - found.source[0] === found.to - found.from } : null;
  return { boxFrom, textEnd, due };
}

/// La scrittura della scadenza del compito `task`: al posto di quella che c'è,
/// se si può riscrivere dove sta, altrimenti in fondo al testo del compito,
/// dove diventa l'ultima `📅` (quella che conta). `null` la toglie, con lo
/// spazio che la precedeva. Un passo d'annullamento solo.
export function writeDue(state: EditorState, task: DueTask, date: string | null): TransactionSpec | null {
  const current = task.due;
  if (current && current.whole) {
    const [from, to] = current.source;
    if (date) return { changes: { from, to, insert: `${DUE_MARK} ${date}` }, userEvent: "input" };
    const before = state.doc.sliceString(Math.max(0, from - 1), from);
    return { changes: { from: before === " " || before === "\t" ? from - 1 : from, to, insert: "" }, userEvent: "input" };
  }
  if (!date) return null;
  const line = state.doc.lineAt(task.textEnd);
  const text = state.doc.sliceString(line.from, task.textEnd);
  const end = line.from + text.trimEnd().length;
  return { changes: { from: end, to: task.textEnd, insert: ` ${DUE_MARK} ${date}` }, userEvent: "input" };
}
