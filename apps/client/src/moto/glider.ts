// La pastiglia che scivola su un binario (`createGlider`): segue il rettangolo
// del bersaglio con una molla (`GLIDE` di serie), senza leggere il layout a
// ogni fotogramma. È la trasposizione di `glider` del prototipo (`core.js` 77).
import type { Lifetime } from "../ui/lifetime";
import { openLifetime } from "../ui/lifetime";
import { motionDriver, type DriverRun } from "./driver";
import { motionLevel } from "./level";
import { GLIDE, SAMPLE_MS, sampleSpring, springFor, type Spring } from "./spring";
import { springValue } from "./value";

export interface GliderOptions {
  readonly spring?: Spring;
  readonly lifetime: Lifetime;
  /** Osserva la misura del binario con `ResizeObserver` (di serie `true`). */
  readonly observe?: boolean;
  /**
   * La tacca della guida (`::before`) si allunga mentre corre in verticale
   * (`bar` di `glider` nel prototipo, `core.js` 77). Di serie no.
   */
  readonly bar?: boolean;
}

/// Quanto si allunga la tacca per ogni pixel fatto in un fotogramma a 60 Hz, e
/// di quanto al massimo: i numeri del prototipo.
const BAR_STRETCH = 0.085;
const BAR_STRETCH_MAX = 0.85;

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

function layoutRelativeTo(
  track: HTMLElement,
  target: HTMLElement,
): { x: number; y: number; w: number; h: number } | null {
  let x = 0;
  let y = 0;
  let cur: HTMLElement | null = target;
  while (cur && cur !== track) {
    x += cur.offsetLeft;
    y += cur.offsetTop;
    const parent = cur.offsetParent as HTMLElement | null;
    if (!parent) return null;
    if (parent !== track) {
      x += parent.clientLeft;
      y += parent.clientTop;
    }
    cur = parent;
  }
  if (cur !== track) return null;
  const w = target.offsetWidth;
  const h = target.offsetHeight;
  if (w === 0 && h === 0) return null;
  return { x, y, w, h };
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
  let pendingTarget: HTMLElement | null = null;
  let lastTrackW = -1;
  let lastTrackH = -1;
  let painting = false;
  let targetW = 0;
  let targetH = 0;
  /// Dove sta andando la pastiglia: l'ultimo bersaglio misurato.
  let goal: { target: HTMLElement | null; x: number; y: number; w: number; h: number } = { target: null, x: 0, y: 0, w: 0, h: 0 };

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

  let barRun: DriverRun | null = null;
  const stopBar = (): void => {
    barRun?.cancel();
    barRun = null;
  };
  life.add(stopBar);

  /// La corsa della tacca da dov'è la pastiglia a `ty`: il fattore segue la
  /// velocità, quindi a corsa ferma è 1. Sta tutta nei fotogrammi chiave dello
  /// pseudo-elemento: niente variabile CSS riscritta a ogni fotogramma.
  /// Ripresa a metà corsa parte dalla velocità di adesso, senza scatto.
  const stretchBar = (ty: number): void => {
    stopBar();
    const from = y.get();
    if (Math.abs(ty - from) < 0.5) return;
    const velocity = y.velocity();
    const { values, duration } = sampleSpring(springFor(spring, motionLevel() === "calm"), { from, to: ty, velocity }, SAMPLE_MS);
    const frames = values.map((value, index) => {
      const travelled = index === 0 && velocity !== 0
        ? Math.abs(velocity) * SAMPLE_MS
        : Math.abs((values[index + 1] ?? value) - (values[index - 1] ?? value)) / 2;
      const stretch = Math.min(BAR_STRETCH_MAX, travelled * BAR_STRETCH);
      return { transform: `scaleY(${1 + stretch})` };
    });
    barRun = motionDriver().play(glide, frames, { duration, delay: 0, easing: "linear", pseudo: "::before" }, () => {
      barRun = null;
    });
  };

  const hide = (clearPending = true): void => {
    stopBar();
    active = false;
    currentTarget = null;
    if (clearPending) pendingTarget = null;
    x.stop();
    y.stop();
    w.stop();
    h.stop();
    glide.style.opacity = "0";
  };

  const to = (target: HTMLElement | null, callOptions?: { instant?: boolean }): void => {
    if (disposed) return;
    if (!target) {
      hide(true);
      return;
    }
    pendingTarget = target;
    if (!track.isConnected || isHidden(target)) {
      hide(false);
      return;
    }
    // Misura una sola volta per spostamento: nessun `onUpdate` legge il layout.
    // Preferisce le coordinate di layout (`offsetLeft`/`offsetTop`) rispetto al
    // binario, così una FLIP in corso sul bersaglio non lascia la pastiglia sul
    // rettangolo di passaggio; ripiega su `getBoundingClientRect` dove
    // `offsetParent` non raggiunge il binario (es. test senza layout).
    const view = glide.ownerDocument.defaultView;
    const cs = view && typeof view.getComputedStyle === "function" ? view.getComputedStyle(glide) : null;
    const baseLeft = cs ? parseFloat(cs.left) || 0 : 0;
    const baseTop = cs ? parseFloat(cs.top) || 0 : 0;
    const laid = layoutRelativeTo(track, target);
    let tx: number;
    let ty: number;
    let tw: number;
    let th: number;
    if (laid) {
      tx = laid.x - baseLeft;
      ty = laid.y - baseTop;
      tw = laid.w;
      th = laid.h;
    } else {
      const tr = track.getBoundingClientRect();
      const r = target.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) {
        hide(false);
        return;
      }
      tx = r.left - tr.left + track.scrollLeft - baseLeft;
      ty = r.top - tr.top + track.scrollTop - baseTop;
      tw = r.width;
      th = r.height;
    }

    currentTarget = target;
    if (track.offsetWidth > 0 || track.offsetHeight > 0) {
      lastTrackW = track.offsetWidth;
      lastTrackH = track.offsetHeight;
    }
    targetW = tw;
    targetH = th;
    glide.style.transformOrigin = "0 0";
    if (glide.style.width !== `${tw}px`) glide.style.width = `${tw}px`;
    if (glide.style.height !== `${th}px`) glide.style.height = `${th}px`;
    // Lo stesso bersaglio, nello stesso punto: chi si riallinea al suo stato
    // (una vista che ripete il valore appena scelto) non tronca a metà la
    // corsa in volo. Se il bersaglio si è mosso, il salto resta.
    const same = active && target === goal.target && tx === goal.x && ty === goal.y && tw === goal.w && th === goal.h;
    goal = { target, x: tx, y: ty, w: tw, h: th };
    if (same) return;
    const snap = !active || callOptions?.instant === true || motionLevel() === "reduced" || motionDriver().instant;
    active = true;
    glide.style.opacity = "1";
    if (snap) {
      stopBar();
      painting = true;
      x.jump(tx);
      y.jump(ty);
      w.jump(tw);
      h.jump(th);
      painting = false;
      paint();
    } else {
      // La misura nuova è già sullo stile: la scala si ridipinge subito sulla
      // larghezza di adesso, perché fino al primo fotogramma non si veda quella
      // d'arrivo.
      paint();
      if (options?.bar) stretchBar(ty);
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
  if (options?.observe !== false && typeof ResizeObserver !== "undefined") {
    const observer = new ResizeObserver((entries) => {
      if (disposed || !pendingTarget) return;
      // La stessa scatola di `to` (`offsetWidth`, bordi e imbottitura
      // compresi): con `contentRect` un binario imbottito sembrerebbe sempre
      // ridimensionato, e ogni avviso farebbe saltare la pastiglia a metà corsa.
      const entry = entries?.[0];
      const border = entry?.borderBoxSize?.[0];
      const rect = entry?.contentRect;
      const rw = border ? border.inlineSize : rect ? rect.width : track.offsetWidth;
      const rh = border ? border.blockSize : rect ? rect.height : track.offsetHeight;
      if (rw === 0 && rh === 0) return;
      const resized = lastTrackW >= 0 && (Math.abs(rw - lastTrackW) > 1 || Math.abs(rh - lastTrackH) > 1);
      lastTrackW = rw;
      lastTrackH = rh;
      if (!active || resized) to(pendingTarget, { instant: true });
    });
    observer.observe(track);
    life.add(() => observer.disconnect());
  }

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    active = false;
    currentTarget = null;
    pendingTarget = null;
    life.close();
  };

  return { to, dispose };
}
