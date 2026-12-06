// @vitest-environment happy-dom
//
// Il kit del sollevamento (`piano/cornice-margine`, T2): soglia 4 px, Esc,
// spostamento fra colonne, dropOn su bersaglio e edgeDrag con guide (7 px / Alt).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { edgeDrag, gripEyes, LIFT, liftDrag, liftStep, type EdgeSnapCandidate } from "./lift";

function setRect(el: HTMLElement, r: { left: number; top: number; width: number; height: number }): void {
  el.getBoundingClientRect = () =>
    ({
      left: r.left,
      top: r.top,
      right: r.left + r.width,
      bottom: r.top + r.height,
      width: r.width,
      height: r.height,
      x: r.left,
      y: r.top,
      toJSON: () => ({}),
    }) as DOMRect;
  Object.defineProperty(el, "offsetTop", { configurable: true, value: r.top });
  Object.defineProperty(el, "offsetLeft", { configurable: true, value: r.left });
  Object.defineProperty(el, "offsetHeight", { configurable: true, value: r.height });
}

function pe(type: string, opts: { clientX?: number; clientY?: number; button?: number; altKey?: boolean } = {}): PointerEvent {
  return new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: opts.clientX ?? 0,
    clientY: opts.clientY ?? 0,
    button: opts.button ?? 0,
    altKey: opts.altKey ?? false,
  });
}

beforeEach(() => {
  document.body.innerHTML = '<div id="app"></div>';
  setRect(document.getElementById("app")!, { left: 0, top: 0, width: 1000, height: 800 });
});

afterEach(() => {
  document.body.innerHTML = "";
});

describe("ui/lift (T2)", () => {
  it("sotto 4 px è un clic, non un trascinamento", () => {
    const app = document.getElementById("app")!;
    const box = document.createElement("div");
    const a = document.createElement("div");
    box.append(a);
    app.append(box);
    setRect(box, { left: 0, top: 0, width: 260, height: 600 });
    setRect(a, { left: 0, top: 0, width: 260, height: 80 });

    const onClick = vi.fn();
    const onDrop = vi.fn();
    liftDrag(pe("pointerdown", { clientX: 50, clientY: 20 }), {
      item: a,
      box,
      items: () => [a],
      click: onClick,
      drop: onDrop,
    });
    window.dispatchEvent(pe("pointermove", { clientX: 52, clientY: 21 }));
    window.dispatchEvent(pe("pointerup", { clientX: 52, clientY: 21 }));

    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onDrop).not.toHaveBeenCalled();
    expect(app.querySelector(".fub-lift")).toBeNull();
  });

  it("sposta un elemento nella lista e chiama drop con il nuovo indice; Esc annulla", () => {
    const app = document.getElementById("app")!;
    const box = document.createElement("div");
    const a = document.createElement("div");
    const b = document.createElement("div");
    box.append(a, b);
    app.append(box);
    setRect(box, { left: 0, top: 0, width: 260, height: 600 });
    setRect(a, { left: 0, top: 0, width: 260, height: 80 });
    setRect(b, { left: 0, top: 90, width: 260, height: 80 });

    // Esc annulla senza chiamare drop
    const dropCancel = vi.fn();
    liftDrag(pe("pointerdown", { clientX: 50, clientY: 20 }), {
      item: a,
      box,
      items: () => [a, b],
      drop: dropCancel,
    });
    window.dispatchEvent(pe("pointermove", { clientX: 50, clientY: 160 }));
    expect(app.dataset.lifting).toBe("");
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    expect(dropCancel).not.toHaveBeenCalled();
    expect(app.dataset.lifting).toBeUndefined();

    // Rilascio valido sposta a indice 1
    const dropOk = vi.fn();
    liftDrag(pe("pointerdown", { clientX: 50, clientY: 20 }), {
      item: a,
      box,
      items: () => [a, b],
      drop: dropOk,
    });
    window.dispatchEvent(pe("pointermove", { clientX: 50, clientY: 160 }));
    window.dispatchEvent(pe("pointerup", { clientX: 50, clientY: 160 }));
    expect(dropOk).toHaveBeenCalledWith(1, 0);
  });

  it("fuori dalle colonne su un bersaglio chiama dropOn", () => {
    const app = document.getElementById("app")!;
    const box = document.createElement("div");
    const a = document.createElement("div");
    const tab = document.createElement("button");
    box.append(a);
    app.append(box, tab);
    setRect(box, { left: 700, top: 60, width: 260, height: 600 });
    setRect(a, { left: 700, top: 60, width: 260, height: 80 });
    setRect(tab, { left: 700, top: 10, width: 80, height: 32 });

    const dropOn = vi.fn();
    liftDrag(pe("pointerdown", { clientX: 750, clientY: 80 }), {
      item: a,
      box,
      items: () => [a],
      targets: () => [{ el: tab, say: "Scheda 2" }],
      dropOn,
    });
    window.dispatchEvent(pe("pointermove", { clientX: 720, clientY: 20 }));
    expect(tab.classList.contains("drop")).toBe(true);
    window.dispatchEvent(pe("pointerup", { clientX: 720, clientY: 20 }));
    expect(dropOn).toHaveBeenCalledWith(tab);
    expect(tab.classList.contains("drop")).toBe(false);
  });

  it("edgeDrag incastra entro 7 px sulle guide e le ignora con Alt", () => {
    const app = document.getElementById("app")!;
    const box = document.createElement("div");
    app.append(box);
    setRect(box, { left: 0, top: 0, width: 260, height: 150 });

    const cands: EdgeSnapCandidate[] = [{ h: 200, say: "Metà", mode: "half" }];
    const applied: number[] = [];
    const done = vi.fn();

    edgeDrag(pe("pointerdown", { clientY: 150 }), {
      el: box,
      min: 80,
      cands,
      apply: (h) => applied.push(h),
      guide: () => {},
      done,
    });
    // 150 + 46 = 196 → entro 7 px da 200 → incastra a 200
    window.dispatchEvent(pe("pointermove", { clientY: 196 }));
    expect(applied[applied.length - 1]).toBe(200);
    // Con Alt → ignora la guida → resta 196
    window.dispatchEvent(pe("pointermove", { clientY: 196, altKey: true }));
    expect(applied[applied.length - 1]).toBe(196);
    window.dispatchEvent(pe("pointerup", { clientY: 196, altKey: true }));
    expect(done).toHaveBeenCalledWith(196, null);
    expect(box.dataset.sizing).toBeUndefined();
    expect(app.dataset.resizing).toBeUndefined();
  });

  it("esporta LIFT, liftStep e gripEyes", () => {
    expect(LIFT.H).toBe(104);
    const svg = gripEyes();
    expect(svg.classList.contains("grip-eyes")).toBe(true);
    expect(svg.querySelector(".open")).not.toBeNull();
    expect(svg.querySelector(".held")).not.toBeNull();
    let ran = false;
    liftStep([], () => {
      ran = true;
    });
    expect(ran).toBe(true);
  });
});
