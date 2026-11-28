// L'avviso con «Annulla» dopo un gesto che toglie testo in un colpo solo
// (un blocco eliminato, una proprietà tolta dalla testata), come nel
// prototipo. La transazione che toglie porta con sé `offerUndo`: chi la
// vede dice l'avviso, e «Annulla» rimette ciò che è andato via.
//
// Se il testo non è cambiato da allora, «Annulla» è un Ctrl+Z (stesso passo
// d'annullamento, cursore compreso). Se nel frattempo si è scritto altro, il
// testo tolto torna dov'era, portato attraverso le modifiche venute dopo,
// senza toccare ciò che si è scritto: niente si perde e niente si raddoppia.
import { undo } from "@codemirror/commands";
import { type EditorState, type Extension, StateEffect, StateField, type Text } from "@codemirror/state";
import { EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { t } from "../../../../i18n/strings";
import { notify } from "../../../../ui/notify";

/// Ciò che il gesto offre di annullare.
export interface UndoOffer {
  /// La frase dell'avviso: «Eliminato: Testo.», «Tolta «stato».».
  readonly message: string;
  /// Che cosa farebbe «Annulla», per il suggerimento del pulsante.
  readonly hint: string;
  /// Dove rimettere il testo, nel documento **dopo** il gesto.
  readonly at: number;
  /// Il testo tolto, con "\n" come separatore (come `sliceString`).
  readonly text: string;
  /// Se c'è: decide dove rimettere il testo quando il documento è cambiato
  /// (la posizione portata in avanti, `at`), o lo rimette a modo suo e
  /// rende `true`. Senza, il testo torna in `at`.
  readonly restore?: (view: EditorView, at: number) => boolean;
}

/// Il gesto che toglie lo dice con questo effetto, nella sua transazione.
export const offerUndo = StateEffect.define<UndoOffer>();

interface Pending {
  readonly offer: UndoOffer;
  /// Il documento subito dopo il gesto: se è ancora lui, «Annulla» è un Ctrl+Z.
  readonly doc: Text;
  /// `offer.at` portato attraverso le modifiche venute dopo.
  readonly at: number;
}

/// Quanti avvisi con «Annulla» si ricordano: quanti toast stanno a galla.
const KEPT = 3;

const settle = StateEffect.define<UndoOffer>();

const pendingOffers = StateField.define<readonly Pending[]>({
  create: () => [],
  update(list, tr) {
    let next = tr.docChanged ? list.map((item) => ({ ...item, at: tr.changes.mapPos(item.at, -1) })) : list;
    for (const effect of tr.effects) {
      if (effect.is(offerUndo)) next = [...next, { offer: effect.value, doc: tr.newDoc, at: effect.value.at }].slice(-KEPT);
      else if (effect.is(settle)) next = next.filter((item) => item.offer !== effect.value);
    }
    return next;
  },
});

/// «Annulla» di un avviso: rimette il testo, se l'avviso vale ancora.
export function takeBack(view: EditorView, offer: UndoOffer): boolean {
  const pending = view.state.field(pendingOffers, false)?.find((item) => item.offer === offer);
  if (!pending || view.state.readOnly) return false;
  view.dispatch({ effects: settle.of(offer) });
  if (view.state.doc === pending.doc && undo(view)) return true;
  if (offer.restore?.(view, pending.at)) return true;
  const at = Math.min(pending.at, view.state.doc.length);
  view.dispatch({ changes: { from: at, insert: view.state.toText(offer.text) }, userEvent: "input.restore", scrollIntoView: true });
  return true;
}

/// Dice l'avviso di ogni gesto che ne offre uno.
const offerNotice = ViewPlugin.fromClass(class {
  constructor(private readonly view: EditorView) {}
  update(update: ViewUpdate): void {
    for (const tr of update.transactions) {
      for (const effect of tr.effects) {
        if (!effect.is(offerUndo)) continue;
        const offer = effect.value;
        notify(offer.message, "info", { label: t("app.undo"), hint: offer.hint, run: () => void takeBack(this.view, offer) });
      }
    }
  }
});

/// Il campo e l'avviso. Più copie nella stessa vista sono una sola.
export const undoOffers: Extension = [pendingOffers, offerNotice];

/// Ha un avviso in sospeso (per le prove).
export function pendingUndoCount(state: EditorState): number {
  return state.field(pendingOffers, false)?.length ?? 0;
}
