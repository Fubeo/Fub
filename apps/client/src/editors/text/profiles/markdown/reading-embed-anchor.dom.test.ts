// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ANCHOR_WINDOW_MS, EMBED_ARRIVAL } from "./reading-anchor";
import { captureReadingBlock, holdReadingPoint } from "./reading-embed-anchor";

// La Lettura tiene fermo il punto di lettura quando un incorporato arriva
// (UX-019), come la Scrittura. happy-dom non impagina: qui la resa è una pila
// di blocchi con altezze scritte a mano, e il `ResizeObserver` lo chiama la
// prova quando un'altezza cambia.

const VIEW = 600;

class FakeObserver {
  static last: FakeObserver | null = null;
  readonly watched = new Set<Element>();
  constructor(readonly callback: () => void) {
    FakeObserver.last = this;
  }
  observe(element: Element): void {
    this.watched.add(element);
  }
  disconnect(): void {
    this.watched.clear();
  }
  /// Il browser, dopo il layout: chiama solo se guarda qualcosa.
  fire(): void {
    if (this.watched.size > 0) this.callback();
  }
}

/// Una resa: dieci paragrafi, il paragrafo con l'incorporato, la riga sotto,
/// trenta paragrafi. Ogni blocco è alto 30, il posto dell'incorporato 35.
function makeReading() {
  const reading = document.createElement("div");
  const heights = new Map<HTMLElement, number>();
  const paragraph = (from: number, to: number, height: number, text = "") => {
    const p = document.createElement("p");
    p.dataset.mdFrom = String(from);
    p.dataset.mdTo = String(to);
    p.textContent = text;
    heights.set(p, height);
    reading.append(p);
    return p;
  };
  for (let i = 0; i < 10; i += 1) paragraph(i * 10, i * 10 + 9, 30);
  const embedBlock = paragraph(100, 140, 35);
  const slot = document.createElement("span");
  slot.className = "embed";
  slot.dataset.embedPage = "Riunioni/2026-11-04";
  embedBlock.append(slot);
  const after = paragraph(141, 200, 30, "Sotto la nota riportata");
  const rest = Array.from({ length: 30 }, (_, i) => paragraph(201 + i * 10, 209 + i * 10, 30));
  let scrollTop = 0;
  Object.defineProperty(reading, "scrollTop", { get: () => scrollTop, set: (value: number) => { scrollTop = value; } });
  Object.defineProperty(reading, "clientHeight", { get: () => VIEW });
  reading.getBoundingClientRect = () => new DOMRect(0, 0, 700, VIEW);
  const topOf = (element: HTMLElement): number => {
    let top = 0;
    for (const child of reading.children) {
      if (child === element || child.contains(element)) return top;
      top += heights.get(child as HTMLElement) ?? 0;
    }
    return top;
  };
  for (const element of [...heights.keys(), slot]) {
    element.getBoundingClientRect = () => {
      const block = element === slot ? embedBlock : element;
      const top = topOf(block) - scrollTop;
      return new DOMRect(0, top, 700, heights.get(block) ?? 0);
    };
  }
  document.body.append(reading);
  return {
    reading, slot, embedBlock, after, rest,
    grow: (by: number) => heights.set(embedBlock, heights.get(embedBlock)! + by),
    /// Dove sta un blocco sotto la cima della vista.
    place: (element: HTMLElement) => element.getBoundingClientRect().top,
  };
}

describe("il punto di lettura della Lettura", () => {
  let time = 0;
  const now = () => time;
  const original = globalThis.ResizeObserver;

  beforeEach(() => {
    time = 1000;
    FakeObserver.last = null;
    globalThis.ResizeObserver = FakeObserver as unknown as typeof ResizeObserver;
  });
  afterEach(() => {
    globalThis.ResizeObserver = original;
    document.body.replaceChildren();
  });

  it("il punto di lettura sull'incorporato: tiene ferma la riga dopo di lui", () => {
    const page = makeReading();
    // Il paragrafo dell'incorporato va da 300 a 335; il punto di lettura (200
    // sotto la cima) cade a 310, su di lui.
    page.reading.scrollTop = 110;
    const held = captureReadingBlock(page.reading, page.slot);
    expect(held?.element).toBe(page.after);
    expect(held?.anchor.offset).toBe(335 - 110);
  });

  it("il punto di lettura su un'altra riga: tiene ferma quella", () => {
    const page = makeReading();
    page.reading.scrollTop = 250;
    // Il punto di lettura cade a 450: il quarto paragrafo dopo la riga sotto.
    const held = captureReadingBlock(page.reading, page.slot);
    expect(held?.element).toBe(page.rest[2]);
  });

  it("l'incorporato cresce sopra il punto di lettura: la riga resta dov'era", () => {
    const page = makeReading();
    const anchor = holdReadingPoint(page.reading, now);
    page.reading.scrollTop = 110;
    const before = page.place(page.after);
    page.slot.dispatchEvent(new Event(EMBED_ARRIVAL, { bubbles: true }));
    // Guarda il posto e il blocco della resa che lo contiene.
    expect([...FakeObserver.last!.watched]).toEqual([page.slot, page.embedBlock]);
    page.grow(90);
    FakeObserver.last!.fire();
    expect(page.reading.scrollTop).toBe(200);
    expect(page.place(page.after)).toBe(before);
    // Una scheda che si accorcia: torna indietro, sempre con la riga ferma.
    time += 500;
    page.grow(-40);
    FakeObserver.last!.fire();
    expect(page.place(page.after)).toBe(before);
    anchor.dispose();
  });

  it("un incorporato sopra arriva prima di quello letto: si tiene la riga dopo il secondo", () => {
    const page = makeReading();
    // Un secondo posto, in cima, arriva per primo; il punto di lettura (310)
    // cade sul posto letto, che non è ancora arrivato: si tiene lui.
    const top = page.reading.children[0] as HTMLElement;
    const first = document.createElement("span");
    first.className = "embed";
    top.append(first);
    first.getBoundingClientRect = () => top.getBoundingClientRect();
    const anchor = holdReadingPoint(page.reading, now);
    page.reading.scrollTop = 110;
    const before = page.place(page.after);
    first.dispatchEvent(new Event(EMBED_ARRIVAL, { bubbles: true }));
    // Poi arriva il posto letto, che cresce di 90: la riga sotto resta dov'era.
    page.slot.dispatchEvent(new Event(EMBED_ARRIVAL, { bubbles: true }));
    page.grow(90);
    FakeObserver.last!.fire();
    expect(page.place(page.after)).toBe(before);
    anchor.dispose();
  });

  it("un pixel di arrotondamento non si corregge", () => {
    const page = makeReading();
    const anchor = holdReadingPoint(page.reading, now);
    page.reading.scrollTop = 110;
    page.slot.dispatchEvent(new Event(EMBED_ARRIVAL, { bubbles: true }));
    page.grow(1);
    FakeObserver.last!.fire();
    expect(page.reading.scrollTop).toBe(110);
    anchor.dispose();
  });

  it("la rotella, un tocco, un tasto o un clic smettono subito", () => {
    for (const gesture of ["wheel", "touchstart", "keydown", "pointerdown"]) {
      const page = makeReading();
      const anchor = holdReadingPoint(page.reading, now);
      page.reading.scrollTop = 110;
      page.slot.dispatchEvent(new Event(EMBED_ARRIVAL, { bubbles: true }));
      page.reading.dispatchEvent(new Event(gesture, { bubbles: true }));
      page.grow(90);
      FakeObserver.last!.fire();
      expect(page.reading.scrollTop, gesture).toBe(110);
      anchor.dispose();
      document.body.replaceChildren();
    }
  });

  it("uno scorrimento della superficie (release) smette subito", () => {
    const page = makeReading();
    const anchor = holdReadingPoint(page.reading, now);
    page.reading.scrollTop = 110;
    page.slot.dispatchEvent(new Event(EMBED_ARRIVAL, { bubbles: true }));
    anchor.release();
    page.grow(90);
    FakeObserver.last!.fire();
    expect(page.reading.scrollTop).toBe(110);
    anchor.dispose();
  });

  it("dopo un secondo e mezzo dall'arrivo non corregge più", () => {
    const page = makeReading();
    const anchor = holdReadingPoint(page.reading, now);
    page.reading.scrollTop = 110;
    page.slot.dispatchEvent(new Event(EMBED_ARRIVAL, { bubbles: true }));
    time += ANCHOR_WINDOW_MS + 1;
    page.grow(90);
    FakeObserver.last!.callback();
    expect(page.reading.scrollTop).toBe(110);
    anchor.dispose();
  });

  it("una resa nuova toglie la riga tenuta: niente correzione", () => {
    const page = makeReading();
    const anchor = holdReadingPoint(page.reading, now);
    page.reading.scrollTop = 110;
    page.slot.dispatchEvent(new Event(EMBED_ARRIVAL, { bubbles: true }));
    page.after.remove();
    page.grow(90);
    FakeObserver.last!.callback();
    expect(page.reading.scrollTop).toBe(110);
    anchor.dispose();
  });

  it("un arrivo fuori dalla Lettura non conta; dopo dispose non ascolta più", () => {
    const page = makeReading();
    const anchor = holdReadingPoint(page.reading, now);
    page.reading.scrollTop = 110;
    const outside = document.createElement("div");
    document.body.append(outside);
    outside.dispatchEvent(new Event(EMBED_ARRIVAL, { bubbles: true }));
    // L'osservatore nasce solo a un arrivo vero.
    expect(FakeObserver.last).toBeNull();
    anchor.dispose();
    page.slot.dispatchEvent(new Event(EMBED_ARRIVAL, { bubbles: true }));
    expect(FakeObserver.last).toBeNull();
  });
});
