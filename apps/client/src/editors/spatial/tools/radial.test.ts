// @vitest-environment happy-dom
// Il menu radiale: otto voci in cerchio, il gesto che le sceglie con la
// direzione, la tastiera che le gira attorno.

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { checkAccessibility, formatIssues } from "../../../ui/a11y-check";
import { registerIcon } from "../../../ui/icons";
import { setReducedMotionPreference } from "../../../theme/reduced-motion";
import { createManualDriver, setMotionDriver } from "../../../moto";
import { closeRadial, DEAD_PX, openRadial, radialCenter, sectorOf, type RadialItem, type RadialTexts, type RadialView } from "./radial";

const runs: string[] = [];
const item = (label: string, extra: Partial<RadialItem> = {}): RadialItem => ({ label, icon: "draw-pen", run: () => runs.push(label), ...extra });
/// Le otto voci di prova: la quinta spenta, la sesta che manca.
const ITEMS: (RadialItem | null)[] = [
  item("Annulla", { hint: "Ctrl+Z" }),
  item("Gomma"),
  item("Penna"),
  item("Testo"),
  item("Ripeti", { disabled: true }),
  null,
  item("Colore: Blu", { icon: undefined, swatch: { color: "#0072b2" } }),
  item("Colore: Nero", { icon: undefined, swatch: { color: "#000000" } }),
];

const layer = (): HTMLElement | null => document.querySelector<HTMLElement>(".draw-radial:not([data-shell-motion='exit'])");
const ring = (): HTMLElement => layer()!.querySelector<HTMLElement>("[role='menu']")!;
const items = (): HTMLButtonElement[] => [...ring().querySelectorAll<HTMLButtonElement>("[role='menuitem']")];
const byLabel = (label: string): HTMLButtonElement => items().find((each) => each.getAttribute("aria-label") === label)!;
const caption = (): string => ring().querySelector(".draw-radial-caption")!.textContent ?? "";
const key = (target: Element, name: string, code = ""): void => {
  target.dispatchEvent(new KeyboardEvent("keydown", { key: name, code, bubbles: true, cancelable: true }));
};
const pointer = (type: string, x: number, y: number, extra: PointerEventInit = {}): PointerEvent => {
  const event = new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: "mouse", clientX: x, clientY: y, ...extra });
  document.dispatchEvent(event);
  return event;
};

let trigger: HTMLButtonElement;
let retire = (): void => {};

beforeAll(() => {
  retire = registerIcon("draw-pen", ["M4 20l4-1 11-11-3-3L5 16z"]);
});
afterAll(() => retire());

beforeEach(() => {
  runs.length = 0;
  setReducedMotionPreference(true);
  trigger = document.createElement("button");
  trigger.textContent = "Foglio";
  document.body.append(trigger);
  trigger.focus();
});

afterEach(() => {
  closeRadial();
  for (const each of document.querySelectorAll(".draw-radial, .draw-radial-ghost")) each.remove();
  trigger.remove();
  setReducedMotionPreference(false);
  setMotionDriver(null);
  vi.useRealTimers();
});

describe("la direzione e il posto", () => {
  it("la direzione è una delle otto, dall'alto in senso orario", () => {
    expect(sectorOf(0, -10)).toBe(0);
    expect(sectorOf(7, -7)).toBe(1);
    expect(sectorOf(10, 0)).toBe(2);
    expect(sectorOf(7, 7)).toBe(3);
    expect(sectorOf(0, 10)).toBe(4);
    expect(sectorOf(-7, 7)).toBe(5);
    expect(sectorOf(-10, 0)).toBe(6);
    expect(sectorOf(-7, -7)).toBe(7);
    // Ogni direzione vale fino a metà strada dalle vicine.
    expect(sectorOf(4, -10)).toBe(0);
    expect(sectorOf(5, -10)).toBe(1);
  });

  it("il menu sta intero nella finestra, col nome sopra (regola v30c)", () => {
    expect(radialCenter(500, 400, 1024, 768)).toEqual([500, 400]);
    expect(radialCenter(0, 0, 1024, 768)).toEqual([130, 165]);
    expect(radialCenter(1024, 768, 1024, 768)).toEqual([894, 643]);
    // In una finestra più piccola del menu, il menu sta nel mezzo.
    expect(radialCenter(10, 10, 100, 100)).toEqual([50, 50]);
  });
});

describe("openRadial", () => {
  it("è un menu di voci in cerchio, ciascuna con la sua cifra, e il fuoco sulla prima che vale", () => {
    openRadial(500, 400, ITEMS, { label: "Menu radiale", center: { icon: "draw-pen", color: "#d55e00" } });
    expect(ring().getAttribute("aria-label")).toBe("Menu radiale");
    expect(ring().style.left).toBe("500px");
    expect(items().map((each) => [each.getAttribute("aria-label"), each.dataset.direction, each.getAttribute("aria-keyshortcuts")])).toEqual([
      ["Annulla", "n", "8"],
      ["Gomma", "ne", "9"],
      ["Penna", "e", "6"],
      ["Testo", "se", "3"],
      ["Ripeti", "s", "2"],
      ["Colore: Blu", "w", "4"],
      ["Colore: Nero", "nw", "7"],
    ]);
    expect(byLabel("Ripeti").getAttribute("aria-disabled")).toBe("true");
    expect(byLabel("Penna").style.left).toBe("55.5px");
    expect(byLabel("Annulla").style.top).toBe("-55.5px");
    expect(ring().querySelector(".draw-radial-svg")).not.toBeNull();
    expect(ring().querySelector(".draw-radial-donut")).not.toBeNull();
    expect(ring().querySelectorAll(".draw-radial-hw")).toHaveLength(8);
    expect(ring().querySelector(".draw-radial-notch")).not.toBeNull();
    expect(byLabel("Colore: Blu").querySelector(".draw-swatch-frame")!.getAttribute("data-shape"), "un tondo, senza formine").toBe("circle");
    const center = ring().querySelector<HTMLElement>(".draw-radial-center")!;
    expect(center.style.getPropertyValue("--radial-color")).toBe("#d55e00");
    expect(center.querySelector("svg")).not.toBeNull();
    expect(document.activeElement).toBe(byLabel("Annulla"));
    expect(items().map((each) => each.tabIndex)).toEqual([0, -1, -1, -1, -1, -1, -1]);
    // Aperto col puntatore, il nome sopra il menu aspetta il puntatore.
    expect(caption()).toBe("");
    expect(formatIssues(checkAccessibility(layer()!))).toBe("");
  });

  it("le frecce girano attorno alle voci che valgono, e il nome sopra segue il fuoco", () => {
    openRadial(500, 400, ITEMS, { label: "Menu radiale", keyboard: true });
    expect(caption()).toBe("Annulla · Ctrl+Z");
    key(document.activeElement!, "ArrowRight");
    expect(document.activeElement).toBe(byLabel("Gomma"));
    expect(caption()).toBe("Gomma");
    key(document.activeElement!, "ArrowDown");
    key(document.activeElement!, "ArrowDown");
    // Ripeti è spenta e il posto in basso a sinistra è vuoto.
    key(document.activeElement!, "ArrowRight");
    expect(document.activeElement).toBe(byLabel("Colore: Blu"));
    key(document.activeElement!, "ArrowRight");
    key(document.activeElement!, "ArrowRight");
    expect(document.activeElement).toBe(byLabel("Annulla"));
    key(document.activeElement!, "ArrowUp");
    expect(document.activeElement).toBe(byLabel("Colore: Nero"));
    key(document.activeElement!, "Home");
    expect(document.activeElement).toBe(byLabel("Annulla"));
    key(document.activeElement!, "End");
    expect(document.activeElement).toBe(byLabel("Colore: Nero"));
    expect(items().filter((each) => each.tabIndex === 0)).toEqual([byLabel("Colore: Nero")]);
  });

  it("Invio sceglie: il menu si chiude, il fuoco torna, poi la voce parte", () => {
    let focusAtRun: Element | null = null;
    const items8 = ITEMS.map((each) => (each === null ? null : { ...each, run: () => (focusAtRun = document.activeElement) }));
    let closed = 0;
    openRadial(500, 400, items8, { label: "Menu radiale", onClose: () => closed++ });
    byLabel("Annulla").click();
    expect(layer()).toBeNull();
    expect(closed).toBe(1);
    expect(focusAtRun).toBe(trigger);
    expect(document.activeElement).toBe(trigger);
  });

  it("le cifre del tastierino scelgono la direzione; il 5 e Esc chiudono", () => {
    openRadial(500, 400, ITEMS, { label: "Menu radiale" });
    key(ring(), "6");
    expect(runs).toEqual(["Penna"]);
    expect(layer()).toBeNull();
    openRadial(500, 400, ITEMS, { label: "Menu radiale" });
    // Il tastierino senza Bloc Num manda le frecce: vale il tasto.
    key(ring(), "ArrowLeft", "Numpad4");
    expect(runs).toEqual(["Penna", "Colore: Blu"]);
    openRadial(500, 400, ITEMS, { label: "Menu radiale" });
    // Una voce spenta prende il fuoco e non parte.
    key(ring(), "2");
    expect(document.activeElement).toBe(byLabel("Ripeti"));
    expect(caption()).toBe("Ripeti");
    key(ring(), "1");
    expect(layer()).not.toBeNull();
    key(ring(), "5");
    expect(layer()).toBeNull();
    openRadial(500, 400, ITEMS, { label: "Menu radiale" });
    key(document.activeElement!, "Escape");
    expect(layer()).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(runs).toEqual(["Penna", "Colore: Blu"]);
  });

  it("premi, trascina, lascia: vale la direzione oltre il cerchio di mezzo", () => {
    let released = -1;
    openRadial(500, 400, ITEMS, { label: "Menu radiale", held: { pointerType: "mouse", pointerId: 1 }, onRelease: (at) => (released = at) });
    pointer("pointermove", 500 + DEAD_PX - 2, 400, { buttons: 2 });
    expect(items().some((each) => each.hasAttribute("data-hot"))).toBe(false);
    // Lontano dalle voci vale lo stesso la direzione.
    pointer("pointermove", 760, 405, { buttons: 2 });
    expect(byLabel("Penna").hasAttribute("data-hot")).toBe(true);
    expect(caption()).toBe("Penna");
    const center = ring().querySelector<HTMLElement>(".draw-radial-center")!;
    expect(center.dataset.pointing).toBe("e");
    // Un altro puntatore non lo guida.
    pointer("pointermove", 500, 200, { pointerId: 2, buttons: 1 });
    expect(byLabel("Penna").hasAttribute("data-hot")).toBe(true);
    const up = pointer("pointerup", 440, 340, { button: 2 });
    expect(runs).toEqual(["Colore: Nero"]);
    expect(released).toBe(up.timeStamp);
    expect(layer()).toBeNull();
  });

  it("alzato nel mezzo, o su una voce spenta, il menu resta aperto e si usa col tocco", () => {
    openRadial(500, 400, ITEMS, { label: "Menu radiale", held: { pointerType: "touch", pointerId: 7 } });
    pointer("pointermove", 500, 520, { pointerType: "touch", pointerId: 7 });
    expect(byLabel("Ripeti").hasAttribute("data-hot")).toBe(true);
    pointer("pointerup", 500, 520, { pointerType: "touch", pointerId: 7 });
    expect(layer()).not.toBeNull();
    expect(items().some((each) => each.hasAttribute("data-hot"))).toBe(false);
    // Aperto, il puntatore non lo guida più: si tocca una voce.
    pointer("pointermove", 760, 400, { pointerType: "touch", pointerId: 7 });
    expect(items().some((each) => each.hasAttribute("data-hot"))).toBe(false);
    byLabel("Ripeti").click();
    expect(layer()).not.toBeNull();
    byLabel("Testo").click();
    expect(runs).toEqual(["Testo"]);
  });

  it("un tocco fuori dalle voci chiude e non arriva sotto; il clic destro di nuovo chiude", () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    const under = vi.fn();
    document.body.addEventListener("pointerdown", under);
    openRadial(500, 400, ITEMS, { label: "Menu radiale" });
    const outside = new PointerEvent("pointerdown", { bubbles: true, cancelable: true, pointerId: 3, pointerType: "pen", clientX: 20, clientY: 20 });
    layer()!.dispatchEvent(outside);
    expect(outside.defaultPrevented).toBe(true);
    expect(layer()).toBeNull();
    document.body.removeEventListener("pointerdown", under);

    openRadial(500, 400, ITEMS, { label: "Menu radiale", keyboard: true });
    // Il menu contestuale che il tasto del menu manda dietro non lo chiude.
    const echo = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    ring().dispatchEvent(echo);
    expect(echo.defaultPrevented).toBe(true);
    expect(layer()).not.toBeNull();
    vi.advanceTimersByTime(600);
    ring().dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    expect(layer()).toBeNull();
    expect(runs).toEqual([]);
  });

  it("il tasto della penna appena lasciato non chiude il menu rimasto aperto", () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    openRadial(500, 400, ITEMS, { label: "Menu radiale", held: { pointerType: "pen", pointerId: 4 } });
    vi.advanceTimersByTime(800);
    pointer("pointerup", 505, 400, { pointerType: "pen", pointerId: 4, button: 2 });
    layer()!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    expect(layer()).not.toBeNull();
  });

  it("uno alla volta: aprirne un altro chiude il primo", () => {
    let closed = 0;
    openRadial(500, 400, ITEMS, { label: "Primo", onClose: () => closed++ });
    openRadial(300, 300, ITEMS, { label: "Secondo" });
    expect(closed).toBe(1);
    expect(document.querySelectorAll(".draw-radial")).toHaveLength(1);
    expect(ring().getAttribute("aria-label")).toBe("Secondo");
  });

  it("col moto, entra con le molle v30c: strato e anello soft, pillola snap, 8 spicchi sfalsati di 12 ms", () => {
    setReducedMotionPreference(false);
    const driver = createManualDriver();
    setMotionDriver(driver);
    const allEight: RadialItem[] = ITEMS.map((each, i) => each ?? item(`Voce ${i}`));
    const radial = openRadial(500, 400, allEight, { label: "Menu radiale" });
    const at = radial.element.querySelector<HTMLElement>(".draw-radial-at")!;
    const body = radial.element.querySelector<HTMLElement>(".draw-radial-body")!;
    const pill = radial.element.querySelector<HTMLElement>(".draw-radial-caption")!;

    const atPlay = driver.plays.find((play) => play.el === at);
    const bodyPlay = driver.plays.find((play) => play.el === body);
    const pillPlay = driver.plays.find((play) => play.el === pill);
    expect(atPlay?.keyframes[0]).toEqual({ opacity: 0 });
    expect(atPlay?.timing.delay).toBe(0);
    expect(bodyPlay?.keyframes[0]).toEqual({ transform: "scale(0.8, 0.8)" });
    expect(bodyPlay?.timing.delay).toBe(0);
    expect(pillPlay?.keyframes[0]).toEqual({ transform: "translate(0px, -4px)" });
    expect(pillPlay?.timing.delay).toBe(0);
    // La pillola usa la molla `snap`, più rapida della `soft` dell'anello.
    expect(pillPlay!.timing.duration).toBeLessThan(bodyPlay!.timing.duration);

    const itemPlays = driver.plays.filter((play) => play.el.classList.contains("draw-radial-item"));
    expect(itemPlays).toHaveLength(8);
    expect(itemPlays.map((play) => play.timing.delay)).toEqual([0, 12, 24, 36, 48, 60, 72, 84]);
    for (const play of itemPlays) {
      expect(play.keyframes[0]).toEqual({ transform: "scale(0.6, 0.6)", opacity: 0 });
      expect(play.keyframes[play.keyframes.length - 1]).toEqual({ transform: "scale(1, 1)", opacity: 1 });
    }
  });

  it("chiuso senza scelta lascia un fantasma inert che scala a 0.96 in 120 ms e poi si toglie", () => {
    vi.useFakeTimers();
    setReducedMotionPreference(false);
    const calls: { el: Element; keyframes: Keyframe[]; options: KeyframeAnimationOptions }[] = [];
    const hadAnimate = Object.prototype.hasOwnProperty.call(HTMLElement.prototype, "animate");
    const origAnimate = HTMLElement.prototype.animate;
    HTMLElement.prototype.animate = function (
      this: HTMLElement,
      keyframes: Keyframe[] | PropertyIndexedKeyframes | null,
      options?: number | KeyframeAnimationOptions,
    ) {
      calls.push({
        el: this,
        keyframes: (keyframes ?? []) as Keyframe[],
        options: (options ?? {}) as KeyframeAnimationOptions,
      });
      return { cancel: vi.fn(), finished: new Promise(() => {}) } as unknown as Animation;
    };
    try {
      const radial = openRadial(500, 400, ITEMS, { label: "Menu radiale" });
      radial.close();
      expect(radial.element.isConnected).toBe(false);
      const ghost = document.querySelector<HTMLElement>(".draw-radial-ghost");
      expect(ghost).not.toBeNull();
      expect(ghost!.hasAttribute("inert")).toBe(true);
      expect((ghost as HTMLElement & { inert?: boolean }).inert).toBe(true);
      expect(ghost!.getAttribute("aria-hidden")).toBe("true");
      expect(ghost!.getAttribute("role")).toBeNull();
      expect(ghost!.querySelector("[id], [role]")).toBeNull();

      const ghostAnim = calls.find((c) => c.el === ghost);
      expect(ghostAnim?.keyframes).toEqual([
        { opacity: 1, transform: "scale(1)" },
        { opacity: 0, transform: "scale(0.96)" },
      ]);
      expect(ghostAnim?.options).toEqual({
        duration: 120,
        easing: "cubic-bezier(0.32,0,0.67,0)",
        fill: "both",
      });

      vi.advanceTimersByTime(160);
      expect(document.querySelector(".draw-radial-ghost")).toBeNull();
    } finally {
      if (hadAnimate) HTMLElement.prototype.animate = origAnimate;
      else delete (HTMLElement.prototype as { animate?: unknown }).animate;
    }
  });

  it("una seconda apertura mentre il fantasma esce o col primo aperto non lascia fantasmi nel DOM", () => {
    vi.useFakeTimers();
    setReducedMotionPreference(false);
    const first = openRadial(500, 400, ITEMS, { label: "Primo" });
    first.close();
    expect(document.querySelectorAll(".draw-radial-ghost")).toHaveLength(1);

    // Seconda apertura mentre il fantasma del primo è ancora in uscita: il fantasma sparisce subito.
    openRadial(300, 300, ITEMS, { label: "Secondo" });
    expect(document.querySelectorAll(".draw-radial-ghost")).toHaveLength(0);
    expect(document.querySelectorAll(".draw-radial")).toHaveLength(1);
    expect(ring().getAttribute("aria-label")).toBe("Secondo");

    // Terza apertura col secondo ancora aperto: il secondo si chiude senza creare un fantasma.
    openRadial(400, 300, ITEMS, { label: "Terzo" });
    expect(document.querySelectorAll(".draw-radial-ghost")).toHaveLength(0);
    expect(document.querySelectorAll(".draw-radial")).toHaveLength(1);
    expect(ring().getAttribute("aria-label")).toBe("Terzo");
  });

  it("una voce senza icona né campione è spenta e non si può scegliere", () => {
    const withEmpty: (RadialItem | null)[] = [
      item("Annulla"),
      { label: "Vuota", run: () => runs.push("Vuota") },
      item("Penna"),
      null,
      null,
      null,
      null,
      null,
    ];
    openRadial(500, 400, withEmpty, { label: "Menu radiale", keyboard: true });
    const empty = byLabel("Vuota");
    expect(empty.getAttribute("aria-disabled")).toBe("true");
    empty.click();
    expect(runs).toEqual([]);
    expect(layer()).not.toBeNull();
    // La cifra del tastierino (9 = ne) non la esegue; le frecce la saltano.
    key(ring(), "9");
    expect(runs).toEqual([]);
    expect(layer()).not.toBeNull();
    key(ring(), "Home");
    expect(document.activeElement).toBe(byLabel("Annulla"));
    key(document.activeElement!, "ArrowRight");
    expect(document.activeElement).toBe(byLabel("Penna"));
  });

  it("il blur della finestra chiude il radiale e lascia il fantasma di chiusura", () => {
    vi.useFakeTimers();
    setReducedMotionPreference(false);
    const onClose = vi.fn();
    openRadial(500, 400, ITEMS, { label: "Menu radiale", onClose });
    expect(layer()).not.toBeNull();
    window.dispatchEvent(new Event("blur"));
    expect(layer()).toBeNull();
    expect(onClose).toHaveBeenCalledOnce();
    expect(document.querySelectorAll(".draw-radial-ghost")).toHaveLength(1);
    vi.advanceTimersByTime(160);
    expect(document.querySelectorAll(".draw-radial-ghost")).toHaveLength(0);
  });

  it("col moto ridotto niente molle né scala in entrata e niente fantasma in uscita", () => {
    setReducedMotionPreference(true);
    const driver = createManualDriver();
    setMotionDriver(driver);
    const allEight: RadialItem[] = ITEMS.map((each, i) => each ?? item(`Voce ${i}`));
    const radial = openRadial(500, 400, allEight, { label: "Menu radiale" });
    expect(radial.element.isConnected).toBe(true);
    expect(driver.plays).toEqual([]);
    radial.close();
    expect(radial.element.isConnected).toBe(false);
    expect(document.querySelector(".draw-radial-ghost")).toBeNull();
    expect(driver.plays).toEqual([]);
  });

  it("rende gli archi esterni (colori e spessori), Tab gira sugli archi, [ ] e tasto destro fissano", () => {
    const onPin = vi.fn();
    const onStepWidth = vi.fn();
    const onSwapTarget = vi.fn();
    const onWidth = vi.fn();
    const itemsWithSlot: (RadialItem | null)[] = ITEMS.map((each, i) =>
      each && i === 2 ? { ...each, slot: "t0", pinned: true } : each,
    );
    openRadial(500, 400, itemsWithSlot, {
      label: "Menu radiale",
      keyboard: true,
      leftArc: [
        { key: "more", kind: "more", label: "Altri colori…", run: () => runs.push("more") },
        { key: "o0", kind: "color", color: "#d2332b", label: "Rosso", active: true, run: () => runs.push("red") },
      ],
      rightArc: [
        { key: "w0", kind: "width", widthPx: 2, label: "Spessore 2 px", run: () => onWidth(2) },
        { key: "w1", kind: "width", widthPx: 4, label: "Spessore 4 px", active: true, run: () => onWidth(4) },
      ],
      onPin,
      onStepWidth,
      onSwapTarget,
    });

    expect(ring().querySelectorAll(".draw-radial-band")).toHaveLength(2);
    expect(ring().querySelectorAll(".draw-radial-arc-item")).toHaveLength(4);
    expect(byLabel("Penna").querySelector(".draw-radial-pin")).not.toBeNull();

    // Tasto destro su casella fissabile chiama onPin invece di chiudere
    byLabel("Penna").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    expect(onPin).toHaveBeenCalledWith("t0");
    expect(layer()).not.toBeNull();

    // [ ] chiama onStepWidth e X chiama onSwapTarget
    key(ring(), "]");
    expect(onStepWidth).toHaveBeenCalledWith(1);
    key(ring(), "x");
    expect(onSwapTarget).toHaveBeenCalledWith(false);

    // Clic su spessore nell'arco destro esegue e chiude
    ring().querySelector<HTMLButtonElement>('[aria-label="Spessore 2 px"]')!.click();
    expect(onWidth).toHaveBeenCalledWith(2);
    expect(layer()).toBeNull();
  });

  // WebKitGTK passa Maiusc+Tab senza nome, col tasto fisico in `code`.
  it("Maiusc+Tab di WebKitGTK torna alla voce prima", () => {
    openRadial(500, 400, ITEMS, { label: "Menu radiale", keyboard: true });
    const prima = document.activeElement;
    key(ring(), "Tab");
    expect(document.activeElement).not.toBe(prima);
    ring().dispatchEvent(new KeyboardEvent("keydown", { key: "Unidentified", code: "Tab", shiftKey: true, bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(prima);
  });

  describe("aperto, si aggiorna dov'è", () => {
    const TEXTS: RadialTexts = { close: ["Chiudi", "senza fare niente"], pinned: "fissato", pinTip: "tasto destro: fissa qui", unpinTip: "tasto destro: non fissare più" };
    const move = (x: number, y: number): void => {
      layer()!.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, pointerType: "mouse", clientX: x, clientY: y }));
    };
    const over = (control: HTMLElement, type: "pointerenter" | "pointerleave" = "pointerenter"): void => {
      control.dispatchEvent(new PointerEvent(type, { pointerId: 1, pointerType: "mouse" }));
    };

    it("una voce che resta rilegge le altre, tiene il fuoco e dice che cosa ha fatto", () => {
      let steps = 1;
      const view = (): RadialView => ({
        items: ITEMS.map((each, i) => (each && i === 0 ? { ...each, stay: true, disabled: steps === 0, why: "Niente da annullare", run: () => void (steps -= 1), done: () => ["Annullato «Tratto»", "era il primo passo"] as const } : each && i === 4 ? { ...each, disabled: steps > 0 } : each)),
        idle: ["Penna", "Nero"],
      });
      const refresh = vi.fn(view);
      openRadial(500, 400, view().items, { ...view(), label: "Menu radiale", keyboard: true, refresh, texts: TEXTS });
      const layerBefore = layer();
      expect(document.activeElement).toBe(byLabel("Annulla"));
      byLabel("Annulla").click();
      expect(refresh).toHaveBeenCalledTimes(1);
      expect(layer()).toBe(layerBefore);
      expect(items()).toHaveLength(7);
      expect(document.activeElement).toBe(byLabel("Annulla"));
      expect(byLabel("Annulla").getAttribute("aria-disabled")).toBe("true");
      expect(byLabel("Ripeti").hasAttribute("aria-disabled")).toBe(false);
      expect(caption()).toBe("Annullato «Tratto» · era il primo passo");
      // Indicata un'altra voce, il messaggio è finito.
      over(byLabel("Penna"));
      expect(caption()).toBe("Penna");
      over(byLabel("Penna"), "pointerleave");
      expect(document.activeElement).toBe(byLabel("Annulla"));
    });

    it("fissare una casella la rilegge sul posto; ferma sulla casella, la pillola dice come si fissa", () => {
      vi.useFakeTimers();
      let pinned = false;
      const view = (): RadialView => ({ items: ITEMS.map((each, i) => (each && i === 2 ? { ...each, slot: "t0", pinned } : each)) });
      openRadial(500, 400, view().items, { ...view(), label: "Menu radiale", refresh: view, texts: TEXTS, onPin: () => void (pinned = !pinned) });
      over(byLabel("Penna"));
      expect(caption()).toBe("Penna");
      vi.advanceTimersByTime(1100);
      expect(caption()).toBe("Penna · tasto destro: fissa qui");
      byLabel("Penna").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      expect(byLabel("Penna").querySelector(".draw-radial-pin")).not.toBeNull();
      expect(caption()).toBe("Penna · tasto destro: non fissare più");
      over(byLabel("Gomma"));
      over(byLabel("Penna"));
      expect(caption()).toBe("Penna · fissato");
    });

    it("sul centro la pillola dice che si chiude, su uno spessore il centro ne mostra il punto", () => {
      openRadial(500, 400, ITEMS, {
        label: "Menu radiale",
        texts: TEXTS,
        idle: ["Penna", "Nero · 2 pt"],
        center: { icon: "draw-pen", color: "none", zoom: 2 },
        rightArc: [{ key: "w0", kind: "width", widthPx: 2, label: "Spessore 2 px", run: () => {} }],
      });
      const center = ring().querySelector<HTMLElement>(".draw-radial-center")!;
      expect(center.hasAttribute("data-none")).toBe(true);
      expect(center.style.getPropertyValue("--radial-color")).toBe("");
      over(byLabel("Penna"));
      over(byLabel("Penna"), "pointerleave");
      expect(caption()).toBe("Penna · Nero · 2 pt");
      move(505, 400);
      expect(caption()).toBe("Chiudi · senza fare niente");
      expect(center.hasAttribute("data-hot")).toBe(true);
      move(540, 400);
      expect(caption()).toBe("Penna · Nero · 2 pt");
      over(ring().querySelector<HTMLElement>(".draw-radial-arc-item")!);
      expect(center.querySelector<HTMLElement>(".draw-radial-center-dot")!.style.getPropertyValue("--d")).toBe("12.4px");
    });
  });
});
