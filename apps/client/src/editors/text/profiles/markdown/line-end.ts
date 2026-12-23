// Il tasto Fine dopo un collegamento, in Live. `[[Alpha]]` si vede senza
// parentesi: la fine visibile della riga è prima delle `]]` nascoste, e la
// lettera scritta lì entrava nel nome della nota (`[[AlphaX]]`). Fine va dopo
// il collegamento, come in Word. I segni di formato che restano (`**`) non si
// saltano: in fondo a un grassetto si continua a scrivere in grassetto.
import { EditorSelection, type EditorState, type Extension, Prec, type SelectionRange } from "@codemirror/state";
import { syntaxTree } from "@codemirror/language";
import { EditorView, keymap } from "@codemirror/view";
import { signsHidden } from "../../live-reveal";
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
  // Con `mai` in fondo a un grassetto si continua in grassetto; altrimenti la
  // fine è quella della riga, dopo i segni, che lì tornano a vista.
  const end = signsHidden(view.state) ? linkEnd(view.state, pos) : view.state.doc.lineAt(pos).to;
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
  return reached >= end ? end : signsHidden(view.state) ? pos : reached;
}

/// Prima dei segni nascosti che finiscono in `pos`: con i segni al cursore
/// Inizio va al vero inizio della riga (`**ciao**`: prima dei `**`, che
/// tornano a vista). Con `mai` resta sulla prima lettera, dentro il formato.
export function beforeHiddenSigns(view: EditorView, pos: number): number {
  if (signsHidden(view.state)) return pos;
  const start = view.state.doc.lineAt(pos).from;
  let reached = pos;
  for (let before = -1; before !== reached && reached > start;) {
    before = reached;
    for (const ranges of view.state.facet(EditorView.atomicRanges)) {
      ranges(view).between(reached, reached, (from, to) => {
        if (from >= start && from < reached && to >= reached) reached = from;
      });
    }
  }
  return reached;
}

function boundary(forward: boolean, extend: boolean) {
  return (view: EditorView): boolean => {
    let handled = false;
    const ranges = view.state.selection.ranges.map((range): SelectionRange => {
      const moved = view.moveToLineBoundary(range, forward);
      const head = forward ? pastHiddenLink(view, moved.head) : beforeHiddenSigns(view, moved.head);
      if (head !== moved.head) handled = true;
      const assoc = head === moved.head ? moved.assoc : forward ? -1 : 1;
      return extend ? EditorSelection.range(range.anchor, head, undefined, undefined, assoc) : EditorSelection.cursor(head, assoc);
    });
    // Senza segni da saltare Inizio e Fine sono di CodeMirror.
    if (!handled) return false;
    view.dispatch({ selection: EditorSelection.create(ranges, view.state.selection.mainIndex), scrollIntoView: true, userEvent: "select" });
    return true;
  };
}

export function endPastLinks(): Extension {
  return Prec.high(keymap.of([
    { key: "End", run: boundary(true, false), shift: boundary(true, true) },
    { key: "Home", run: boundary(false, false), shift: boundary(false, true) },
  ]));
}
