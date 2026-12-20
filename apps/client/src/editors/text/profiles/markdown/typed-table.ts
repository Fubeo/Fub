// La tabella che si sta scrivendo a mano, con le pipe. La Live fa di ogni
// tabella una griglia (`table-widget.ts`), e la tabella è già tale a metà
// della riga dei trattini: la griglia prendeva il posto del testo sotto le
// dita, e ciò che si batteva dopo finiva altrove. Finché il cursore resta
// nella tabella che si scrive, quella è testo; diventa una griglia quando ne
// esce, come il blocco `$$` (`math-live.ts`).
import { syntaxTree } from "@codemirror/language";
import { type EditorState, StateField } from "@codemirror/state";

/// L'inizio della prima riga che si sta scrivendo.
export const typedTable = StateField.define<number | null>({
  create: () => null,
  update(value, transaction) {
    if (!transaction.docChanged && !transaction.selection) return value;
    const { state, startState } = transaction;
    const { head } = state.selection.main;
    let at = value;
    if (at !== null && transaction.docChanged) at = transaction.changes.mapPos(at, -1);
    if (at === null && transaction.docChanged && transaction.isUserEvent("input.type")) {
      const line = state.doc.lineAt(head);
      if (line.text.includes("|") && !inTable(startState, startState.selection.main.head)) at = firstRow(state, line.from);
    }
    if (at === null || state.selection.ranges.length > 1 || head < at) return null;
    // Fuori dopo una riga vuota: quella dove sta il cursore può esserlo, è la
    // riga che Invio ha appena aperto.
    const last = state.doc.lineAt(head).number;
    for (let n = state.doc.lineAt(at).number; n < last; n++) if (!/\S/.test(state.doc.line(n).text)) return null;
    return at;
  },
});

/// Il cursore era già in una tabella, o sulla riga subito sotto: quella è una
/// griglia, e resta com'è.
function inTable(state: EditorState, head: number): boolean {
  const line = state.doc.lineAt(head);
  const above = line.number > 1 ? state.doc.line(line.number - 1) : line;
  for (const pos of [line.to, above.to]) {
    for (let node = syntaxTree(state).resolveInner(pos, -1); node.parent; node = node.parent) if (node.name === "Table") return true;
  }
  return false;
}

/// Le righe con le pipe subito sopra fanno parte della tabella: l'intestazione
/// di prima, quando si scrivono i trattini.
function firstRow(state: EditorState, from: number): number {
  let line = state.doc.lineAt(from);
  while (line.number > 1 && state.doc.line(line.number - 1).text.includes("|")) line = state.doc.line(line.number - 1);
  return line.from;
}

/// La tabella che comincia sulla riga `from` si sta scrivendo a mano.
export function typingTable(state: EditorState, from: number): boolean {
  const at = state.field(typedTable, false) ?? null;
  return at !== null && at <= from && from <= state.selection.main.head;
}
