// Le frecce su e giù davanti a un blocco reso, in Scrittura. Una formula, un
// diagramma, un riquadro o un incorporato stanno al posto della loro sorgente:
// per CodeMirror lì non c'è una riga, e la freccia li saltava. Con i segni al
// cursore la sorgente è a un passo come ogni altra riga: giù entra nella sua
// prima, su nell'ultima, e la resa si apre. Con `mai` la sorgente non si vede,
// e il blocco si salta come prima.
import { type EditorState, type Extension, type Line, Prec } from "@codemirror/state";
import { type DecorationSet, EditorView, keymap } from "@codemirror/view";
import { signsHidden } from "../../live-reveal";

/// La classe delle righe vuote raccolte dopo un blocco reso.
export const GAP_LINE_CLASS = "cm-markdown-gap";

function sets(view: EditorView): DecorationSet[] {
  return view.state.facet(EditorView.decorations).map((source) => (typeof source === "function" ? source(view) : source));
}

/// La riga che si vede sopra o sotto `line`: le righe vuote raccolte dopo un
/// blocco reso non hanno altezza, e non contano. `null` al bordo della nota.
export function visibleNeighbour(view: EditorView, line: Line, direction: 1 | -1): Line | null {
  const { doc } = view.state;
  for (let number = line.number + direction; number >= 1 && number <= doc.lines; number += direction) {
    const next = doc.line(number);
    let gap = false;
    if (!/\S/.test(next.text)) {
      for (const set of sets(view)) {
        set.between(next.from, next.from, (from, _to, value) => {
          if (from === next.from && value.spec.class === GAP_LINE_CLASS) gap = true;
        });
      }
    }
    if (!gap) return next;
  }
  return null;
}

/// Il blocco reso che sta al posto della riga in `pos`. Soltanto dalle
/// decorazioni dello stato: le sole che possono sostituire righe intere.
function blockOver(state: EditorState, pos: number): { from: number; to: number } | null {
  let found: { from: number; to: number } | null = null;
  for (const source of state.facet(EditorView.decorations)) {
    if (typeof source === "function") continue;
    source.between(pos, pos, (from, to, value) => {
      if (to > from && value.spec.block) found = { from, to };
    });
  }
  return found;
}

function enterBlock(view: EditorView, direction: 1 | -1): boolean {
  const { state } = view;
  const { main } = state.selection;
  if (signsHidden(state) || !main.empty || state.selection.ranges.length > 1 || view.composing) return false;
  const line = state.doc.lineAt(main.head);
  // Una riga che va a capo si percorre prima tutta.
  const moved = view.moveVertically(main, direction > 0);
  if (moved.head !== main.head && state.doc.lineAt(moved.head).number === line.number) return false;
  const next = visibleNeighbour(view, line, direction);
  const block = next && blockOver(state, next.from);
  if (!block) return false;
  const target = state.doc.lineAt(direction > 0 ? block.from : block.to);
  const head = target.from + Math.min(main.head - line.from, target.length);
  const transaction = state.update({ selection: { anchor: head }, scrollIntoView: true, userEvent: "select" });
  // Un blocco che resta reso anche col cursore dentro (una griglia, un indice)
  // non ha una riga dove stare: decide chi lo possiede.
  if (blockOver(transaction.state, target.from)) return false;
  view.dispatch(transaction);
  return true;
}

export function blockArrows(): Extension {
  return Prec.high(keymap.of([
    { key: "ArrowDown", run: (view) => enterBlock(view, 1) },
    { key: "ArrowUp", run: (view) => enterBlock(view, -1) },
  ]));
}
