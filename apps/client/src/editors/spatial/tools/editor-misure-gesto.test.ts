// @vitest-environment happy-dom
// Le misure accanto al puntatore mentre si sposta o si disegna una forma.
import { afterEach, describe, expect, it, vi } from "vitest";
import { MOUSE, banco, mount, pointer, size, surface } from "./editor-test-support";

/// Le scritte che la sovrapposizione ha scritto nell'ultimo fotogramma.
function recording(): { readonly frame: () => void; readonly texts: () => string[] } {
  const calls: Array<readonly [string, ...unknown[]]> = [];
  const context = new Proxy({} as Record<string | symbol, unknown>, {
    get: (target, name) => {
      if (name in target) return target[name];
      if (name === "measureText") return () => ({ width: 10 });
      return (...args: unknown[]) => void calls.push([String(name), ...args]);
    },
    set: (target, name, value) => {
      target[name] = value;
      return true;
    },
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as never);
  const frames: FrameRequestCallback[] = [];
  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((callback) => frames.push(callback));
  const last = (): Array<readonly [string, ...unknown[]]> => calls.slice(calls.map(([name]) => name).lastIndexOf("clearRect"));
  return {
    frame: () => {
      for (const callback of frames.splice(0)) callback(0);
    },
    texts: () => last().filter(([name]) => name === "fillText").map(([, text]) => String(text)),
  };
}

const press = (x: number, y: number, init: PointerEventInit = {}): void => {
  surface().dispatchEvent(pointer("pointerdown", { ...MOUSE, button: 0, buttons: 1, pressure: 0.5, clientX: x, clientY: y, timeStamp: (banco.clock += 8), ...init }));
};
const move = (x: number, y: number, init: PointerEventInit = {}): void => {
  surface().dispatchEvent(pointer("pointermove", { ...MOUSE, button: -1, buttons: 1, pressure: 0.5, clientX: x, clientY: y, timeStamp: (banco.clock += 8), ...init }));
};
const lift = (x: number, y: number): void => {
  surface().dispatchEvent(pointer("pointerup", { ...MOUSE, button: 0, buttons: 0, pressure: 0, clientX: x, clientY: y, timeStamp: (banco.clock += 8) }));
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("le misure accanto al gesto (svxMeasShape, svxSnapMove del simulatore)", () => {
  it("disegnando un rettangolo dice larghezza × altezza, e a fine gesto la misura sparisce", () => {
    const shot = recording();
    mount();
    size(200, 100);
    banco.editor.setTool("rect");
    press(10, 10);
    move(25, 20);
    move(40, 30);
    shot.frame();
    expect(shot.texts()).toEqual(["30 × 20"]);
    lift(40, 30);
    shot.frame();
    expect(shot.texts()).not.toContain("30 × 20");
  });

  it("disegnando una linea dice la lunghezza e l'angolo, contato da destra in senso antiorario", () => {
    const shot = recording();
    mount();
    size(200, 100);
    banco.editor.setTool("line");
    press(10, 50);
    move(20, 40);
    move(40, 20);
    shot.frame();
    expect(shot.texts()).toEqual(["42,4 · 45°"]);
    move(10, 80);
    shot.frame();
    expect(shot.texts()).toEqual(["30 · 270°"]);
    lift(10, 80);
  });

  it("spostando dice dove arriva l'angolo in alto a sinistra, e lasciato torna la misura della cornice", () => {
    const shot = recording();
    mount();
    size(200, 100);
    banco.editor.setTool("select");
    press(60, 70);
    move(70, 70);
    move(80, 75);
    shot.frame();
    // Il rettangolo va da 59 a 81 col suo contorno, spostato di (20, 5).
    expect(shot.texts()).toEqual(["X 79 · Y 64"]);
    lift(80, 75);
    shot.frame();
    expect(shot.texts()).toEqual(["22 × 22"]);
  });
});
