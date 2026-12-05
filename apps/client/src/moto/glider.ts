// La pastiglia che scivola su un binario (`createGlider`): segue il rettangolo
// del bersaglio con una molla (`GLIDE` di serie), senza leggere il layout a
// ogni fotogramma. È la trasposizione di `glider` del prototipo (`core.js` 77).
import type { Lifetime } from "../ui/lifetime";
import { openLifetime } from "../ui/lifetime";
import { motionDriver } from "./driver";
import { motionLevel } from "./level";
import { GLIDE, type Spring } from "./spring";
import { springValue } from "./value";

export interface GliderOptions {
  readonly spring?: Spring;
  readonly lifetime: Lifetime;
}

export interface Glider {
  /** Porta la pastiglia sul rettangolo di `target`, o la spegne se `null`. */
  to(target: HTMLElement | null, options?: { instant?: boolean }): void;
  /** Ferma la molla e rimuove gli ascoltatori. */
  dispose(): void;
}

function isHidden(el: HTMLElement): boolean {
  if (!el.isConnected || el.hidden || el.closest("[hidden]") !== null) return true;
  const view = el.ownerDocument.defaultView;
  if (view && typeof view.getComputedStyle === "function") {
    const style = view.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden") return true;
  }
  return false;
}

export function createGlider(
  track: HTMLElement,
  glide: HTMLElement,
  options?: GliderOptions,
): Glider {
  const spring = options?.spring ?? GLIDE;
  const life = openLifetime();
  options?.lifetime.add(() => life.close());

  let active = false;
  let disposed = false;
  let currentTarget: HTMLElement | null = null;
  let painting = false;
  let targetW = 0;
  let targetH = 0;

  const paint = (): void => {
    if (painting || disposed) return;
    painting = true;
    const sx = targetW > 0 ? w.get() / targetW : 1;
    const sy = targetH > 0 ? h.get() / targetH : 1;
    const scale = Math.abs(sx - 1) > 0.001 || Math.abs(sy - 1) > 0.001 ? ` scale(${sx}, ${sy})` : "";
    glide.style.transform = `translate(${x.get()}px, ${y.get()}px)${scale}`;
    painting = false;
  };

  const x = springValue({ spring, initial: 0, onUpdate: paint, lifetime: life });
  const y = springValue({ spring, initial: 0, onUpdate: paint, lifetime: life });
  const w = springValue({ spring, initial: 0, onUpdate: paint, lifetime: life });
  const h = springValue({ spring, initial: 0, onUpdate: paint, lifetime: life });

  const hide = (): void => {
    active = false;
    currentTarget = null;
    x.stop();
    y.stop();
    w.stop();
    h.stop();
    glide.style.opacity = "0";
  };

  const to = (target: HTMLElement | null, callOptions?: { instant?: boolean }): void => {
    if (disposed) return;
    if (!target || !track.isConnected || isHidden(target)) {
      hide();
      return;
    }
    // Misura una sola volta per spostamento: nessun `onUpdate` legge il layout.
    const tr = track.getBoundingClientRect();
    const r = target.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) {
      hide();
      return;
    }
    const view = glide.ownerDocument.defaultView;
    const cs = view && typeof view.getComputedStyle === "function" ? view.getComputedStyle(glide) : null;
    const baseLeft = cs ? parseFloat(cs.left) || 0 : 0;
    const baseTop = cs ? parseFloat(cs.top) || 0 : 0;
    const tx = r.left - tr.left + track.scrollLeft - baseLeft;
    const ty = r.top - tr.top + track.scrollTop - baseTop;
    const tw = r.width;
    const th = r.height;

    currentTarget = target;
    targetW = tw;
    targetH = th;
    glide.style.transformOrigin = "0 0";
    if (glide.style.width !== `${tw}px`) glide.style.width = `${tw}px`;
    if (glide.style.height !== `${th}px`) glide.style.height = `${th}px`;
    const snap = !active || callOptions?.instant === true || motionLevel() === "reduced" || motionDriver().instant;
    active = true;
    glide.style.opacity = "1";
    if (snap) {
      painting = true;
      x.jump(tx);
      y.jump(ty);
      w.jump(tw);
      h.jump(th);
      painting = false;
      paint();
    } else {
      x.set(tx);
      y.set(ty);
      w.set(tw);
      h.set(th);
    }
  };

  const ownerWindow = track.ownerDocument.defaultView;
  if (ownerWindow) {
    life.listen(ownerWindow, "resize", () => {
      if (active && currentTarget) to(currentTarget, { instant: true });
    });
  }

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    active = false;
    currentTarget = null;
    life.close();
  };

  return { to, dispose };
}
