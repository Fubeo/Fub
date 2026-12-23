import { EditorSelection, type EditorState, type StateCommand } from "@codemirror/state";
import { moveLineDown, moveLineUp } from "@codemirror/commands";
import type { KeyBinding } from "@codemirror/view";
import { withLineBreaks } from "./line-breaks";

/// Duplica sotto la riga corrente (o il blocco di righe della selezione). Il
/// cursore scende sulla copia, così ripetere il comando accumula copie invece
/// di raddoppiare sempre l'originale.
/// `copyOf` dice che cosa di quelle righe va nella copia, e dove ci finisce una
/// loro posizione.
export const duplicating = (copyOf: (state: EditorState, from: number, to: number) => { readonly text: string; place(pos: number): number }): StateCommand => ({ state, dispatch }) => {
  const seen = new Set<string>();
  dispatch(
    state.update(
      state.changeByRange((range) => {
        const first = state.doc.lineAt(range.from);
        const nextLine = range.to < state.doc.length ? state.doc.lineAt(range.to) : null;
        let toLine = nextLine?.number ?? first.number;
        if (!range.empty && nextLine && range.to === nextLine.from) toLine -= 1;
        const last = state.doc.line(toLine);
        // La copia si conta con "\n": la sua lunghezza è in posizioni.
        const { text, place } = copyOf(state, first.from, last.to);
        const copy = `\n${text}`;
        const placed = EditorSelection.range(last.to + 1 + place(range.anchor), last.to + 1 + place(range.head));
        const key = `${first.number}:${last.number}`;
        if (seen.has(key)) {
          return { range: placed };
        }
        seen.add(key);
        return {
          changes: { from: last.to, insert: withLineBreaks(state, copy) },
          range: placed,
        };
      }),
      { scrollIntoView: true, userEvent: "input" },
    ),
  );
  return true;
};

export const duplicateLines = duplicating((state, from, to) => ({ text: state.doc.sliceString(from, to), place: (pos) => pos - from }));

/// Le righe scelte su o giù di una. Con più cursori quello già in cima, o in
/// fondo, non si muove e la mossa lo lascia: se era il principale, CodeMirror
/// resterebbe senza e l'editor si romperebbe. Il primo c'è sempre.
const moveLines = (move: StateCommand): StateCommand => ({ state, dispatch }) => {
  const { ranges, mainIndex } = state.selection;
  let from = state;
  if (mainIndex > 0 && (state.doc.lineAt(ranges[0]!.from).number === 1 || state.doc.lineAt(ranges[ranges.length - 1]!.to).number === state.doc.lines)) {
    const first = state.update({ selection: EditorSelection.create(ranges, 0) });
    dispatch(first);
    from = first.state;
  }
  return move({ state: from, dispatch });
};
export const moveLinesUp = moveLines(moveLineUp);
export const moveLinesDown = moveLines(moveLineDown);

/// Accordi il cui significato è soltanto quello della manipolazione del testo.
/// L'ordine resta quello montato dall'adapter esistente.
export const textKeymap: KeyBinding[] = [
  { key: "Mod-d", run: duplicateLines },
  { key: "Alt-ArrowUp", run: moveLinesUp },
  { key: "Alt-ArrowDown", run: moveLinesDown },
];
