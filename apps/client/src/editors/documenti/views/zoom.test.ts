// @vitest-environment happy-dom
// Lo zoom della carta (T28): l'adattamento al riquadro, la rotella e Ctrl+0,
// la carta di Scrittura che non va oltre il riquadro, il riquadro dello zoom
// con l'interruttore della carta adattata e gli adattamenti dati alla shell.
// Il moto è ridotto: la molla salta subito al bersaglio.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createManualDriver, setMotionDriver, setMotionPreference } from "../../../moto";
import type { DxStateValue } from "../context";
import { viewsFixture, type ViewsFixture } from "./context.test-data";
import { mountZoom } from "./zoom";

const U = 96 / 72;
/** Automatico in un riquadro largo 1000 px: la pagina A4 sta nella larghezza, sotto il 125%. */
const AUTO = (1000 - 40) / (595 * U);

let fx: ViewsFixture;
let dispose: () => void;
const zoom = (): number => fx.context.state.get().zoom;
const mount = (initial: Partial<DxStateValue> = {}): void => {
  fx = viewsFixture(initial);
  dispose = mountZoom(fx.context);
};

beforeAll(() => setMotionPreference("reduced"));
afterAll(() => setMotionPreference("system"));
beforeEach(() => mount());
afterEach(() => {
  dispose();
  fx.close();
  document.body.replaceChildren();
});

describe("lo zoom della carta", () => {
  it("parte da Automatico: la larghezza del riquadro, fino al 125%", () => {
    expect(zoom()).toBeCloseTo(AUTO, 5);
    fx.resize(3000, 800);
    expect(zoom()).toBeCloseTo(1.25, 5);
    fx.resize(500, 800);
    expect(zoom()).toBeCloseTo((500 - 40) / (595 * U), 5);
  });

  it("Ctrl e la rotella ingrandiscono e tolgono la pagina al browser; senza Ctrl la rotella scorre", () => {
    const plain = new WheelEvent("wheel", { deltaY: -100, cancelable: true });
    fx.scroller.dispatchEvent(plain);
    expect(plain.defaultPrevented).toBe(false);
    expect(zoom()).toBeCloseTo(AUTO, 5);
    // happy-dom non legge `ctrlKey` dall'init di `WheelEvent`.
    const ctrl = new WheelEvent("wheel", { deltaY: -100, cancelable: true });
    Object.defineProperty(ctrl, "ctrlKey", { value: true });
    fx.scroller.dispatchEvent(ctrl);
    expect(zoom()).toBeCloseTo(AUTO * Math.exp(0.16), 5);
    expect(ctrl.defaultPrevented).toBe(true);
  });

  it("Ctrl+0 torna al 100%, e lo zoom scelto a mano non segue più il riquadro", () => {
    const reset = new KeyboardEvent("keydown", { key: "0", ctrlKey: true, bubbles: true, cancelable: true });
    fx.chrome.dispatchEvent(reset);
    expect(reset.defaultPrevented).toBe(true);
    expect(zoom()).toBe(1);
    fx.resize(500, 800);
    expect(zoom()).toBe(1);
  });

  it("in Scrittura la carta segue lo zoom del testo, ma non va oltre il riquadro", () => {
    fx.context.state.set({ mode: "scrittura" });
    expect(zoom()).toBe(1);
    fx.resize(500, 800);
    expect(zoom()).toBeCloseTo((500 - 40) / (595 * U), 5);
    fx.context.state.set({ mode: "pagina" });
    expect(zoom()).toBeCloseTo((500 - 40) / (595 * U), 5);
  });
});

describe("lo scorrimento quando la carta cambia scala", () => {
  /** L'altezza del contenuto segue la scala, come nel riquadro vero. */
  const tall = (): void => {
    Object.defineProperty(fx.scroller, "scrollHeight", { configurable: true, get: () => 1698 * U * zoom() });
  };
  /** Il punto del documento a metà del riquadro, da 0 a 1. */
  const middle = (height = 800): number => (fx.scroller.scrollTop + height / 2) / fx.scroller.scrollHeight;

  it("all'apertura, con le pagine misurate, la carta parte dalla cima", () => {
    dispose();
    fx.close();
    fx = viewsFixture();
    tall();
    fx.resize(3000, 800);
    dispose = mountZoom(fx.context);
    expect(zoom()).toBeCloseTo(1.25, 5);
    expect(fx.scroller.scrollTop).toBe(0);
  });

  it("in cima, un riquadro che cambia misura resta in cima", () => {
    tall();
    for (const width of [3000, 500, 1000]) {
      fx.resize(width, 800);
      expect(fx.scroller.scrollTop, `largo ${width}`).toBe(0);
    }
  });

  it("già scorsa, un riquadro che cambia misura tiene fermo il punto a metà", () => {
    tall();
    fx.scroller.scrollTop = 700;
    const before = middle();
    fx.resize(700, 800);
    expect(middle()).toBeCloseTo(before, 5);
  });

  it("lo zoom chiesto tiene fermo il punto a metà anche dalla cima", () => {
    tall();
    const before = middle();
    const wheel = new WheelEvent("wheel", { deltaY: -100, cancelable: true });
    Object.defineProperty(wheel, "ctrlKey", { value: true });
    fx.scroller.dispatchEvent(wheel);
    expect(middle()).toBeCloseTo(before, 5);
    expect(fx.scroller.scrollTop).toBeGreaterThan(0);
  });
});

describe("la molla dello zoom", () => {
  afterEach(() => {
    setMotionDriver(null);
    setMotionPreference("reduced");
  });

  it("col moto pieno i gradini corrono con la molla, senza salti né rimbalzi oltre la meta", () => {
    setMotionPreference("system");
    const driver = createManualDriver();
    setMotionDriver(driver);
    fx.chrome.dispatchEvent(new KeyboardEvent("keydown", { key: "0", ctrlKey: true, bubbles: true, cancelable: true }));
    const seen: number[] = [];
    for (let t = 0; t < 40; t++) {
      driver.advance(1000 / 60);
      seen.push(zoom());
    }
    expect(seen[0]).toBeLessThan(AUTO);
    expect(seen[0]).toBeGreaterThan(1);
    expect(seen[seen.length - 1]).toBeCloseTo(1, 3);
    // La molla `snap` arriva senza scendere sotto il 100%.
    expect(Math.min(...seen)).toBeGreaterThan(1 - 0.02);
  });
});

describe("il numero che si legge", () => {
  const said = (): number => fx.context.state.get().zoomShown;

  it("in Pagina è la scala della carta, in Scrittura lo zoom del testo", () => {
    expect(said()).toBeCloseTo(AUTO, 5);
    fx.context.state.set({ mode: "scrittura" });
    expect(said()).toBe(1);
    fx.context.state.set({ mode: "pagina" });
    expect(said()).toBeCloseTo(AUTO, 5);
  });

  it("in Scrittura un riquadro stretto stringe la carta, non il numero scelto", () => {
    fx.context.state.set({ mode: "scrittura" });
    fx.resize(300, 800);
    expect(zoom()).toBeLessThan(0.5);
    expect(said()).toBe(1);
  });
});

describe("il riquadro dello zoom", () => {
  const open = (): void => {
    const anchor = document.createElement("button");
    document.body.append(anchor);
    fx.context.bus.emit("zoom:open", { anchor });
  };

  it("in Pagina ha gli adattamenti, e Pagina intera fa stare tutta la pagina", () => {
    open();
    const fits = [...document.querySelectorAll<HTMLButtonElement>(".pdv-zf")].map((b) => b.dataset.zm);
    expect(fits).toEqual(["auto", "width", "page"]);
    document.querySelector<HTMLButtonElement>('.pdv-zf[data-zm="page"]')!.click();
    expect(zoom()).toBeCloseTo((800 - 40) / (842 * U), 5);
  });

  it("l'interruttore della carta adattata chiede l'aspetto alla shell, e dice quello in vigore", () => {
    open();
    const toggle = document.querySelector<HTMLButtonElement>("[data-adapt]")!;
    expect(toggle.getAttribute("role")).toBe("switch");
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    toggle.click();
    expect(fx.requestLook).toHaveBeenLastCalledWith("adattato");
    fx.context.state.set({ look: "adattato" });
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    toggle.click();
    expect(fx.requestLook).toHaveBeenLastCalledWith("file");
  });

  it("in Scrittura non ha né adattamenti né la carta adattata: la carta è già del tema", () => {
    fx.context.state.set({ mode: "scrittura" });
    open();
    expect(document.querySelector(".pdv-zf")).toBeNull();
    expect(document.querySelector("[data-adapt]")).toBeNull();
  });
});

describe("gli adattamenti per la shell", () => {
  it("ci sono solo in Pagina", () => {
    const fit = fx.offers.paperFit()!;
    expect(fit.offers()).toEqual(["width", "page"]);
    fx.context.state.set({ mode: "lettura" });
    expect(fit.offers()).toEqual([]);
  });

  it("li sceglie e li toglie, e avvisa chi ascolta", () => {
    const fit = fx.offers.paperFit()!;
    let told = 0;
    fit.subscribe(() => told++);
    fit.set("width");
    expect(fit.current()).toBe("width");
    expect(zoom()).toBeCloseTo((1000 - 40) / (595 * U), 5);
    fit.set(null);
    expect(fit.current()).toBeNull();
    expect(zoom()).toBe(1);
    expect(told).toBeGreaterThan(0);
  });
});
