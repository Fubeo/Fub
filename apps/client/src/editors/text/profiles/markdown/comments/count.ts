// Il numero dei commenti aperti per la riga dei dati sotto il titolo
// («2 commenti», come il prototipo in `renderFacts`). Il numero è del testo,
// non dell'indice: si conta qui, poco dopo che il testo cambia (mai a ogni
// battuta), e arriva alla riga con `noteCommentsCounted`.

import type { SyntaxForm } from "../../../../../host/contract";
import { EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { noteCommentCount, noteCommentsCounted } from "../note-facts";
import { allDiscussions } from "./model";

/// Quanto si aspetta dopo l'ultima modifica prima di contare.
export const COUNT_DELAY_MS = 400;

/// Il plugin che conta le discussioni aperte e lo dice alla riga dei dati,
/// solo quando il numero cambia e solo se la riga c'è.
export function commentCount(forms: () => readonly SyntaxForm[] | undefined, delay = COUNT_DELAY_MS) {
  return ViewPlugin.fromClass(class {
    private timer: ReturnType<typeof setTimeout> | null = null;
    private gone = false;

    constructor(readonly view: EditorView) {
      // Il primo conto senza attesa: la nota appena aperta ha già i suoi.
      this.schedule(0);
    }

    update(update: ViewUpdate): void {
      if (update.docChanged) this.schedule(delay);
      // La riga rinata (un cambio di modalità ricrea il campo) riparte da
      // zero: si riconta subito. Il conto appena dato non si riconta.
      else if (
        noteCommentCount(update.state) !== noteCommentCount(update.startState)
        && !update.transactions.some((tr) => tr.effects.some((effect) => effect.is(noteCommentsCounted)))
      ) this.schedule(0);
    }

    private schedule(wait: number): void {
      if (this.timer !== null) clearTimeout(this.timer);
      this.timer = setTimeout(() => {
        this.timer = null;
        this.count();
      }, wait);
    }

    private count(): void {
      const shown = this.gone ? null : noteCommentCount(this.view.state);
      if (shown === null) return;
      const open = allDiscussions(this.view.state, forms()).length;
      if (open === shown) return;
      this.view.dispatch({ effects: noteCommentsCounted.of(open) });
    }

    destroy(): void {
      this.gone = true;
      if (this.timer !== null) clearTimeout(this.timer);
      this.timer = null;
    }
  });
}
