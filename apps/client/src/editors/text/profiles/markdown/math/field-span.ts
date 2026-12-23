// Dove sta nella nota la formula che un campo ha aperto, mentre la nota cambia
// sotto di lui.
//
// Il campo non calcola da sé dov'è finita la sua formula: ai suoi tasti i
// filtri dell'editor aggiungono altro (i segni di un formato che passano ai
// tag, gli indirizzi dei blocchi), e un altro riquadro o il disco scrivono
// quando vogliono. Il posto viaggia con la transazione come effetto, che
// CodeMirror sposta con tutto ciò che i filtri vi aggiungono; con le modifiche
// degli altri si sposta il posto di prima. Se poi lì non c'è più il TeX che il
// campo ha scritto, la formula non è più la sua: il campo si chiude, e non
// scrive sopra a nessuno.
import { Annotation, type EditorState, MapMode, StateEffect, type Transaction, type TransactionSpec } from "@codemirror/state";

interface Written {
  readonly span: FieldSpan;
  readonly from: number;
  readonly to: number;
  readonly tex: string;
}

/// Una scrittura del campo: per chi segue le battute lo è anche lei.
export const typedInField = Annotation.define<boolean>();

const written = StateEffect.define<Written>({
  map(value, changes) {
    if (value.from < value.to) return { ...value, from: changes.mapPos(value.from, 1), to: changes.mapPos(value.to, -1) };
    const at = changes.mapPos(value.from, 1);
    return { ...value, from: at, to: at };
  },
});

export class FieldSpan {
  private start: number;
  private end: number;
  private text: string;
  private readonly marks: string;
  private away = false;

  /// `dollars`: quanti `$` ha per parte. Una formula nuova è vuota
  /// (`from === to`): nella nota non c'è ancora niente.
  constructor(from: number, to: number, tex: string, dollars: number) {
    this.start = from;
    this.end = to;
    this.text = tex;
    this.marks = "$".repeat(dollars);
  }

  get from(): number { return this.start; }
  get to(): number { return this.end; }
  /// Vuota: nella nota non c'è (`$$` vuoti sarebbero un blocco).
  get empty(): boolean { return this.start === this.end; }

  /// La formula non è più la sua: da qui in poi il campo non scrive.
  get lost(): boolean { return this.away; }
  lose(): void { this.away = true; }

  /// La transazione che scrive `tex` nella formula, o `null` se c'è già.
  write(tex: string): TransactionSpec | null {
    const { start: from, end: to, marks } = this;
    if (this.away || tex === (this.empty ? "" : this.text)) return null;
    const changes = !tex ? { from, to, insert: "" }
      : this.empty ? { from, to, insert: marks + tex + marks }
        : { from: from + marks.length, to: to - marks.length, insert: tex };
    const end = tex ? from + tex.length + 2 * marks.length : from;
    return { changes, effects: written.of({ span: this, from, to: end, tex }), annotations: typedInField.of(true), userEvent: "input" };
  }

  /// Segue la nota. `false`: la formula non c'è più, o non è più quella che il
  /// campo ha scritto.
  follow(transaction: Transaction): boolean {
    if (!transaction.docChanged) return true;
    const own = transaction.effects.find((effect) => effect.is(written) && effect.value.span === this)?.value as Written | undefined;
    if (own) {
      this.start = own.from;
      this.end = own.to;
      this.text = own.tex;
      return own.tex === "" || this.holds(transaction.state);
    }
    if (this.empty) {
      // Annulla e Ripeti sul suo posto rimettono la formula che c'era: è
      // quella, non una nuova da scrivere accanto.
      const back = transaction.isUserEvent("undo") || transaction.isUserEvent("redo");
      if (back && transaction.changes.touchesRange(this.start) !== false) return false;
      const at = transaction.changes.mapPos(this.start, 1, MapMode.TrackDel);
      if (at === null) return false;
      this.start = this.end = at;
      return true;
    }
    this.start = transaction.changes.mapPos(this.start, 1);
    this.end = transaction.changes.mapPos(this.end, -1);
    return this.holds(transaction.state);
  }

  private holds(state: EditorState): boolean {
    return this.start < this.end && this.end <= state.doc.length && state.doc.sliceString(this.start, this.end) === this.marks + this.text + this.marks;
  }
}
