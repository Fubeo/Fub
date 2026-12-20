// Il tasto Fine dopo un collegamento, in Live. `[[Alpha]]` si vede senza
// parentesi: la fine visibile della riga è prima delle `]]` nascoste, e la
// lettera scritta lì entrava nel nome della nota (`[[AlphaX]]`). Fine va dopo
// il collegamento, come in Word. I segni di formato che restano (`**`) non si
// saltano: in fondo a un grassetto si continua a scrivere in grassetto.
import { EditorSelection, type EditorState, type Extension, Prec, type SelectionRange } from "@codemirror/state";
import { syntaxTree } from "@codemirror/language";
import { EditorView, keymap } from "@codemirror/view";
import { linkAt } from "./menu";

/// La fine del collegamento che ha `pos` dentro di sé. Il wikilink per primo:
/// l'albero legge `[Alpha]` dentro `[[Alpha]]` come un rimando. Poi l'albero,
/// che sa gli indirizzi con le parentesi.
function linkEnd(state: EditorState, pos: number): number | null {
  const link = linkAt(state, pos);
  if (link?.kind === "wikilink" && link.from < pos && pos < link.to) return link.to;
  for (let node = syntaxTree(state).resolveInner(pos, -1); node.parent; node = node.parent) {
    if ((node.name === "Link" || node.name === "Autolink") && node.from < pos && pos < node.to) return node.to;
  }
  return null;
}

/// Dopo il collegamento se fra `pos` e la sua fine ci sono soltanto segni
/// nascosti, altrimenti `pos` com'è: un indirizzo a vista resta da scrivere.
export function pastHiddenLink(view: EditorView, pos: number): number {
  const end = linkEnd(view.state, pos);
  if (end === null) return pos;
  let reached = pos;
  for (let before = -1; before !== reached && reached < end;) {
    before = reached;
    for (const ranges of view.state.facet(EditorView.atomicRanges)) {
      ranges(view).between(reached, reached, (from, to) => {
        if (from <= reached && to > reached) reached = to;
      });
    }
  }
  return reached >= end ? end : pos;
}

function end(extend: boolean) {
  return (view: EditorView): boolean => {
    let handled = false;
    const ranges = view.state.selection.ranges.map((range): SelectionRange => {
      const moved = view.moveToLineBoundary(range, true);
      const head = pastHiddenLink(view, moved.head);
      if (head !== moved.head) handled = true;
      const assoc = head === moved.head ? moved.assoc : -1;
      return extend ? EditorSelection.range(range.anchor, head, undefined, undefined, assoc) : EditorSelection.cursor(head, assoc);
    });
    // Senza un collegamento da saltare Fine è di CodeMirror.
    if (!handled) return false;
    view.dispatch({ selection: EditorSelection.create(ranges, view.state.selection.mainIndex), scrollIntoView: true, userEvent: "select" });
    return true;
  };
}

export function endPastLinks(): Extension {
  return Prec.high(keymap.of([{ key: "End", run: end(false), shift: end(true) }]));
}
