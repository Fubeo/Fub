// Ciò che si scrive accanto a un blocco `$$…$$` resta fuori dal blocco.
import { EditorState, type ChangeSpec } from "@codemirror/state";
import { formulaAt } from "./menu";

/// Il blocco su più righe che tocca `pos`. Uno su una riga sola (`$$x$$`) si
/// disegna anche a filo del testo, e ciò che si scrive resta com'è scritto.
function blockAt(state: EditorState, pos: number): boolean {
  if (!state.doc.lineAt(pos).text.includes("$$")) return false;
  const formula = formulaAt(state, pos);
  return formula !== null && formula.block && formula.plain
    && state.doc.lineAt(formula.from).to < formula.to;
}

/// Una riga di testo a filo di un blocco ne fa un paragrafo solo con lui, e la
/// formula su più righe non si disegna più. La prima lettera su una riga vuota
/// accanto a un blocco porta quindi con sé la riga vuota che li divide, nello
/// stesso passo d'annullamento. `^` resta a filo: è l'id del blocco.
export const textApartFromMath = EditorState.transactionFilter.of((tr) => {
  const state = tr.startState;
  if (!tr.docChanged || !tr.isUserEvent("input.type") || state.selection.ranges.length > 1) return tr;
  const { doc } = state;
  const line = doc.lineAt(state.selection.main.head);
  if (line.text.trim() !== "" || !state.selection.main.empty) return tr;
  let typed = "";
  let here = true;
  tr.changes.iterChanges((from, to, _fromB, _toB, inserted) => {
    here &&= from >= line.from && to <= line.to;
    typed += inserted.toString();
  });
  if (!here || typed.trim() === "" || typed.startsWith("^")) return tr;
  const end = tr.newDoc.lineAt(tr.changes.mapPos(line.to, 1));
  const changes: ChangeSpec[] = [];
  if (line.number > 1 && blockAt(state, line.from - 1)) {
    changes.push({ from: tr.changes.mapPos(line.from, -1), insert: state.lineBreak });
  }
  if (line.number < doc.lines && blockAt(state, line.to + 1)) {
    changes.push({ from: end.to, insert: state.lineBreak });
  }
  return changes.length ? [tr, { changes, sequential: true }] : tr;
});
