// Il punto di lettura resta fermo quando un incorporato arriva (UX-019).
//
// Una nota riportata, una scheda di foglio o di PDF arrivano dopo il testo:
// il loro posto aspetta con un'altezza stimata (`embed-heights.ts`, quella
// della vista per le schede) e poi prende la sua. La stima la prima volta
// sbaglia per forza: il contenuto non c'è ancora. CodeMirror tiene ferma la
// riga in cima alla vista, e basta quando l'incorporato sta tutto sopra; ma se
// sta nella vista, sopra il punto in cui si legge, il testo sotto scende o
// sale. Qui si tiene ferma la riga che si sta leggendo.
//
// La regola (quale riga, di quanto, per quanto, quali gesti la fermano) è
// comune con la Lettura e sta in `reading-anchor.ts`; qui c'è solo come la
// Scrittura la legge e la applica con CodeMirror: le righe per posizione nel
// testo, la correzione nel ciclo di misura dell'editor, e lo stop anche a una
// modifica o a uno scorrimento chiesto da una transazione.
import { ViewPlugin, type EditorView, type PluginValue, type ViewUpdate } from "@codemirror/view";
import {
  ArrivalHold,
  EMBED_ARRIVAL,
  READING_LINE,
  chooseReadingAnchor,
  listenUserGestures,
  readingCorrection,
  rebaseReadingAnchor,
  type ReadingAnchor,
} from "./reading-anchor";

// La regola si prova anche da qui (`embed-anchor.test.ts`): è quella che la
// Scrittura applica.
export { ANCHOR_TOLERANCE_PX, chooseReadingAnchor, readingCorrection } from "./reading-anchor";

/// La cima della vista in coordinate del documento.
function viewTop(view: EditorView): number {
  return view.scrollDOM.getBoundingClientRect().top - view.documentTop;
}

class EmbedAnchor implements PluginValue {
  readonly #hold = new ArrivalHold<ReadingAnchor>();
  readonly #arrive = (event: Event) => this.#arrived(event);
  readonly #unlisten: () => void;

  constructor(readonly view: EditorView) {
    view.contentDOM.addEventListener(EMBED_ARRIVAL, this.#arrive);
    this.#unlisten = listenUserGestures(view.dom, () => this.#hold.release());
  }

  #arrived(event: Event): void {
    this.#hold.arrive(
      () => this.#capture(event),
      (held) => this.#rebase(event, held),
    );
  }

  /// Il blocco del posto che arriva e la riga dopo; `null` se non è nel testo.
  #arriving(event: Event) {
    const view = this.view;
    if (!(event.target instanceof Node) || !view.contentDOM.contains(event.target)) return null;
    let pos: number;
    try {
      pos = view.posAtDOM(event.target);
    } catch {
      return null;
    }
    const arriving = view.lineBlockAt(pos);
    const after = arriving.to < view.state.doc.length ? view.lineBlockAt(arriving.to + 1) : null;
    return { arriving, after };
  }

  #capture(event: Event): ReadingAnchor | null {
    const found = this.#arriving(event);
    if (found === null) return null;
    const view = this.view;
    const top = viewTop(view);
    const reading = view.lineBlockAtHeight(top + view.scrollDOM.clientHeight * READING_LINE);
    return chooseReadingAnchor(found.arriving, reading, found.after, top);
  }

  #rebase(event: Event, held: ReadingAnchor): ReadingAnchor {
    const found = this.#arriving(event);
    if (found === null) return held;
    return rebaseReadingAnchor(held, found.arriving, found.after, this.view.lineBlockAt(held.pos).top);
  }

  update(update: ViewUpdate): void {
    if (this.#hold.current() === null) return;
    if (update.docChanged || update.transactions.some((tr) => tr.scrollIntoView)) {
      this.#hold.release();
      return;
    }
    if (!update.heightChanged && !update.geometryChanged && !update.viewportChanged) return;
    this.view.requestMeasure({
      key: this,
      read: (view) => {
        const anchor = this.#hold.current();
        if (anchor === null) return 0;
        return readingCorrection(anchor, view.lineBlockAt(anchor.pos).top, viewTop(view));
      },
      write: (delta, view) => {
        if (delta !== 0) view.scrollDOM.scrollTop += delta;
      },
    });
  }

  destroy(): void {
    this.view.contentDOM.removeEventListener(EMBED_ARRIVAL, this.#arrive);
    this.#unlisten();
    this.#hold.release();
  }
}

/// L'estensione della Scrittura: il punto di lettura fermo all'arrivo degli
/// incorporati.
export const embedAnchor = ViewPlugin.fromClass(EmbedAnchor);
