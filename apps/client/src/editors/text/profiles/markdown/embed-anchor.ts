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
// Il punto di lettura è la riga a un terzo della vista dall'alto: dove l'occhio
// si posa scorrendo. Se cade sull'incorporato che arriva, conta la prima riga
// dopo di lui: chi si è fermato su un incorporato in arrivo legge ciò che
// segue. Il posto che arriva lo dice prima di cambiare (`EMBED_ARRIVAL`, che
// lanciano la trasclusione in `mount.ts` e la scheda in `live-cards.ts`); da
// lì, per poco più di un secondo, ogni cambio d'altezza riporta quella riga
// dov'era. Una mano dell'utente (rotella, tocco, tasto, clic), una modifica
// del testo o uno scorrimento chiesto dall'editor smettono subito: non si
// combatte mai con chi scorre.
import { ViewPlugin, type EditorView, type PluginValue, type ViewUpdate } from "@codemirror/view";

/// L'evento che un incorporato lancia (con `bubbles`) prima di cambiare il suo
/// contenuto: una nota riportata o una scheda che arrivano.
export const EMBED_ARRIVAL = "fub-embed-arrival";

/// Il punto di lettura, in frazione dell'altezza della vista dall'alto.
export const READING_LINE = 1 / 3;

/// Quanto dura la tutela dopo l'ultimo arrivo: una scheda di foglio prende la
/// sua misura in due o tre passi entro qualche centinaio di millisecondi.
export const ANCHOR_WINDOW_MS = 1500;

/// Lo spostamento sotto il quale non si corregge: un pixel di arrotondamento
/// non è un salto.
export const ANCHOR_TOLERANCE_PX = 1;

/// Un blocco di righe, in coordinate del documento (`top` dall'inizio).
export interface AnchorSpan {
  readonly from: number;
  readonly to: number;
  readonly top: number;
}

/// La riga da tenere ferma e quanto sta sotto la cima della vista.
export interface ReadingAnchor {
  readonly pos: number;
  readonly offset: number;
}

/// La regola: la riga sotto il punto di lettura (`reading`), o la prima dopo
/// l'incorporato che arriva (`after`) se il punto di lettura cade su di lui.
/// `null` se dopo l'incorporato non c'è niente da tenere fermo.
export function chooseReadingAnchor(
  arriving: Pick<AnchorSpan, "from" | "to">,
  reading: AnchorSpan,
  after: AnchorSpan | null,
  viewTop: number,
): ReadingAnchor | null {
  const onArriving = reading.from <= arriving.to && reading.to >= arriving.from;
  const target = onArriving ? after : reading;
  return target ? { pos: target.from, offset: target.top - viewTop } : null;
}

/// Di quanto scorrere perché la riga torni dov'era: la differenza fra dove sta
/// ora sotto la cima della vista e dove stava. Zero sotto la tolleranza.
export function readingCorrection(anchor: ReadingAnchor, top: number, viewTop: number): number {
  const delta = top - viewTop - anchor.offset;
  return Math.abs(delta) > ANCHOR_TOLERANCE_PX ? delta : 0;
}

/// La cima della vista in coordinate del documento.
function viewTop(view: EditorView): number {
  return view.scrollDOM.getBoundingClientRect().top - view.documentTop;
}

const USER_GESTURES = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

class EmbedAnchor implements PluginValue {
  #anchor: ReadingAnchor | null = null;
  #until = 0;
  readonly #arrive = (event: Event) => this.#arrived(event);
  readonly #stop = () => this.#release();

  constructor(readonly view: EditorView) {
    view.contentDOM.addEventListener(EMBED_ARRIVAL, this.#arrive);
    for (const gesture of USER_GESTURES) view.dom.addEventListener(gesture, this.#stop, { capture: true, passive: true });
  }

  #arrived(event: Event): void {
    const view = this.view;
    this.#until = performance.now() + ANCHOR_WINDOW_MS;
    // Due arrivi vicini tengono la riga del primo: è quella che si leggeva.
    if (this.#anchor !== null) return;
    if (!(event.target instanceof Node) || !view.contentDOM.contains(event.target)) return;
    let pos: number;
    try {
      pos = view.posAtDOM(event.target);
    } catch {
      return;
    }
    const doc = view.state.doc;
    const arriving = view.lineBlockAt(pos);
    const top = viewTop(view);
    const reading = view.lineBlockAtHeight(top + view.scrollDOM.clientHeight * READING_LINE);
    const after = arriving.to < doc.length ? view.lineBlockAt(arriving.to + 1) : null;
    this.#anchor = chooseReadingAnchor(arriving, reading, after, top);
  }

  #release(): void {
    this.#anchor = null;
  }

  update(update: ViewUpdate): void {
    if (this.#anchor === null) return;
    if (update.docChanged || update.transactions.some((tr) => tr.scrollIntoView) || performance.now() > this.#until) {
      this.#release();
      return;
    }
    if (!update.heightChanged && !update.geometryChanged && !update.viewportChanged) return;
    this.view.requestMeasure({
      key: this,
      read: (view) => {
        const anchor = this.#anchor;
        if (anchor === null || performance.now() > this.#until) return 0;
        return readingCorrection(anchor, view.lineBlockAt(anchor.pos).top, viewTop(view));
      },
      write: (delta, view) => {
        if (delta !== 0) view.scrollDOM.scrollTop += delta;
      },
    });
  }

  destroy(): void {
    this.view.contentDOM.removeEventListener(EMBED_ARRIVAL, this.#arrive);
    for (const gesture of USER_GESTURES) this.view.dom.removeEventListener(gesture, this.#stop, { capture: true });
    this.#anchor = null;
  }
}

/// L'estensione della Scrittura: il punto di lettura fermo all'arrivo degli
/// incorporati.
export const embedAnchor = ViewPlugin.fromClass(EmbedAnchor);
