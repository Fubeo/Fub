// I segni presi col lazo, la parte che il documento e il PDF hanno in comune (`inkSelBar`, `inkSelKeep`,
// `inkSelPlace`, `inkPlay` di `PLAN-ui/src/ink-core.js`): la barretta `.ink-sel` coi suoi tasti, dove si
// mette, i colori per ricolorare e il passo di Riproduci. Chi la usa dice che cosa fanno i tasti.
import { t } from "../i18n/strings";
import { iconEl } from "./icons";

/** I colori per ricolorare i segni di penna (`PDK_INK` del prototipo), senza `#`. */
export const INK_COLORS = ["1c1f1e", "d2332b", "1f6fd0", "1d8a4e", "e07a12", "7d4cc2"] as const;
/** I colori per ricolorare gli evidenziatori (`PDK_HI`), senza `#`. */
export const HI_COLORS = ["ffe45c", "a8ee9a", "ffb3d0", "9fdcff", "ffc98a"] as const;

/** Un riquadro nelle coordinate del palco, in pixel: sinistra, sopra, destra, sotto. */
export type StageBox = readonly [number, number, number, number];

export type InkBarKey = "color" | "shape" | "play" | "del";

export interface InkBarLook {
  readonly count: number;
  /** Il colore del pallino, com'è sulla carta. */
  readonly color: string;
  /** C'è un segno che può diventare una forma. */
  readonly shape: boolean;
  /** C'è un segno che si può riprodurre. */
  readonly play: boolean;
  readonly playing: boolean;
}

export interface InkBarOptions {
  /** Un tasto premuto; `keyboard` dice se dalla tastiera. */
  run(key: InkBarKey, button: HTMLButtonElement, keyboard: boolean): void;
  escape(): void;
  /** Dove torna il fuoco che era nella barretta quando si chiude. */
  readonly home: HTMLElement;
}

export interface InkBar {
  readonly el: HTMLElement;
  paint(look: InkBarLook): void;
  /** Sopra il riquadro, o sotto se sopra non c'è posto; mai fuori dal palco `width` × `height`. */
  place(box: StageBox, width: number, height: number): void;
  close(): void;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(Math.max(v, lo), hi);

function barButton(key: InkBarKey, label: string, child: Node | null, disabled = false): HTMLButtonElement {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "ink-sel-b";
  b.dataset.ink = key;
  b.setAttribute("aria-label", label);
  b.dataset.tip = label;
  b.disabled = disabled;
  if (child) b.append(child);
  return b;
}

export function openInkBar(stage: HTMLElement, options: InkBarOptions): InkBar {
  const el = document.createElement("div");
  el.className = "ink-sel";
  el.setAttribute("role", "toolbar");
  el.setAttribute("aria-label", t("pen_case.lasso.toolbar"));
  el.addEventListener("pointerdown", (e) => e.stopPropagation());
  el.addEventListener("click", (e) => {
    const b = e.target instanceof Element ? e.target.closest<HTMLButtonElement>("[data-ink]") : null;
    if (b && !b.disabled) options.run(b.dataset.ink as InkBarKey, b, e.detail === 0);
  });
  el.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      options.escape();
    } else if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      e.stopPropagation();
      options.run("del", e.target as HTMLButtonElement, true);
    }
  });
  stage.append(el);
  return {
    el,
    paint(look) {
      const keep = el.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.ink : undefined;
      const count = document.createElement("span");
      count.className = "ink-sel-n";
      count.textContent = look.count === 1 ? t("pen_case.lasso.count_one") : t("pen_case.lasso.count_many", { n: look.count });
      const sep = document.createElement("i");
      sep.className = "ink-sel-sep";
      sep.setAttribute("aria-hidden", "true");
      const dot = document.createElement("span");
      dot.className = "ink-dot";
      dot.style.setProperty("--c", look.color);
      const color = barButton("color", t("pen_case.lasso.color"), dot);
      color.setAttribute("aria-haspopup", "menu");
      const shape = barButton("shape", t("pen_case.lasso.to_shape"), iconEl("shapes"), !look.shape);
      const play = barButton("play", t(look.playing ? "pen_case.lasso.stop" : "pen_case.lasso.play"), iconEl(look.playing ? "stop" : "replay"), !look.play);
      play.setAttribute("aria-pressed", String(look.playing));
      const del = barButton("del", t("pen_case.lasso.delete"), iconEl("trash"));
      el.replaceChildren(count, sep, color, shape, play, del);
      if (keep === undefined) return;
      // Il fuoco torna sul tasto di prima, o sul primo acceso vicino (`inkSelKeep`): resta nella barretta.
      const all = [color, shape, play, del];
      const k = all.findIndex((b) => b.dataset.ink === keep);
      const next = k < 0 ? undefined : [...all.slice(k), ...all.slice(0, k).reverse()].find((b) => !b.disabled);
      next?.focus({ preventScroll: true });
    },
    place(box, width, height) {
      el.hidden = box[3] < 0 || box[1] > height;
      if (el.hidden) return;
      const pad = 8;
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      const x = clamp((box[0] + box[2]) / 2 - w / 2, pad, Math.max(pad, width - w - pad));
      let y = box[1] - h - 10;
      if (y < pad) y = box[3] + 10;
      if (y + h > height - pad) y = clamp(box[1] + 10, pad, Math.max(pad, height - h - pad));
      el.style.left = `${Math.round(x)}px`;
      el.style.top = `${Math.round(y)}px`;
    },
    close() {
      if (el.contains(document.activeElement)) options.home.focus({ preventScroll: true });
      el.remove();
    },
  };
}

/** La pausa fra un segno e il seguente, in millisecondi. */
const GAP = 180;
/** Più di così (in millisecondi, alla velocità di chi scrive) e la riproduzione accelera. */
const LONGEST = 12000;
const MIN_SPEED = 1.4;

/**
 * Il passo di Riproduci: `paint(k, ms)` a ogni fotogramma dice che i primi `k`
 * segni sono finiti e che il segno `k` è scritto fino a `ms` della sua durata
 * (sotto zero durante la pausa). `end` arriva una volta sola, anche fermandolo.
 */
export function playInk(durations: readonly number[], paint: (k: number, ms: number) => void, end: () => void): { stop(): void } {
  const sum = durations.reduce((a, b) => a + b, 0) + GAP * Math.max(0, durations.length - 1);
  const speed = Math.max(MIN_SPEED, sum / LONGEST);
  let begun: number | null = null;
  let on = true;
  let frame = 0;
  const finish = (): void => {
    if (!on) return;
    on = false;
    cancelAnimationFrame(frame);
    end();
  };
  const tick = (now: number): void => {
    if (!on) return;
    begun ??= now;
    let ms = (now - begun) * speed;
    let k = 0;
    for (; k < durations.length; k++) {
      if (k > 0) ms -= GAP;
      if (ms < durations[k]!) break;
      ms -= durations[k]!;
    }
    paint(k, ms);
    if (k >= durations.length) finish();
    else frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  return { stop: finish };
}
