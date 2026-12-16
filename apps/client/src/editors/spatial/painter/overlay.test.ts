// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { openLifetime } from "../../../ui/lifetime";
import { IDENTITY } from "../scene/matrix";
import { createOverlay, OVERLAY_STYLE } from "./overlay";

interface Call {
  readonly op: string;
  readonly strokeStyle?: string;
  readonly fillStyle?: string;
  readonly lineWidth?: number;
  readonly dash?: readonly number[];
  readonly args?: readonly unknown[];
  readonly alpha?: number;
}

function fakeContext() {
  const calls: Call[] = [];
  let strokeStyle = "";
  let fillStyle = "";
  let lineWidth = 1;
  let dash: number[] = [];
  let font = "";
  const ctx = {
    get strokeStyle() { return strokeStyle; },
    set strokeStyle(v: string) { strokeStyle = v; },
    get fillStyle() { return fillStyle; },
    set fillStyle(v: string) { fillStyle = v; },
    get lineWidth() { return lineWidth; },
    set lineWidth(v: number) { lineWidth = v; },
    get font() { return font; },
    set font(v: string) { font = v; },
    globalAlpha: 1,
    textAlign: "center",
    textBaseline: "middle",
    setTransform() {},
    clearRect() {},
    save() {},
    restore() {},
    translate() {},
    rotate() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    bezierCurveTo() {},
    rect(...args: unknown[]) { calls.push({ op: "rect", args }); },
    roundRect(...args: unknown[]) { calls.push({ op: "roundRect", args }); },
    arc(...args: unknown[]) { calls.push({ op: "arc", args }); },
    ellipse() {},
    setLineDash(d: number[]) { dash = [...d]; },
    stroke() { calls.push({ op: "stroke", strokeStyle, lineWidth, dash: [...dash], alpha: (this as { globalAlpha: number }).globalAlpha }); },
    fill() { calls.push({ op: "fill", fillStyle }); },
    fillRect(...args: unknown[]) { calls.push({ op: "fillRect", fillStyle, args }); },
    strokeRect(...args: unknown[]) { calls.push({ op: "strokeRect", strokeStyle, lineWidth, args }); },
    fillText(...args: unknown[]) { calls.push({ op: "fillText", fillStyle, args }); },
    measureText: (t: string) => ({ width: t.length * 7 }),
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}

afterEach(() => {
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("la sovrapposizione nella cornice (Piano 8 T7)", () => {
  it("disegna box, lazo, maniglie, rotore, punti, guide sensibili e misure coi valori del prototipo", () => {
    const { ctx, calls } = fakeContext();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx);
    const host = document.createElement("div");
    Object.defineProperty(host, "clientWidth", { value: 400 });
    Object.defineProperty(host, "clientHeight", { value: 300 });
    host.style.setProperty("--accent", "#1d4f91");
    host.style.setProperty("--sheet", "#ffffff");
    host.style.setProperty("--sel", "rgb(29 79 145 / 10%)");
    host.style.setProperty("--draw-smart-guide", "#e2366f");
    host.style.setProperty("--text", "#1d1d1b");
    host.style.setProperty("--font-mono", "IBM Plex Mono");
    document.body.append(host);

    const life = openLifetime();
    const overlay = createOverlay(host, life);
    const canvas = host.querySelector<HTMLCanvasElement>("canvas")!;
    canvas.style.setProperty("--accent", "#1d4f91");
    canvas.style.setProperty("--sheet", "#ffffff");
    canvas.style.setProperty("--sel", "rgb(29 79 145 / 10%)");
    canvas.style.setProperty("--draw-smart-guide", "#e2366f");
    canvas.style.setProperty("--text", "#1d1d1b");
    canvas.style.setProperty("--font-mono", "IBM Plex Mono");
    overlay.setHandles([
      { kind: "box", x: 10, y: 10, width: 50, height: 40, matrix: IDENTITY },
      { kind: "lasso", points: [[0, 0], [40, 0], [40, 30], [0, 30]] },
      { kind: "grip", x: 10, y: 10 },
      { kind: "rotor", x: 35, y: -14, stem: [35, 10] },
      { kind: "anchor", x: 20, y: 20, filled: true },
      { kind: "control", x: 30, y: 20 },
      { kind: "guide", from: [0, 20], to: [100, 20], dashed: false },
      { kind: "label", x: 50, y: 50, text: "50 × 40" },
    ]);
    overlay.flush();

    const strokes = calls.filter((c) => c.op === "stroke");
    // Box: 1.5 px accento pieno
    expect(strokes[0]).toMatchObject({ strokeStyle: "#1d4f91", lineWidth: OVERLAY_STYLE.boxWidth, dash: [] });
    // Lasso: 1 px tratteggio [3, 3] con riempimento --sel
    expect(strokes[1]).toMatchObject({ strokeStyle: "#1d4f91", lineWidth: OVERLAY_STYLE.lassoWidth, dash: [3, 3] });
    expect(calls.some((c) => c.op === "fill" && c.fillStyle === "rgb(29 79 145 / 10%)")).toBe(true);
    // Guida sensibile non tratteggiata: --draw-smart-guide
    expect(strokes.some((s) => s.strokeStyle === "#e2366f" && s.lineWidth === 1)).toBe(true);
    // Maniglia 9x9 con raggio 2
    expect(calls.some((c) => c.op === "roundRect" && c.args?.[2] === 9 && c.args?.[3] === 9 && c.args?.[4] === 2)).toBe(true);
    // Misura: fondo --text, scritta --sheet
    expect(calls.some((c) => c.op === "fill" && c.fillStyle === "#1d1d1b")).toBe(true);
    expect(calls.some((c) => c.op === "fillText" && c.fillStyle === "#ffffff" && c.args?.[0] === "50 × 40")).toBe(true);

    life.close();
  });

  it("un punto morbido è un cerchio; il gambo della maniglia e l'elastico tratteggiato stanno al 0,8", () => {
    const { ctx, calls } = fakeContext();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx);
    const host = document.createElement("div");
    Object.defineProperty(host, "clientWidth", { value: 400 });
    Object.defineProperty(host, "clientHeight", { value: 300 });
    document.body.append(host);
    const life = openLifetime();
    const overlay = createOverlay(host, life);
    const canvas = host.querySelector<HTMLCanvasElement>("canvas")!;
    canvas.style.setProperty("--accent", "#1d4f91");
    canvas.style.setProperty("--draw-smart-guide", "#e2366f");
    overlay.setHandles([
      { kind: "anchor", x: 20, y: 20, filled: false, smooth: true },
      { kind: "anchor", x: 60, y: 20, filled: false },
      { kind: "stem", from: [20, 20], to: [40, 20] },
      { kind: "guide", from: [0, 50], to: [100, 50], dashed: true },
    ]);
    overlay.flush();
    // Il morbido: un cerchio mezzo pixel più largo del quadrato di 7 px.
    expect(calls.some((c) => c.op === "arc" && c.args?.[2] === 4)).toBe(true);
    // Quello d'angolo resta il quadrato arrotondato.
    expect(calls.filter((c) => c.op === "roundRect" && c.args?.[2] === 7).length).toBe(1);
    const strokes = calls.filter((c) => c.op === "stroke");
    // Gambo: accento 1 px pieno al 0,8, mai il rosa delle guide.
    expect(strokes.some((c) => c.strokeStyle === "#1d4f91" && c.dash?.length === 0 && c.alpha === 0.8)).toBe(true);
    expect(strokes.some((c) => c.strokeStyle === "#e2366f")).toBe(false);
    // Elastico: tratteggio [4, 3] al 0,8; poi l'opacità torna piena.
    expect(strokes.some((c) => c.dash?.join() === "4,3" && c.alpha === 0.8)).toBe(true);
    expect(ctx.globalAlpha).toBe(1);
    life.close();
  });

  it("la misura accanto al puntatore sta 14 px a destra e 18 sotto, e a 4 px dai bordi della vista", () => {
    const { ctx, calls } = fakeContext();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx);
    const host = document.createElement("div");
    Object.defineProperty(host, "clientWidth", { value: 400 });
    Object.defineProperty(host, "clientHeight", { value: 300 });
    document.body.append(host);
    const life = openLifetime();
    const overlay = createOverlay(host, life);
    overlay.setHandles([
      { kind: "label", x: 100, y: 50, text: "X 10 · Y 20", pointer: true },
      { kind: "label", x: 390, y: 295, text: "X 10 · Y 20", pointer: true },
    ]);
    overlay.flush();

    // 11 caratteri da 7 px più 7 px per lato; una riga da 11,5 px × 1,35 più 3 px sopra e sotto.
    const boxes = calls.filter((c) => c.op === "roundRect").map((c) => c.args!.slice(0, 4));
    expect(boxes).toEqual([
      [114, 68, 91, 22],
      [400 - 91 - 4, 300 - 22 - 4, 91, 22],
    ]);
    life.close();
  });

  it("le misure scritte prima che arrivi il carattere della cornice si ridisegnano quando arriva, una volta", async () => {
    const { ctx, calls } = fakeContext();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx);
    let arrive = (): void => {};
    const loaded = new Set<string>();
    const fonts = {
      check: vi.fn((font: string) => loaded.has(font)),
      load: vi.fn((font: string) => new Promise<void>((resolve) => (arrive = () => { loaded.add(font); resolve(); }))),
    };
    Object.defineProperty(document, "fonts", { value: fonts, configurable: true });
    const frames = vi.spyOn(window, "requestAnimationFrame");
    try {
      const host = document.createElement("div");
      Object.defineProperty(host, "clientWidth", { value: 300 });
      Object.defineProperty(host, "clientHeight", { value: 200 });
      document.body.append(host);
      const life = openLifetime();
      const overlay = createOverlay(host, life);
      // Il taglio della cornice non c'è: lo si chiede al primo disegno, prima di ogni scritta…
      overlay.flush();
      expect(fonts.load).toHaveBeenCalledTimes(1);
      // …e una volta sola, anche se si ridisegna con una scritta.
      overlay.setHandles([{ kind: "label", x: 40, y: 40, text: "148,6 × 74,1" }]);
      overlay.flush();
      overlay.flush();
      expect(fonts.load).toHaveBeenCalledTimes(1);
      expect(fonts.load.mock.calls[0]![0]).toMatch(/^500 11\.5px /);
      const before = frames.mock.calls.length;
      // Arriva: la cornice chiede un disegno nuovo, che scrive col carattere vero.
      arrive();
      await Promise.resolve();
      await Promise.resolve();
      expect(frames.mock.calls.length).toBe(before + 1);
      overlay.flush();
      expect(calls.filter((c) => c.op === "fillText")).toHaveLength(3);
      expect(fonts.load).toHaveBeenCalledTimes(1);
      life.close();
    } finally {
      delete (document as { fonts?: unknown }).fonts;
    }
  });

  it("col carattere della cornice già caricato non lo chiede e non ridisegna", () => {
    const { ctx } = fakeContext();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx);
    const fonts = { check: vi.fn(() => true), load: vi.fn(() => Promise.resolve()) };
    Object.defineProperty(document, "fonts", { value: fonts, configurable: true });
    try {
      const host = document.createElement("div");
      document.body.append(host);
      const life = openLifetime();
      const overlay = createOverlay(host, life);
      overlay.setHandles([{ kind: "label", x: 40, y: 40, text: "80" }]);
      overlay.flush();
      expect(fonts.check).toHaveBeenCalledTimes(1);
      expect(fonts.load).not.toHaveBeenCalled();
      life.close();
    } finally {
      delete (document as { fonts?: unknown }).fonts;
    }
  });

  it("in forced-colors usa Highlight, Canvas e HighlightText", () => {
    const { ctx, calls } = fakeContext();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx);
    vi.spyOn(window, "matchMedia").mockImplementation((query: string) => ({
      matches: query === "(forced-colors: active)",
      media: query,
      onchange: null,
      addListener() {},
      removeListener() {},
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent: () => false,
    }) as MediaQueryList);

    const host = document.createElement("div");
    Object.defineProperty(host, "clientWidth", { value: 300 });
    Object.defineProperty(host, "clientHeight", { value: 200 });
    document.body.append(host);
    const life = openLifetime();
    const overlay = createOverlay(host, life);
    overlay.setHandles([
      { kind: "guide", from: [0, 10], to: [80, 10], dashed: false },
      { kind: "label", x: 40, y: 40, text: "80" },
    ]);
    overlay.flush();

    expect(calls.some((c) => c.op === "stroke" && c.strokeStyle === "Highlight")).toBe(true);
    expect(calls.some((c) => c.op === "fillText" && c.fillStyle === "HighlightText")).toBe(true);
    life.close();
  });

  it("con l'osservatore non legge lo stile nel fotogramma: rilegge i colori dopo, e se il tema è cambiato ridisegna (issue #576)", () => {
    vi.useFakeTimers();
    const { ctx, calls } = fakeContext();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx);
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
    const host = document.createElement("div");
    Object.defineProperty(host, "clientWidth", { value: 300 });
    Object.defineProperty(host, "clientHeight", { value: 200 });
    document.body.append(host);
    const life = openLifetime();
    const overlay = createOverlay(host, life);
    const canvas = host.querySelector<HTMLCanvasElement>("canvas")!;
    canvas.style.setProperty("--accent", "#1d4f91");
    notify();
    overlay.setHandles([{ kind: "box", x: 10, y: 10, width: 50, height: 40, matrix: IDENTITY }]);
    overlay.flush();
    const lastStroke = () => calls.filter((c) => c.op === "stroke").pop()?.strokeStyle;
    expect(lastStroke()).toBe("#1d4f91");

    // Il tema cambia: il disegno dopo usa ancora i colori di prima, senza
    // leggere lo stile…
    canvas.style.setProperty("--accent", "#e2366f");
    const reads = vi.spyOn(window, "getComputedStyle");
    overlay.flush();
    expect(reads).not.toHaveBeenCalled();
    expect(lastStroke()).toBe("#1d4f91");
    // …e dopo il fotogramma li rilegge e chiede un disegno nuovo.
    vi.runOnlyPendingTimers();
    expect(reads).toHaveBeenCalled();
    overlay.flush();
    expect(lastStroke()).toBe("#e2366f");

    life.close();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
});
