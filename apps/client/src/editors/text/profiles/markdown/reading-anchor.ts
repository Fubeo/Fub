// La regola del punto di lettura fermo quando un incorporato arriva (UX-019),
// comune alla Scrittura (`embed-anchor.ts`, CodeMirror) e alla Lettura
// (`reading-embed-anchor.ts`, la resa nel DOM). Qui non c'è né CodeMirror né
// la misura del DOM: solo quale riga tenere ferma, di quanto scorrere, quanto
// dura la tutela e quali gesti la fanno smettere.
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

/// I gesti dell'utente che fanno smettere la tutela: chi li fa sta scorrendo,
/// scrivendo o scegliendo da sé.
export const USER_GESTURES = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

/// Un blocco di righe, in coordinate del documento (`top` dall'inizio).
/// `from` e `to` lo situano rispetto agli altri: un blocco che ne contiene un
/// altro lo copre.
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

/// Un secondo incorporato arriva mentre se ne tiene già una riga. Se la riga
/// tenuta sta dentro di lui (il punto di lettura era sul suo posto quando è
/// arrivato il primo), la riga passa alla prima dopo di lui, alla stessa
/// distanza di prima dalla riga tenuta: misurate insieme, le due cime valgono
/// anche se intanto qualcosa sopra è cresciuto. Altrimenti resta quella.
/// `anchorTop` e `after.top` sono letti nella stessa misura.
export function rebaseReadingAnchor(
  anchor: ReadingAnchor,
  arriving: Pick<AnchorSpan, "from" | "to">,
  after: AnchorSpan | null,
  anchorTop: number,
): ReadingAnchor {
  if (after === null || anchor.pos < arriving.from || anchor.pos > arriving.to) return anchor;
  return { pos: after.from, offset: anchor.offset + after.top - anchorTop };
}

/// Di quanto scorrere perché la riga torni dov'era: la differenza fra dove sta
/// ora sotto la cima della vista e dove stava. Zero sotto la tolleranza.
export function readingCorrection(anchor: ReadingAnchor, top: number, viewTop: number): number {
  const delta = top - viewTop - anchor.offset;
  return Math.abs(delta) > ANCHOR_TOLERANCE_PX ? delta : 0;
}

/// La tutela nel tempo: un arrivo la apre (o la rinnova) per
/// `ANCHOR_WINDOW_MS`; due arrivi vicini tengono la riga del primo, che è
/// quella che si leggeva (salvo che stia dentro il secondo: `rebase`); finita la finestra, o dopo `release`, non c'è più
/// niente da tenere. `A` è ciò che chi la usa sa ritrovare: una posizione nel
/// testo per CodeMirror, un elemento per la Lettura.
export class ArrivalHold<A> {
  #anchor: A | null = null;
  #until = 0;

  constructor(private readonly now: () => number = () => performance.now()) {}

  /// Un incorporato sta per cambiare. `capture` legge la riga da tenere ferma
  /// solo se non se ne tiene già una; `null` se non c'è niente da tenere. Se
  /// se ne tiene già una, `rebase` la sposta quando sta dentro l'incorporato
  /// che arriva (`rebaseReadingAnchor`).
  arrive(capture: () => A | null, rebase?: (held: A) => A): void {
    this.#until = this.now() + ANCHOR_WINDOW_MS;
    if (this.#anchor === null) this.#anchor = capture();
    else if (rebase) this.#anchor = rebase(this.#anchor);
  }

  /// La riga da tenere adesso; `null` fuori dalla finestra o dopo `release`.
  current(): A | null {
    if (this.#anchor !== null && this.now() > this.#until) this.#anchor = null;
    return this.#anchor;
  }

  /// Quando la finestra finisce, se non si rinnova.
  get until(): number {
    return this.#until;
  }

  release(): void {
    this.#anchor = null;
  }
}

/// Ascolta i gesti dell'utente su `target`, in cattura (prima di chiunque li
/// fermi) e passivi; il valore restituito toglie gli ascoltatori.
export function listenUserGestures(target: EventTarget, onGesture: () => void): () => void {
  for (const gesture of USER_GESTURES) target.addEventListener(gesture, onGesture, { capture: true, passive: true });
  return () => {
    for (const gesture of USER_GESTURES) target.removeEventListener(gesture, onGesture, { capture: true });
  };
}
