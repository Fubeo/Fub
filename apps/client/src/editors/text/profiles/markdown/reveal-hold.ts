// La rivelazione ferma sotto il puntatore, in Live. I segni tornano a vista
// dove sta il cursore, e un segno che compare sposta la riga: mostrato già alla
// pressione, il testo scivolerebbe sotto il puntatore, e un trascinamento
// sceglierebbe lettere diverse da quelle indicate. Dalla pressione al rilascio
// contano quindi le selezioni di prima; al rilascio, quella nuova. Vale anche
// per i blocchi resi, che toccati diventano sorgente.
//
// Un doppio clic è due pressioni: dopo la prima i segni sono comparsi e il
// testo sotto il puntatore è un altro. La parola (e la riga, col terzo) è
// quella della prima pressione.
import { EditorSelection, type EditorState, type Extension, Prec, type SelectionRange, StateEffect, StateField } from "@codemirror/state";
import { EditorView, type MouseSelectionStyle, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { type Lifetime, openLifetime } from "../../../../ui/lifetime";

const setHeld = StateEffect.define<boolean>();

const held = StateField.define<readonly SelectionRange[] | null>({
  create: () => null,
  update(value, tr) {
    let next = value && tr.docChanged ? value.map((range) => range.map(tr.changes)) : value;
    for (const effect of tr.effects) if (effect.is(setHeld)) next = effect.value ? next ?? tr.startState.selection.ranges : null;
    return next;
  },
});

/// Le selezioni che decidono che cosa si vede: quelle dello stato, o quelle di
/// prima finché il tasto del mouse è premuto.
export function revealRanges(state: EditorState): readonly SelectionRange[] {
  return state.field(held, false) ?? state.selection.ranges;
}

/// Il tasto del mouse è premuto: la rivelazione è ferma.
export function revealHeld(state: EditorState): boolean {
  return (state.field(held, false) ?? null) !== null;
}

/// Quanto dura al più la pausa fra le pressioni di un doppio clic: oltre, la
/// posizione della prima non vale più. Il browser le conta già (`detail`).
interface Press {
  /// La posizione nel testo della prima pressione, prima che comparissero segni.
  readonly pos: number;
  readonly doc: EditorState["doc"];
}

/// L'unità di un clic ripetuto attorno a `pos`: la parola o la riga intera.
function unitAt(state: EditorState, pos: number, clicks: number): SelectionRange | null {
  if (clicks === 2) return state.wordAt(pos);
  const line = state.doc.lineAt(pos);
  return EditorSelection.range(line.from, Math.min(line.to + 1, state.doc.length));
}

const pointer = ViewPlugin.fromClass(class {
  press: Press | null = null;
  private life: Lifetime | null = null;
  constructor(readonly view: EditorView) {}
  update(update: ViewUpdate): void {
    if (update.docChanged) this.press = null;
  }
  down(event: MouseEvent): void {
    const view = this.view;
    if (event.detail <= 1) this.press = { pos: view.posAtCoords({ x: event.clientX, y: event.clientY }, false), doc: view.state.doc };
    this.life?.close();
    const life = openLifetime();
    this.life = life;
    const page = view.dom.ownerDocument.defaultView;
    if (!page) return;
    // Sulla finestra, dopo i gestori del documento: CodeMirror chiude lì la sua
    // selezione, e legge ancora il testo com'era sotto il puntatore.
    const end = () => this.release();
    life.listen(page, "mouseup", end);
    life.listen(page, "dragend", end);
    life.listen(page, "drop", end);
    life.listen(page, "blur", end);
    // Il rilascio fuori dalla finestra non arriva: lo dice il primo movimento.
    life.listen(page, "mousemove", (move: MouseEvent) => { if (move.buttons === 0) end(); });
    life.listen(page, "keydown", end);
    view.dispatch({ effects: setHeld.of(true) });
  }
  release(): void {
    if (!this.life) return;
    this.life.close();
    this.life = null;
    if (this.view.state.field(held, false)) this.view.dispatch({ effects: setHeld.of(false) });
  }
  destroy(): void {
    this.life?.close();
    this.life = null;
  }
}, {
  eventObservers: {
    mousedown(event) { if (event.button === 0) this.down(event); },
  },
});

/// Il doppio e il triplo clic, dalla posizione della prima pressione.
function repeatedClick(view: EditorView, event: MouseEvent): MouseSelectionStyle | null {
  const press = view.plugin(pointer)?.press;
  if (event.button !== 0 || event.detail < 2 || event.detail > 3 || event.shiftKey || !press || press.doc !== view.state.doc) return null;
  const { detail } = event;
  if (!unitAt(view.state, press.pos, detail)) return null;
  let start = press.pos;
  let before = view.state.selection;
  return {
    update(update) {
      if (!update.docChanged) return;
      start = update.changes.mapPos(start);
      before = before.map(update.changes);
    },
    get(now, _extend, multiple) {
      const first = unitAt(view.state, start, detail) ?? EditorSelection.cursor(start);
      let range = first;
      if (now.clientX !== event.clientX || now.clientY !== event.clientY) {
        const at = view.posAtCoords({ x: now.clientX, y: now.clientY }, false);
        const last = unitAt(view.state, at, detail) ?? EditorSelection.cursor(at);
        const from = Math.min(first.from, last.from);
        const to = Math.max(first.to, last.to);
        range = at < first.from ? EditorSelection.range(to, from) : EditorSelection.range(from, to);
      }
      return multiple ? before.addRange(range) : EditorSelection.create([range]);
    },
  };
}

/// La rivelazione ferma sotto il puntatore, per la Live.
export function revealHold(): Extension {
  return [held, Prec.highest(pointer), EditorView.mouseSelectionStyle.of(repeatedClick)];
}
