// Il motore della lavagna: entrare in una scheda che si sta ancora caricando.
// Metodi della classe `CanvasEngine`, montati sul suo prototipo da
// `engine.ts` (`editors/core/mix-methods.ts`).

import { openLifetime, type Lifetime } from "../../ui/lifetime";
import type { CardEntry } from "./engine-parts";
import type { CanvasEngine } from "./engine";

/**
 * Il gesto (Invio, il doppio clic) fatto su una scheda che si caricava, finché
 * la scheda non si mostra. Una sola attesa alla volta: ogni tasto e ogni
 * pressione dopo (la penna messa giù, un comando, Esc) tranne ciò che muove la
 * vista, uno strumento scelto, il fuoco che se ne va, la scheda che perde il corpo e la lavagna chiusa la
 * lasciano; chiusa `life`, non resta niente in ascolto.
 */
export interface CardWait {
  readonly entry: CardEntry;
  readonly life: Lifetime;
  /** La scelta e il fuoco del gesto: all'arrivo devono essere ancora questi. */
  readonly selection: string;
  readonly focus: Element | null;
  readonly from: EventTarget | null | undefined;
  /** Il punto del doppio clic, e dov'era la scheda: spostata, il punto non dice più niente. */
  readonly point: { readonly x: number; readonly y: number } | undefined;
  readonly place: DOMRect;
}

const MODIFIERS: ReadonlySet<string> = new Set(["Shift", "Control", "Alt", "Meta", "AltGraph", "CapsLock"]);

/** Lo stesso posto sullo schermo, a meno di mezzo pixel. */
const samePlace = (a: DOMRect, b: DOMRect): boolean =>
  [a.x - b.x, a.y - b.y, a.width - b.width, a.height - b.height].every((gap) => Math.abs(gap) <= 0.5);

const selectionKey = (engine: CanvasEngine): string => JSON.stringify([engine._selection, engine._edgeSelection]);

export const cardWaitMethods = {
  /** Aspetta che la scheda `entry` si mostri, poi ci entra (`_arriveCard`). */
  _awaitCard(this: CanvasEngine, entry: CardEntry, from?: EventTarget | null, point?: { readonly x: number; readonly y: number }): void {
    this._dropCardWait();
    const life = openLifetime();
    this._cardWait = { entry, life, selection: selectionKey(this), focus: document.activeElement, from, point, place: entry.article.getBoundingClientRect() };
    // Che cosa mostra la scheda lo dice la radice della sua vista
    // (`data-card-state`), che può anche essere un'altra a vista rifatta.
    const observer = new MutationObserver(() => this._arriveCard());
    observer.observe(entry.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-card-state"] });
    life.add(() => observer.disconnect());
    // Chi fa altro non aspetta più. La vista si può muovere, per guardare
    // intanto la scheda: la rotella, il tasto centrale, Spazio tenuto. Un
    // modificatore da solo, o l'Invio ancora giù, non è un gesto nuovo.
    life.listen(document, "keydown", (event) => {
      if (event.repeat || event.key === " " || MODIFIERS.has(event.key)) return;
      this._dropCardWait();
    }, { capture: true });
    life.listen(document, "pointerdown", (event) => {
      if (event.button !== 1 && !(this._spaceHeld && event.pointerType === "mouse")) this._dropCardWait();
    }, { capture: true });
    // Il fuoco che va altrove la lascia, anche se poi torna. La finestra che
    // perde il fuoco non lo sposta: tornando è dov'era.
    life.listen(document, "focusin", () => {
      if (!this._waitFocusKept()) this._dropCardWait();
    }, { capture: true });
  },

  _dropCardWait(this: CanvasEngine): void {
    const wait = this._cardWait;
    this._cardWait = null;
    wait?.life.close();
  },

  /** Il fuoco è ancora quello del gesto, o sulla scheda che si aspetta, o sulla lavagna. */
  _waitFocusKept(this: CanvasEngine): boolean {
    const wait = this._cardWait;
    const now = document.activeElement;
    return wait !== null && (now === wait.focus || now === wait.entry.article || now === this._viewport);
  },

  /**
   * La scheda aspettata ha cambiato ciò che mostra, o un gesto sulla vista è
   * finito (`_refreshLive`). Finché carica si aspetta ancora; con un gesto in
   * corso ci si torna alla sua fine. Poi l'attesa finisce comunque: se la
   * scheda si mostra, e la scelta e il fuoco sono quelli del gesto, ci si
   * entra. Mai il campo del percorso, né «Apri» o «Ritrova…» di una scheda che
   * non si è mostrata: nessuno li ha chiesti.
   */
  _arriveCard(this: CanvasEngine): void {
    const wait = this._cardWait;
    if (wait === null) return;
    const { entry, from, place } = wait;
    const showing = this._fileShowing(entry);
    const kept = this._cards.get(entry.id) === entry && selectionKey(this) === wait.selection && this._waitFocusKept()
      && this._activeId === null && !this._penDown && this._editor === null && this._crop === null;
    if (kept && (showing === "loading" || (showing === "shown" && this._gestureActive()))) return;
    this._dropCardWait();
    // Spenta prima di arrivare (la vista si è allontanata): non la si riaccende.
    const resting = entry.body.querySelector(':scope > [data-card-state="placeholder"]') !== null;
    if (!kept || resting || showing !== "shown") return;
    const point = samePlace(place, entry.article.getBoundingClientRect()) ? wait.point : undefined;
    if (!this._beginWriting(entry.id, from, point)) this._enterCard(entry.id);
  },
};
export type CardWaitMethods = typeof cardWaitMethods;
