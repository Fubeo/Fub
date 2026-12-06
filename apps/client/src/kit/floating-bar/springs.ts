// Molle `SVB_SPRINGS`, uscite interrompibili, FLIP orizzontale, chip in volo,
// ghost verso lo stack e alone di localizzazione (`PLAN.md` T2).
// Porting sopra il motore unico `moto/` di `PLAN-ui/src/svg-barra.js:12-34`
// e `PLAN-ui/src/fub-barre.js:38-63, 771-815, 1727-1780, 3361-3388`.
import {
  SPRINGS,
  animate,
  flip,
  halt,
  motionDriver,
  motionLevel,
  sampleSpring,
  type Motion,
  type Pose,
  type Spring,
  type SpringSamples,
} from "../../moto";
import type { Lifetime } from "../../ui/lifetime";

export const FLOATING_BAR_SPRINGS = {
  bloom: { stiffness: 460, damping: 27 } as Spring,
  tile: { stiffness: 560, damping: 31 } as Spring,
  snap: SPRINGS.snap,
  soft: SPRINGS.soft,
} as const;

export type FloatingBarSpringName = keyof typeof FLOATING_BAR_SPRINGS;

export const FLOATING_BAR_EXIT_MS = {
  closeRib: 115,
  closeMore: 120,
  closeLibrary: 140,
} as const;

export type FloatingBarExitKind = keyof typeof FLOATING_BAR_EXIT_MS;

export const EXIT_EASING = "cubic-bezier(0.25, 0.1, 0.25, 1)";
export const LOCATE_HALO_MS = 1900;
const REDUCED_LOCATE_MS = 600;

export function sampleFloatingSpring(
  name: FloatingBarSpringName,
  from = 0,
  to = 1,
): SpringSamples {
  return sampleSpring(FLOATING_BAR_SPRINGS[name], { from, to });
}

export function playSpringPose(
  el: Element,
  name: FloatingBarSpringName,
  fromPose: Pose,
  toPose: Pose,
  lifetime: Lifetime,
  delayMs = 0,
): Motion {
  return animate(el, {
    from: fromPose,
    to: toPose,
    spring: FLOATING_BAR_SPRINGS[name],
    delay: delayMs,
    whenReduced: "fade",
    lifetime,
  });
}

export interface ExitInterruptibleSpec {
  readonly kind: FloatingBarExitKind;
  readonly keyframes: Keyframe[];
  readonly isStillClosing: () => boolean;
}

/**
 * Porting fedele di `fb7ExitAnim` (`fub-barre.js:38-63`):
 * annulla ogni animazione in corso sullo stesso nodo, rispetta `reduced` e
 * `motionDriver().instant`, ed esegue `onDone()` solo se la chiusura non è
 * stata interrotta da una riapertura nel frattempo.
 */
export function exitInterruptible(
  el: HTMLElement,
  spec: ExitInterruptibleSpec,
  onDone: () => void,
  lifetime: Lifetime,
): () => void {
  halt(el);
  if (typeof el.getAnimations === "function") {
    for (const anim of el.getAnimations()) {
      try {
        anim.cancel();
      } catch {
        // Ignora animazioni già terminate.
      }
    }
  }

  let settled = false;
  const clearInline = (): void => {
    el.style.removeProperty("opacity");
    el.style.removeProperty("transform");
  };

  if (motionLevel() === "reduced" || motionDriver().instant) {
    clearInline();
    if (spec.isStillClosing()) {
      settled = true;
      onDone();
    }
    return () => {
      settled = true;
      clearInline();
    };
  }

  const duration = FLOATING_BAR_EXIT_MS[spec.kind];
  let run: ReturnType<ReturnType<typeof motionDriver>["play"]> | null = null;
  const finish = (): void => {
    if (settled) return;
    settled = true;
    const stillClosing = !lifetime.closed && spec.isStillClosing();
    if (stillClosing) onDone();
    try {
      run?.cancel();
    } catch {
      // Già terminata.
    }
    clearInline();
  };

  run = motionDriver().play(
    el,
    spec.keyframes,
    {
      duration,
      delay: 0,
      easing: EXIT_EASING,
    },
    finish,
  );

  const cancel = (): void => {
    if (settled) return;
    settled = true;
    try {
      run?.cancel();
    } catch {
      // Già annullata.
    }
    clearInline();
  };

  lifetime.add(cancel);
  return cancel;
}

export function flipHorizontal(
  targets: Iterable<Element>,
  mutate: () => void,
  lifetime: Lifetime,
  spring: FloatingBarSpringName = "soft",
): Motion {
  if (motionLevel() === "reduced" || motionDriver().instant) {
    mutate();
    const idle: Motion = {
      finished: Promise.resolve(),
      cancel() {},
      finish() {},
      reverse() {
        return idle;
      },
      get running() {
        return false;
      },
    };
    return idle;
  }
  return flip(targets, mutate, {
    spring: FLOATING_BAR_SPRINGS[spring],
    scale: false,
    lifetime,
  });
}

export function flyChipToSlot(
  fromRect: DOMRect,
  toRect: DOMRect,
  iconSvg: string,
  label: string,
  host: HTMLElement,
  lifetime: Lifetime,
): void {
  if (lifetime.closed || motionLevel() === "reduced" || motionDriver().instant) return;
  const chip = host.ownerDocument.createElement("div");
  chip.className = "fb7-fly-chip";
  chip.setAttribute("aria-hidden", "true");
  const iconBox = host.ownerDocument.createElement("span");
  iconBox.className = "fb7-fly-ico";
  iconBox.innerHTML = iconSvg;
  const text = host.ownerDocument.createElement("span");
  text.textContent = label;
  chip.append(iconBox, text);

  chip.style.setProperty("left", `${Math.round(toRect.left)}px`);
  chip.style.setProperty("top", `${Math.round(toRect.top)}px`);
  host.appendChild(chip);

  const dx = fromRect.left - toRect.left;
  const dy = fromRect.top - toRect.top;
  const cleanup = (): void => {
    chip.remove();
  };
  lifetime.add(cleanup);

  const motion = animate(chip, {
    from: { x: dx, y: dy, scale: 0.92, opacity: 0.95 },
    to: { x: 0, y: 0, scale: 1, opacity: 0 },
    spring: FLOATING_BAR_SPRINGS.tile,
    whenReduced: "none",
    lifetime,
  });
  void motion.finished.then(cleanup);
}

export function animateFlowGhost(
  el: HTMLElement,
  toRect: DOMRect,
  dir: "out" | "in",
  host: HTMLElement,
  lifetime: Lifetime,
): void {
  if (lifetime.closed || motionLevel() === "reduced" || motionDriver().instant) return;
  const fromRect = el.getBoundingClientRect();
  const hostRect = host.getBoundingClientRect();
  const ghost = el.cloneNode(true) as HTMLElement;
  ghost.classList.add("svb-flow-ghost");
  ghost.setAttribute("aria-hidden", "true");
  ghost.removeAttribute("id");
  for (const node of ghost.querySelectorAll("[id]")) node.removeAttribute("id");

  const startLeft = dir === "out" ? fromRect.left - hostRect.left : toRect.left - hostRect.left;
  const startTop = dir === "out" ? fromRect.top - hostRect.top : toRect.top - hostRect.top;
  const dx = dir === "out" ? toRect.left - fromRect.left : fromRect.left - toRect.left;
  const dy = dir === "out" ? toRect.top - fromRect.top : fromRect.top - toRect.top;

  ghost.style.setProperty("left", `${Math.round(startLeft)}px`);
  ghost.style.setProperty("top", `${Math.round(startTop)}px`);
  ghost.style.setProperty("width", `${Math.max(1, Math.round(fromRect.width))}px`);
  ghost.style.setProperty("height", `${Math.max(1, Math.round(fromRect.height))}px`);
  host.appendChild(ghost);

  const cleanup = (): void => {
    ghost.remove();
  };
  lifetime.add(cleanup);

  const motion = animate(ghost, {
    from: dir === "out" ? { x: 0, y: 0, scale: 1, opacity: 0.92 } : { x: 0, y: 0, scale: 0.88, opacity: 0 },
    to: dir === "out" ? { x: dx, y: dy, scale: 0.86, opacity: 0 } : { x: dx, y: dy, scale: 1, opacity: 0.95 },
    spring: FLOATING_BAR_SPRINGS.soft,
    whenReduced: "none",
    lifetime,
  });
  void motion.finished.then(cleanup);
}

const locateTimers = new WeakMap<HTMLElement, ReturnType<typeof setTimeout>>();

export function triggerLocateHalo(el: HTMLElement, lifetime: Lifetime): void {
  const prev = locateTimers.get(el);
  if (prev !== undefined) clearTimeout(prev);

  el.classList.remove("fb7-locate-pulse");
  const reduced = motionLevel() === "reduced";
  if (!reduced) {
    void el.offsetWidth;
  }
  el.classList.add("fb7-locate-pulse");

  const clear = (): void => {
    const cur = locateTimers.get(el);
    if (cur !== undefined) {
      clearTimeout(cur);
      locateTimers.delete(el);
    }
    el.classList.remove("fb7-locate-pulse");
  };

  const timer = setTimeout(clear, reduced ? REDUCED_LOCATE_MS : LOCATE_HALO_MS);
  locateTimers.set(el, timer);
  lifetime.add(() => {
    clearTimeout(timer);
    clear();
  });
}
