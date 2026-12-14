// L'animazione della scelta nel menu radiale v30c (Piano 8 T21, fedele a
// `PLAN-ui/sorgenti/svg-v28.js` 447, 610–676, 685–705):
// - `gelatina`: integratore della molla tesa (k=1500, c=24) campionata a 240 Hz;
// - `animateRadialPicked`: bolla che schizza lungo l'angolo con squash&stretch e scoppia a 200 ms;
// - `animateRadialCloseGhost`: copia ferma `inert` / `aria-hidden` senza `id`/`role` che esce;
// - `showRadialFlash`: pillola al centro dopo 60 ms che sbiadisce a 600 ms;
// - `animateRadialPulse`: piccolo rimbalzo a gelatina sulle voci che tengono aperto il menu.

import { reducedMotion } from "../../../theme/reduced-motion";
import type { Lifetime } from "../../../ui/lifetime";
import { SVR_EASE_IN, SVR_EXPO, SVR_FAST, svrF, svrPos, svrRad } from "./radial-forma";

const SVG_NS = "http://www.w3.org/2000/svg";

export const SVR_POP = 200;
export const SVR_POP_MS = 70;
export const SVR_PICK = SVR_POP + SVR_POP_MS;

export interface JellySample {
  readonly t: number;
  readonly ms: number;
  readonly x: number;
  readonly v: number;
}

/// Integratore della gelatina del prototipo (`svrJelly`, `svg-v28.js` 617–621):
/// molla tesa e veloce (k=1500, c=24), 240 Hz, 8 sottopassi per campione.
export function gelatina(ms: number, k = 1500, c = 24): JellySample[] {
  const n = Math.max(1, Math.round(ms * 0.24));
  const h = ms / n / 8000;
  const out: JellySample[] = [];
  let x = 0;
  let v = 0;
  for (let i = 0; i <= n; i++) {
    out.push({ t: i / n, ms: (ms * i) / n, x, v });
    for (let j = 0; j < 8; j++) {
      v += (k * (1 - x) - c * v) * h;
      x += v * h;
    }
  }
  return out;
}

export type BurstTone = "danger" | "text" | "accent" | "custom";

/// Il tono della bolla e dell'alone (`svrBurst`, `svg-v28.js:447`):
/// «none» → `danger`, nero / `currentColor` → `text`, assente → `accent`,
/// altro colore del file → `custom` (la pelle risolve i ruoli del tema).
export function burstTone(color: string | undefined): BurstTone {
  if (!color) return "accent";
  const norm = color.trim().toLowerCase();
  if (norm === "none") return "danger";
  if (norm === "currentcolor" || norm === "#1c1f1e" || norm === "#000000") return "text";
  return "custom";
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function safeAnimate(
  el: Element,
  keyframes: Keyframe[],
  options: KeyframeAnimationOptions,
): Animation | null {
  const fn = (el as Element & { animate?: Element["animate"] }).animate;
  if (typeof fn !== "function") return null;
  try {
    return fn.call(el, keyframes, options);
  } catch {
    return null;
  }
}

export interface PickedAnimationOptions {
  readonly host: HTMLElement;
  readonly cx: number;
  readonly cy: number;
  readonly angleDeg: number;
  readonly outer: boolean;
  readonly radius: number;
  readonly color?: string;
  readonly isColorItem?: boolean;
  readonly glyph?: Element | null;
  readonly lifetime?: Lifetime;
}

/// La bolla che schizza lungo l'angolo, rimbalza a gelatina e scoppia a 200 ms (`svrPicked`).
export function animateRadialPicked(opts: PickedAnimationOptions): () => void {
  if (reducedMotion()) return () => {};
  const doc = opts.host.ownerDocument;
  const keep = doc.createElement("div");
  keep.className = "draw-radial-keep";
  keep.setAttribute("aria-hidden", "true");
  keep.style.left = `${opts.cx}px`;
  keep.style.top = `${opts.cy}px`;

  const svg = doc.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "draw-radial-svg");
  svg.setAttribute("viewBox", "-160 -160 320 320");

  const [px, py] = svrPos(opts.angleDeg, opts.radius);
  const mv = doc.createElementNS(SVG_NS, "g");
  mv.setAttribute("transform", `translate(${svrF(px)} ${svrF(py)})`);

  const tone = opts.isColorItem ? burstTone(opts.color) : "accent";
  keep.dataset.burst = tone;
  if (tone === "custom" && opts.color) {
    keep.style.setProperty("--file-burst", opts.color);
  }

  const glow = doc.createElementNS(SVG_NS, "circle");
  glow.setAttribute("class", "draw-radial-bloom");
  glow.setAttribute("r", String(opts.outer ? 14 : 19));

  const jl = doc.createElementNS(SVG_NS, "g");
  const bub = doc.createElementNS(SVG_NS, "circle");
  bub.setAttribute("class", "draw-radial-bub");
  bub.setAttribute("r", String(opts.outer ? 12.5 : 17));

  const rp = doc.createElementNS(SVG_NS, "g");
  if (opts.glyph) {
    rp.append(opts.glyph.cloneNode(true));
  }
  jl.append(bub, rp);
  mv.append(glow, jl);
  svg.append(mv);
  keep.append(svg);
  opts.host.append(keep);

  const ux = Math.sin(svrRad(opts.angleDeg));
  const uy = -Math.cos(svrRad(opts.angleDeg));
  const th = opts.angleDeg - 90;
  const out = opts.outer ? 3 : 5;

  const J: Keyframe[] = [];
  const B: Keyframe[] = [];
  const P: Keyframe[] = [];
  for (const s of gelatina(SVR_PICK)) {
    const u = clamp((s.ms - SVR_POP) / SVR_POP_MS, 0, 1);
    const burst = 1 + 0.34 * (1 - (1 - u) * (1 - u));
    const sq = clamp(s.v * 0.011, -0.16, 0.16);
    const jel = (sc: number) =>
      `rotate(${svrF(th)}deg) scale(${(sc * burst * (1 + sq)).toFixed(3)}, ${(sc * burst * (1 - 0.8 * sq)).toFixed(3)}) rotate(${svrF(-th)}deg)`;
    J.push({
      offset: s.t,
      transform: `translate(${svrF(ux * out * s.x)}px, ${svrF(uy * out * s.x)}px)`,
      opacity: Number((1 - u * u).toFixed(3)),
    });
    B.push({ offset: s.t, transform: jel(0.55 + 0.45 * s.x) });
    P.push({ offset: s.t, transform: jel(0.82 + 0.46 * s.x) });
  }

  const timing: KeyframeAnimationOptions = { duration: SVR_PICK, easing: "linear", fill: "both" };
  const anims = [
    safeAnimate(jl, J, timing),
    safeAnimate(bub, B, timing),
    safeAnimate(rp, P, timing),
    safeAnimate(
      glow,
      [
        { transform: "scale(0.5)", opacity: 0.4 },
        { transform: "scale(1.7)", opacity: 0 },
      ],
      { duration: 220, easing: SVR_EXPO, fill: "both" },
    ),
  ];

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    clearTimeout(timer);
    for (const a of anims) a?.cancel();
    keep.remove();
  };
  const timer = setTimeout(cleanup, SVR_PICK + 30);
  opts.lifetime?.add(cleanup);
  return cleanup;
}

/// Copia ferma (`inert`, `aria-hidden`, senza `id` né `role`) che esce in 80 ms (scelta)
/// o 120 ms (senza scelta), fedele a `svrClose` di `svg-v28.js` 655–671.
export function animateRadialCloseGhost(
  ringEl: HTMLElement,
  host: HTMLElement,
  chosenSelector: string | null,
): () => void {
  if (reducedMotion()) return () => {};
  const ghost = ringEl.cloneNode(true) as HTMLElement;
  ghost.classList.add("draw-radial-ghost");
  (ghost as HTMLElement & { inert: boolean }).inert = true;
  ghost.setAttribute("inert", "");
  ghost.setAttribute("aria-hidden", "true");
  ghost.removeAttribute("role");
  ghost.removeAttribute("id");
  for (const n of ghost.querySelectorAll("[id]")) n.removeAttribute("id");
  for (const n of ghost.querySelectorAll("[role]")) n.removeAttribute("role");

  if (chosenSelector) {
    const chosen = ghost.querySelector<HTMLElement>(chosenSelector);
    if (chosen) chosen.style.visibility = "hidden";
  }

  host.append(ghost);

  const duration = chosenSelector ? 80 : 120;
  const anim = chosenSelector
    ? safeAnimate(
        ghost,
        [
          { opacity: 1, transform: "scale(1)" },
          { opacity: 0, transform: "scale(1.1)" },
        ],
        { duration: 80, easing: SVR_EXPO, fill: "both" },
      )
    : safeAnimate(
        ghost,
        [
          { opacity: 1, transform: "scale(1)" },
          { opacity: 0, transform: "scale(0.96)" },
        ],
        { duration: 120, easing: SVR_EASE_IN, fill: "both" },
      );

  let removed = false;
  const cleanup = () => {
    if (removed) return;
    removed = true;
    clearTimeout(timer);
    anim?.cancel();
    ghost.remove();
  };
  const timer = setTimeout(cleanup, duration + 30);
  anim?.finished?.then(cleanup, cleanup);
  return cleanup;
}

/// La pillola di conferma al centro dopo una scelta (`svrFlash`, `svg-v28.js` 685–691).
export function showRadialFlash(
  host: HTMLElement,
  title: string,
  detail: string,
  cx: number,
  cy: number,
): () => void {
  const doc = host.ownerDocument;
  const el = doc.createElement("div");
  el.className = "draw-radial-flash";
  el.setAttribute("aria-hidden", "true");
  el.style.left = `${cx}px`;
  el.style.top = `${cy}px`;
  el.append(doc.createTextNode(title));
  if (detail) {
    const span = doc.createElement("span");
    span.textContent = detail;
    el.append(span);
  }
  host.append(el);

  const reduced = reducedMotion();
  let enterAnim: Animation | null = null;
  let exitAnim: Animation | null = null;

  if (reduced) {
    el.style.opacity = "1";
  } else {
    enterAnim = safeAnimate(
      el,
      [
        { opacity: 0, transform: "translate(-50%, calc(-50% + 4px))" },
        { opacity: 1, transform: "translate(-50%, -50%)" },
      ],
      { duration: 160, delay: 60, easing: SVR_EXPO, fill: "both" },
    );
  }

  let done = false;
  const cleanup = () => {
    if (done) return;
    done = true;
    clearTimeout(fadeTimer);
    clearTimeout(removeTimer);
    enterAnim?.cancel();
    exitAnim?.cancel();
    el.remove();
  };

  let removeTimer: ReturnType<typeof setTimeout> | undefined;
  const fadeTimer = setTimeout(() => {
    if (reduced) {
      cleanup();
      return;
    }
    exitAnim = safeAnimate(el, [{ opacity: 1 }, { opacity: 0 }], {
      duration: 120,
      easing: SVR_EASE_IN,
      fill: "forwards",
    });
    removeTimer = setTimeout(cleanup, 140);
    exitAnim?.finished?.then(cleanup, cleanup);
  }, 600);

  return cleanup;
}

/// Piccolo rimbalzo a gelatina per le voci che tengono aperto il radiale (`svrPulse`, 420 ms).
export function animateRadialPulse(target: Element): () => void {
  if (reducedMotion()) return () => {};
  const frames = gelatina(420).map((s) => ({
    offset: s.t,
    transform: `scale(${(0.8 + 0.2 * s.x).toFixed(3)})`,
  }));
  const anim = safeAnimate(target, frames, { duration: 420, easing: "linear" });
  return () => {
    anim?.cancel();
  };
}

export { SVR_FAST };
