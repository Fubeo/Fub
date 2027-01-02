// @vitest-environment happy-dom
//
// Il kit del sollevamento (`piano/cornice-margine`, T2): soglia 4 px, Esc,
// spostamento fra colonne, dropOn su bersaglio e edgeDrag con guide (7 px / Alt).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openLifetime, type Lifetime } from "./lifetime";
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

function pe(
  type: string,
  opts: { clientX?: number; clientY?: number; button?: number; altKey?: boolean; pointerId?: number } = {},
): PointerEvent {
  return new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: opts.clientX ?? 0,
    clientY: opts.clientY ?? 0,
    button: opts.button ?? 0,
    altKey: opts.altKey ?? false,
    pointerId: opts.pointerId ?? 1,
  });
}

let life: Lifetime;

beforeEach(() => {
  life = openLifetime();
  document.body.innerHTML = '<div id="app"></div>';
  setRect(document.getElementById("app")!, { left: 0, top: 0, width: 1000, height: 800 });
});

afterEach(() => {
  life.close();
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
      lifetime: life,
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
      lifetime: life,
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
      lifetime: life,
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
      lifetime: life,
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
      cancel: () => {},
      lifetime: life,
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

  function setupTwoItems(): { app: HTMLElement; box: HTMLElement; a: HTMLElement; b: HTMLElement } {
    const app = document.getElementById("app")!;
    const box = document.createElement("div");
    const a = document.createElement("div");
    const b = document.createElement("div");
    box.append(a, b);
    app.append(box);
    setRect(box, { left: 0, top: 0, width: 260, height: 600 });
    setRect(a, { left: 0, top: 0, width: 260, height: 80 });
    setRect(b, { left: 0, top: 90, width: 260, height: 80 });
    return { app, box, a, b };
  }

  it("chiudere la vita durante un sollevamento pulisce il DOM e consente un nuovo gesto", () => {
    const { app, box, a, b } = setupTwoItems();
    const firstLife = openLifetime();
    const dropFirst = vi.fn();

    liftDrag(pe("pointerdown", { clientX: 50, clientY: 20, pointerId: 1 }), {
      item: a,
      box,
      items: () => [a, b],
      drop: dropFirst,
      lifetime: firstLife,
    });
    window.dispatchEvent(pe("pointermove", { clientX: 50, clientY: 160, pointerId: 1 }));
    expect(app.querySelector(".fub-lifted")).toBe(a);
    expect(app.querySelector(".fub-slot")).not.toBeNull();
    expect(app.querySelector(".fub-lift")).not.toBeNull();

    firstLife.close();
    expect(app.querySelector(".fub-lifted")).toBeNull();
    expect(app.querySelector(".fub-slot")).toBeNull();
    expect(app.querySelector(".fub-lift")).toBeNull();
    expect(app.dataset.lifting).toBeUndefined();
    expect(dropFirst).not.toHaveBeenCalled();

    // Un rilascio rimasto indietro non scrive niente; un nuovo liftDrag funziona.
    window.dispatchEvent(pe("pointerup", { clientX: 50, clientY: 160, pointerId: 1 }));
    expect(dropFirst).not.toHaveBeenCalled();

    const dropNext = vi.fn();
    liftDrag(pe("pointerdown", { clientX: 50, clientY: 20, pointerId: 1 }), {
      item: a,
      box,
      items: () => [a, b],
      drop: dropNext,
      lifetime: life,
    });
    window.dispatchEvent(pe("pointermove", { clientX: 50, clientY: 160, pointerId: 1 }));
    window.dispatchEvent(pe("pointerup", { clientX: 50, clientY: 160, pointerId: 1 }));
    expect(dropNext).toHaveBeenCalledTimes(1);
    expect(dropNext).toHaveBeenCalledWith(1, 0);
  });

  it("blur e pointercancel annullano il sollevamento in corso e sbloccano il gesto successivo", () => {
    for (const trigger of ["blur", "pointercancel"] as const) {
      document.body.innerHTML = '<div id="app"></div>';
      setRect(document.getElementById("app")!, { left: 0, top: 0, width: 1000, height: 800 });
      const { app, box, a, b } = setupTwoItems();
      const dropCancelled = vi.fn();
      const clickCancelled = vi.fn();

      // Prima dei 4 px: annullare non chiama click.
      liftDrag(pe("pointerdown", { clientX: 50, clientY: 20, pointerId: 1 }), {
        item: a,
        box,
        items: () => [a, b],
        click: clickCancelled,
        drop: dropCancelled,
        lifetime: life,
      });
      if (trigger === "blur") window.dispatchEvent(new Event("blur"));
      else window.dispatchEvent(pe("pointercancel", { pointerId: 1 }));
      window.dispatchEvent(pe("pointerup", { clientX: 50, clientY: 20, pointerId: 1 }));
      expect(clickCancelled).not.toHaveBeenCalled();

      // Sollevamento avviato, poi annullato.
      liftDrag(pe("pointerdown", { clientX: 50, clientY: 20, pointerId: 1 }), {
        item: a,
        box,
        items: () => [a, b],
        drop: dropCancelled,
        lifetime: life,
      });
      window.dispatchEvent(pe("pointermove", { clientX: 50, clientY: 160, pointerId: 1 }));
      if (trigger === "blur") window.dispatchEvent(new Event("blur"));
      else window.dispatchEvent(pe("pointercancel", { pointerId: 1 }));

      expect(app.querySelector(".fub-lifted")).toBeNull();
      expect(app.querySelector(".fub-slot")).toBeNull();
      expect(app.querySelector(".fub-lift")).toBeNull();
      expect(app.dataset.lifting).toBeUndefined();
      expect(dropCancelled).not.toHaveBeenCalled();

      const dropNext = vi.fn();
      liftDrag(pe("pointerdown", { clientX: 50, clientY: 20, pointerId: 1 }), {
        item: a,
        box,
        items: () => [a, b],
        drop: dropNext,
        lifetime: life,
      });
      window.dispatchEvent(pe("pointermove", { clientX: 50, clientY: 160, pointerId: 1 }));
      window.dispatchEvent(pe("pointerup", { clientX: 50, clientY: 160, pointerId: 1 }));
      expect(dropNext).toHaveBeenCalledTimes(1);
      expect(dropNext).toHaveBeenCalledWith(1, 0);
    }
  });

  it("liftDrag ignora pointermove, pointerup e pointercancel di un altro puntatore", () => {
    const { app, box, a, b } = setupTwoItems();
    const drop = vi.fn();
    const click = vi.fn();

    liftDrag(pe("pointerdown", { clientX: 50, clientY: 20, pointerId: 1 }), {
      item: a,
      box,
      items: () => [a, b],
      drop,
      click,
      lifetime: life,
    });
    // Un secondo dito prima dei 4 px non avvia né chiude il gesto.
    window.dispatchEvent(pe("pointermove", { clientX: 50, clientY: 160, pointerId: 2 }));
    window.dispatchEvent(pe("pointerup", { clientX: 50, clientY: 160, pointerId: 2 }));
    expect(app.querySelector(".fub-lift")).toBeNull();
    expect(click).not.toHaveBeenCalled();
    expect(drop).not.toHaveBeenCalled();

    // Il primo dito solleva; il secondo continua a non interferire.
    window.dispatchEvent(pe("pointermove", { clientX: 50, clientY: 160, pointerId: 1 }));
    expect(app.dataset.lifting).toBe("");
    window.dispatchEvent(pe("pointermove", { clientX: 50, clientY: 20, pointerId: 2 }));
    window.dispatchEvent(pe("pointercancel", { pointerId: 2 }));
    window.dispatchEvent(pe("pointerup", { clientX: 50, clientY: 20, pointerId: 2 }));
    expect(app.dataset.lifting).toBe("");
    expect(drop).not.toHaveBeenCalled();

    // Il rilascio del puntatore 1 posa una sola volta.
    window.dispatchEvent(pe("pointerup", { clientX: 50, clientY: 160, pointerId: 1 }));
    expect(drop).toHaveBeenCalledTimes(1);
    expect(drop).toHaveBeenCalledWith(1, 0);
  });

  it("edgeDrag mosso e poi annullato chiama cancel una volta, mai done, e pulisce attributi e guida", () => {
    for (const trigger of ["pointercancel", "blur", "Escape", "close"] as const) {
      document.body.innerHTML = '<div id="app"></div>';
      const app = document.getElementById("app")!;
      setRect(app, { left: 0, top: 0, width: 1000, height: 800 });
      const box = document.createElement("div");
      app.append(box);
      setRect(box, { left: 0, top: 0, width: 260, height: 150 });

      const dragLife = openLifetime();
      const done = vi.fn();
      const cancel = vi.fn();
      const guide = vi.fn();
      const cands: EdgeSnapCandidate[] = [{ h: 200, say: "Metà", mode: "half" }];

      edgeDrag(pe("pointerdown", { clientY: 150, pointerId: 1 }), {
        el: box,
        min: 80,
        cands,
        apply: () => {},
        guide,
        done,
        cancel,
        lifetime: dragLife,
      });
      // Un altro puntatore viene ignorato.
      window.dispatchEvent(pe("pointerup", { clientY: 196, pointerId: 2 }));
      window.dispatchEvent(pe("pointercancel", { pointerId: 2 }));

      window.dispatchEvent(pe("pointermove", { clientY: 196, pointerId: 1 }));
      expect(box.dataset.sizing).toBe("");
      expect(app.dataset.resizing).toBe("b");

      if (trigger === "pointercancel") {
        window.dispatchEvent(pe("pointercancel", { pointerId: 1 }));
      } else if (trigger === "blur") {
        window.dispatchEvent(new Event("blur"));
      } else if (trigger === "Escape") {
        const ev = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
        window.dispatchEvent(ev);
        expect(ev.defaultPrevented).toBe(true);
      } else {
        dragLife.close();
      }

      expect(done).not.toHaveBeenCalled();
      expect(cancel).toHaveBeenCalledTimes(1);
      expect(box.dataset.sizing).toBeUndefined();
      expect(app.dataset.resizing).toBeUndefined();
      expect(guide).toHaveBeenLastCalledWith(null, "");

      // Un rilascio dopo l'annullamento non richiama nulla.
      window.dispatchEvent(pe("pointerup", { clientY: 196, pointerId: 1 }));
      expect(done).not.toHaveBeenCalled();
      expect(cancel).toHaveBeenCalledTimes(1);
      dragLife.close();
    }
  });

  it("edgeDrag senza movimento al rilascio non chiama né done né cancel", () => {
    const app = document.getElementById("app")!;
    const box = document.createElement("div");
    app.append(box);
    setRect(box, { left: 0, top: 0, width: 260, height: 150 });

    const done = vi.fn();
    const cancel = vi.fn();
    const guide = vi.fn();
    edgeDrag(pe("pointerdown", { clientY: 150, pointerId: 1 }), {
      el: box,
      min: 80,
      cands: [],
      apply: () => {},
      guide,
      done,
      cancel,
      lifetime: life,
    });
    window.dispatchEvent(pe("pointerup", { clientY: 150, pointerId: 1 }));

    expect(done).not.toHaveBeenCalled();
    expect(cancel).not.toHaveBeenCalled();
    expect(box.dataset.sizing).toBeUndefined();
    expect(app.dataset.resizing).toBeUndefined();
    expect(guide).toHaveBeenLastCalledWith(null, "");
  });

  it("dopo dieci gesti finiti nella stessa vita, chiuderla non richiama niente", () => {
    const { box, a, b } = setupTwoItems();
    const shared = openLifetime();
    const drop = vi.fn();
    const click = vi.fn();
    const thaw = vi.fn();
    const done = vi.fn();
    const cancel = vi.fn();
    const guide = vi.fn();

    for (let i = 0; i < 5; i++) {
      liftDrag(pe("pointerdown", { clientX: 50, clientY: 20, pointerId: 1 }), {
        item: a,
        box,
        items: () => [a, b],
        drop,
        click,
        thaw,
        lifetime: shared,
      });
      window.dispatchEvent(pe("pointermove", { clientX: 50, clientY: 160, pointerId: 1 }));
      window.dispatchEvent(pe("pointerup", { clientX: 50, clientY: 160, pointerId: 1 }));

      edgeDrag(pe("pointerdown", { clientY: 150, pointerId: 1 }), {
        el: a,
        min: 80,
        cands: [],
        apply: () => {},
        guide,
        done,
        cancel,
        lifetime: shared,
      });
      window.dispatchEvent(pe("pointermove", { clientY: 180, pointerId: 1 }));
      window.dispatchEvent(pe("pointerup", { clientY: 180, pointerId: 1 }));
    }

    drop.mockClear();
    click.mockClear();
    thaw.mockClear();
    done.mockClear();
    cancel.mockClear();
    guide.mockClear();

    shared.close();
    expect(drop).not.toHaveBeenCalled();
    expect(click).not.toHaveBeenCalled();
    expect(thaw).not.toHaveBeenCalled();
    expect(done).not.toHaveBeenCalled();
    expect(cancel).not.toHaveBeenCalled();
    expect(guide).not.toHaveBeenCalled();
  });

  it("due dita su due elementi ne sollevano uno solo", () => {
    const { app, box, a, b } = setupTwoItems();
    const drops = [vi.fn(), vi.fn()];
    [a, b].forEach((item, i) =>
      liftDrag(pe("pointerdown", { clientX: 50, clientY: 20, pointerId: i + 1 }), {
        item,
        box,
        items: () => [a, b],
        drop: drops[i]!,
        lifetime: life,
      }));
    window.dispatchEvent(pe("pointermove", { clientX: 50, clientY: 160, pointerId: 1 }));
    window.dispatchEvent(pe("pointermove", { clientX: 50, clientY: 160, pointerId: 2 }));
    expect(document.querySelectorAll(".fub-lift")).toHaveLength(1);
    window.dispatchEvent(pe("pointerup", { clientX: 50, clientY: 160, pointerId: 2 }));
    expect(app.dataset.lifting).toBe("");
    window.dispatchEvent(pe("pointerup", { clientX: 50, clientY: 160, pointerId: 1 }));
    expect(drops[0]).toHaveBeenCalledTimes(1);
    expect(drops[1]).not.toHaveBeenCalled();
    expect(app.dataset.lifting).toBeUndefined();
  });
});
