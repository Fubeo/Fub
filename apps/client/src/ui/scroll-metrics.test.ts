// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { openLifetime } from "./lifetime";
import { trackScroll } from "./scroll-metrics";

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

/// Un contenitore con `scrollTop` che si ferma ai limiti, come nel browser.
function scroller(height: number, max: number) {
  const element = document.createElement("div");
  let top = 0;
  let reads = 0;
  Object.defineProperty(element, "clientHeight", { configurable: true, get: () => (reads++, height) });
  Object.defineProperty(element, "scrollTop", {
    configurable: true,
    get: () => (reads++, top),
    set: (value: number) => {
      top = Math.max(0, Math.min(max, value));
    },
  });
  document.body.append(element);
  return { element, reads: () => reads, resize: (next: number) => (height = next), jump: (next: number) => (top = next) };
}

describe("le misure di chi scorre (issue #576)", () => {
  it("senza risposta dell'osservatore le legge dal DOM", () => {
    const box = scroller(200, 1000);
    const metrics = trackScroll(box.element, openLifetime());
    box.element.scrollTop = 30;
    expect(metrics.top()).toBe(30);
    expect(metrics.height()).toBe(200);
    box.resize(150);
    expect(metrics.height()).toBe(150);
  });

  it("con l'osservatore le tiene a mente: lo scorrimento dall'evento, la misura (e la posizione) da lui", () => {
    let notify = (): void => {};
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          notify = callback;
        }
        observe() {}
        disconnect() {}
      },
    );
    const box = scroller(200, 1000);
    const life = openLifetime();
    const metrics = trackScroll(box.element, life);
    notify();
    const before = box.reads();
    expect(metrics.top()).toBe(0);
    expect(metrics.height()).toBe(200);
    expect(box.reads()).toBe(before);

    box.jump(40);
    box.element.dispatchEvent(new Event("scroll"));
    expect(metrics.top()).toBe(40);

    // Nascosto e rimostrato: la posizione torna a zero senza un evento, e
    // l'osservatore la rilegge con la misura.
    box.jump(0);
    box.resize(180);
    notify();
    expect(metrics.top()).toBe(0);
    expect(metrics.height()).toBe(180);

    metrics.scrollTo(-20);
    expect(metrics.top()).toBe(0);
    expect(metrics.scrollBy(50)).toBe(true);
    expect(metrics.top()).toBe(50);
    metrics.scrollTo(1000);
    expect(metrics.scrollBy(10)).toBe(false);
    expect(metrics.top()).toBe(1000);
    life.close();
  });
});
