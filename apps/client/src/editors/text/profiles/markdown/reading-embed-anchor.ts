// Il punto di lettura resta fermo quando un incorporato arriva, nella Lettura
// (UX-019). La Lettura non è CodeMirror: è la resa nel DOM, che scorre da sé.
// La regola è quella della Scrittura (`reading-anchor.ts`): la riga a un terzo
// della vista, o la prima dopo l'incorporato se il punto di lettura cade su di
// lui; tutela per un secondo e mezzo dall'arrivo, soglia di un pixel; la
// rotella, un tocco, un tasto, un clic, una resa nuova (una modifica, un altro
// riquadro che scrive) o uno scorrimento chiesto dalla superficie smettono.
//
// I blocchi sono gli elementi della resa con `data-md-from`, fuori dalle note
// riportate e dai componenti (che hanno coordinate loro): in ordine nel
// documento, e un blocco copre quelli che contiene. Il cambio d'altezza lo
// dice un `ResizeObserver` sul posto che arriva e sul suo blocco: la sua
// risposta viene dopo il layout e prima della pittura, così la correzione
// cade nello stesso fotogramma del cambio e nessun fotogramma mostra il salto.
import {
  ArrivalHold,
  EMBED_ARRIVAL,
  READING_LINE,
  chooseReadingAnchor,
  listenUserGestures,
  readingCorrection,
  rebaseReadingAnchor,
  type AnchorSpan,
  type ReadingAnchor,
} from "./reading-anchor";

/// La riga tenuta: la regola la dice per posizione fra i blocchi, la Lettura
/// la ritrova per elemento.
interface HeldBlock {
  readonly anchor: ReadingAnchor;
  readonly element: HTMLElement;
}

/// La tutela della Lettura, che la superficie tiene finché il riquadro vive.
export interface ReadingEmbedAnchor {
  /// Smette subito: la superficie sta per scorrere da sé.
  release(): void;
  dispose(): void;
}

/// I blocchi della resa nello spazio del documento, in ordine.
export function readingBlocks(reading: HTMLElement): HTMLElement[] {
  return [...reading.querySelectorAll<HTMLElement>("[data-md-from]")].filter((element) =>
    /^\d+$/.test(element.dataset.mdFrom ?? "")
    && !element.parentElement?.closest(".embed, .embed-loaded")
    && !element.closest("[data-ui-slot]"));
}

/// I blocchi di adesso, misurati, col blocco del posto che arriva e quello
/// dopo; `null` se il posto non sta fra i blocchi.
function measureArrival(reading: HTMLElement, slot: Element) {
  const blocks = readingBlocks(reading);
  const rect = reading.getBoundingClientRect();
  const viewTop = reading.scrollTop;
  const span = (index: number): AnchorSpan => {
    const block = blocks[index]!;
    let to = index;
    while (to + 1 < blocks.length && block.contains(blocks[to + 1]!)) to += 1;
    return { from: index, to, top: block.getBoundingClientRect().top - rect.top + viewTop };
  };
  // Il blocco del posto: il più interno che lo contiene.
  let arriving = -1;
  blocks.forEach((block, index) => {
    if (block.contains(slot)) arriving = index;
  });
  if (arriving < 0) return null;
  const arrivingSpan = span(arriving);
  const after = arrivingSpan.to + 1 < blocks.length ? span(arrivingSpan.to + 1) : null;
  return { blocks, rect, viewTop, span, arrivingSpan, after };
}

/// La riga da tenere ferma quando `slot` arriva, letta nella resa di adesso;
/// `null` se il posto non sta fra i blocchi o se non c'è niente da tenere.
export function captureReadingBlock(reading: HTMLElement, slot: Element): HeldBlock | null {
  const height = reading.clientHeight;
  if (height === 0) return null;
  const layout = measureArrival(reading, slot);
  if (layout === null) return null;
  const { blocks, rect, viewTop, span, arrivingSpan, after } = layout;
  // Il blocco sotto il punto di lettura: il più interno che lo copre, o, in
  // un margine fra due blocchi, il primo sotto.
  const line = rect.top + height * READING_LINE;
  let reading_ = -1;
  let below = -1;
  let belowTop = Infinity;
  blocks.forEach((block, index) => {
    const box = block.getBoundingClientRect();
    if (box.top <= line && box.bottom > line) reading_ = index;
    else if (box.top > line && box.top < belowTop) {
      below = index;
      belowTop = box.top;
    }
  });
  const readingIndex = reading_ >= 0 ? reading_ : below;
  if (readingIndex < 0) return null;
  const anchor = chooseReadingAnchor(arrivingSpan, span(readingIndex), after, viewTop);
  return anchor ? { anchor, element: blocks[anchor.pos]! } : null;
}

/// Un altro posto arriva mentre si tiene `held`: se la riga tenuta sta
/// dentro di lui, passa alla prima dopo (`rebaseReadingAnchor`).
export function rebaseReadingBlock(reading: HTMLElement, slot: Element, held: HeldBlock): HeldBlock {
  const layout = measureArrival(reading, slot);
  if (layout === null) return held;
  const index = layout.blocks.indexOf(held.element);
  if (index < 0) return held;
  const anchor = { pos: index, offset: held.anchor.offset };
  const moved = rebaseReadingAnchor(anchor, layout.arrivingSpan, layout.after, layout.span(index).top);
  return moved === anchor ? held : { anchor: moved, element: layout.blocks[moved.pos]! };
}

/// Di quanto scorrere la Lettura perché la riga tenuta torni dov'era; `null`
/// se la riga non c'è più (una resa nuova l'ha tolta).
export function readingBlockCorrection(reading: HTMLElement, held: HeldBlock): number | null {
  if (!held.element.isConnected || !reading.contains(held.element)) return null;
  const viewTop = reading.scrollTop;
  const top = held.element.getBoundingClientRect().top - reading.getBoundingClientRect().top + viewTop;
  return readingCorrection(held.anchor, top, viewTop);
}

/// Tiene fermo il punto di lettura di `reading` (l'elemento che scorre e che
/// contiene la resa) all'arrivo degli incorporati.
export function holdReadingPoint(reading: HTMLElement, now: () => number = () => performance.now()): ReadingEmbedAnchor {
  const hold = new ArrivalHold<HeldBlock>(now);
  let expiry: ReturnType<typeof setTimeout> | null = null;
  const correct = () => {
    const held = hold.current();
    if (held === null) return stop();
    const delta = readingBlockCorrection(reading, held);
    if (delta === null) return release();
    if (delta !== 0) reading.scrollTop += delta;
  };
  // Nasce al primo arrivo: una nota senza incorporati non ne ha bisogno.
  let observer: ResizeObserver | null = null;
  const stop = () => {
    observer?.disconnect();
    if (expiry !== null) clearTimeout(expiry);
    expiry = null;
  };
  const release = () => {
    hold.release();
    stop();
  };
  // A finestra chiusa non si guarda più niente.
  const armExpiry = () => {
    if (expiry !== null) clearTimeout(expiry);
    expiry = setTimeout(() => {
      expiry = null;
      if (hold.current() === null) stop();
      else armExpiry();
    }, Math.max(0, hold.until - now()) + 1);
  };
  const arrived = (event: Event) => {
    const slot = event.target;
    if (!(slot instanceof Element) || !reading.contains(slot)) return;
    hold.arrive(() => captureReadingBlock(reading, slot), (held) => rebaseReadingBlock(reading, slot, held));
    if (hold.current() === null) return;
    if (observer === null && typeof ResizeObserver !== "undefined") observer = new ResizeObserver(correct);
    // Un posto in riga non ha misura sua: si guarda anche il blocco della
    // resa che lo contiene, il cui bordo sposta tutto ciò che segue.
    observer?.observe(slot);
    let block: Element = slot;
    while (block.parentElement && block.parentElement !== reading) block = block.parentElement;
    if (block !== slot) observer?.observe(block);
    armExpiry();
  };
  reading.addEventListener(EMBED_ARRIVAL, arrived);
  const unlisten = listenUserGestures(reading, release);
  return {
    release,
    dispose: () => {
      reading.removeEventListener(EMBED_ARRIVAL, arrived);
      unlisten();
      release();
    },
  };
}
