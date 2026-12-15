// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { openLifetime } from "../ui/lifetime";
import { createManualDriver, setMotionDriver } from "./driver";
import { setMotionPreference } from "./level";
import { createGlider } from "./glider";

function box(left: number, top: number, width: number, height: number): DOMRect {
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON: () => ({}),
  } as DOMRect;
}

describe("createGlider", () => {
  afterEach(() => {
    setMotionDriver(null);
    setMotionPreference("system");
    document.body.innerHTML = "";
  });

  function setup() {
    const life = openLifetime();
    const track = document.createElement("div");
    const glide = document.createElement("i");
    const a = document.createElement("button");
    const b = document.createElement("button");
    track.append(glide, a, b);
    document.body.append(track);
    vi.spyOn(track, "getBoundingClientRect").mockReturnValue(box(10, 20, 200, 32));
    vi.spyOn(a, "getBoundingClientRect").mockReturnValue(box(14, 22, 60, 24));
    vi.spyOn(b, "getBoundingClientRect").mockReturnValue(box(78, 22, 80, 24));
    return { life, track, glide, a, b };
  }

  it("porta la pastiglia sul primo bersaglio subito, poi scivola al secondo senza rileggere il layout a ogni fotogramma", () => {
    const driver = createManualDriver();
    setMotionDriver(driver);
    const { life, track, glide, a, b } = setup();
    const glider = createGlider(track, glide, { lifetime: life });

    glider.to(a);
    expect(glide.style.opacity).toBe("1");
    expect(glide.style.transform).toBe("translate(4px, 2px)");
    expect(glide.style.width).toBe("60px");
    expect(glide.style.height).toBe("24px");

    const spyTrack = vi.spyOn(track, "getBoundingClientRect");
    const spyB = vi.spyOn(b, "getBoundingClientRect");
    spyTrack.mockClear();
    spyB.mockClear();

    glider.to(b);
    expect(spyTrack).toHaveBeenCalledTimes(1);
    expect(spyB).toHaveBeenCalledTimes(1);
    // Prima del primo fotogramma la pastiglia ha ancora la larghezza di prima:
    // la misura nuova è sullo stile, la scala la riporta indietro.
    expect(glide.style.width).toBe("80px");
    expect(glide.style.transform).toBe("translate(4px, 2px) scale(0.75, 1)");

    // Avanza a fotogrammi: la pastiglia si muove, nessuna lettura del layout in più.
    driver.advance(32);
    expect(spyTrack).toHaveBeenCalledTimes(1);
    expect(spyB).toHaveBeenCalledTimes(1);
    expect(glide.style.transform).not.toBe("translate(4px, 2px)");

    driver.advance(600);
    expect(glide.style.transform).toBe("translate(68px, 2px)");
    expect(glide.style.width).toBe("80px");
    life.close();
  });

  it("con null o bersaglio staccato o nascosto spegne la pastiglia", () => {
    const driver = createManualDriver();
    setMotionDriver(driver);
    const { life, track, glide, a, b } = setup();
    const glider = createGlider(track, glide, { lifetime: life });

    glider.to(a);
    expect(glide.style.opacity).toBe("1");

    glider.to(null);
    expect(glide.style.opacity).toBe("0");

    b.hidden = true;
    glider.to(b);
    expect(glide.style.opacity).toBe("0");

    a.remove();
    glider.to(a);
    expect(glide.style.opacity).toBe("0");
    life.close();
  });

  it("col moto ridotto o instant salta subito senza fotogrammi", () => {
    const driver = createManualDriver();
    setMotionDriver(driver);
    const { life, track, glide, a, b } = setup();
    const glider = createGlider(track, glide, { lifetime: life });

    glider.to(a);
    glider.to(b, { instant: true });
    expect(glide.style.transform).toBe("translate(68px, 2px)");
    expect(glide.style.width).toBe("80px");

    setMotionPreference("reduced");
    glider.to(a);
    expect(glide.style.transform).toBe("translate(4px, 2px)");
    expect(glide.style.width).toBe("60px");
    life.close();
  });

  it("al ridimensionamento della finestra a metà moto riallinea subito", () => {
    const driver = createManualDriver();
    setMotionDriver(driver);
    const { life, track, glide, a, b } = setup();
    const glider = createGlider(track, glide, { lifetime: life });

    glider.to(a);
    glider.to(b);
    driver.advance(16);

    vi.spyOn(b, "getBoundingClientRect").mockReturnValue(box(90, 22, 100, 24));
    window.dispatchEvent(new Event("resize"));
    expect(glide.style.transform).toBe("translate(80px, 2px)");
    expect(glide.style.width).toBe("100px");
    life.close();
  });

  it("se il binario nasce nascosto, si posa appena ResizeObserver lo vede visibile", () => {
    const driver = createManualDriver();
    setMotionDriver(driver);
    const { life, track, glide, a } = setup();
    const callbacks: ResizeObserverCallback[] = [];
    const RealRO = globalThis.ResizeObserver;
    globalThis.ResizeObserver = class {
      constructor(cb: ResizeObserverCallback) { callbacks.push(cb); }
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
    try {
      track.hidden = true;
      const glider = createGlider(track, glide, { lifetime: life });
      glider.to(a, { instant: true });
      expect(glide.style.opacity).toBe("0");

      track.hidden = false;
      for (const cb of callbacks) cb([{ contentRect: { width: 200, height: 32 } } as ResizeObserverEntry], {} as ResizeObserver);
      expect(glide.style.opacity).toBe("1");
      expect(glide.style.transform).toBe("translate(4px, 2px)");
      expect(glide.style.width).toBe("60px");
      life.close();
    } finally {
      globalThis.ResizeObserver = RealRO;
    }
  });

  it("ripetere il bersaglio in volo, anche «instant», non tronca la corsa", () => {
    const driver = createManualDriver();
    setMotionDriver(driver);
    const { life, track, glide, a, b } = setup();
    const glider = createGlider(track, glide, { lifetime: life });

    glider.to(a);
    glider.to(b);
    driver.advance(16);
    const inVolo = glide.style.transform;
    expect(inVolo).not.toBe("translate(68px, 2px)");

    // La vista si riallinea allo stato e ripete il valore appena scelto.
    glider.to(b, { instant: true });
    expect(glide.style.transform).toBe(inVolo);

    driver.advance(600);
    expect(glide.style.transform).toBe("translate(68px, 2px)");
    life.close();
  });

  it("un binario con bordi e imbottitura non sembra ridimensionato a ogni avviso di ResizeObserver", () => {
    const driver = createManualDriver();
    setMotionDriver(driver);
    const { life, track, glide, a, b } = setup();
    Object.defineProperty(track, "offsetWidth", { configurable: true, get: () => 200 });
    Object.defineProperty(track, "offsetHeight", { configurable: true, get: () => 32 });
    const callbacks: ResizeObserverCallback[] = [];
    const RealRO = globalThis.ResizeObserver;
    globalThis.ResizeObserver = class {
      constructor(cb: ResizeObserverCallback) { callbacks.push(cb); }
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
    try {
      const glider = createGlider(track, glide, { lifetime: life });
      glider.to(a);
      glider.to(b);
      driver.advance(16);
      const inVolo = glide.style.transform;

      // Il contenuto è 4 px più stretto della scatola: non è un ridimensionamento.
      const entry = {
        contentRect: { width: 196, height: 28 },
        borderBoxSize: [{ inlineSize: 200, blockSize: 32 }],
      } as unknown as ResizeObserverEntry;
      for (const cb of callbacks) cb([entry], {} as ResizeObserver);
      expect(glide.style.transform).toBe(inVolo);
      life.close();
    } finally {
      globalThis.ResizeObserver = RealRO;
    }
  });
});
