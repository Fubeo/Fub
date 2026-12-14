// Il riquadro che nasce da un comando del vassoio: tavolozze, gallerie,
// piccoli moduli. Uno alla volta. È `ofPop`/`ofPopOff`/`ofPopNow` di
// `PLAN-ui/src/office.js` (righe 10-38) riga per riga.
//
// Non sta sopra `kit/popover.ts`, che pure chiude con Esc e col gesto fuori:
// quello si appende al `body` con la sua classe `kit-popover` (fondo, ombra e
// angoli suoi, che la pelle del vassoio non vuole), entra con `POP_ENTER` (140
// ms da 4 px, scala 0,98) ed esce con un'immagine che si rimpicciolisce. Il
// riquadro del vassoio entra con la molla `snap` da 5 px e scala 0,96 ed esce
// sfumando in 90 ms, e nasce dentro la radice dell'app (`#app`, come `app`
// nel simulatore) o dentro un ospite dato: la pagina del kit lo mostra dentro
// il suo stato.
import { animate, exitGhost, motionLevel } from "../../moto";
import { dismissTooltip } from "../../ui/tooltip";

export interface OfficePopOptions {
  /// Classi in più sul riquadro, oltre a `of-pop`.
  readonly cls?: string;
  readonly label?: string;
  /// Il rettangolo a cui ancorarsi invece dell'ancora (un punto del testo).
  readonly at?: DOMRect;
  /// Sopra l'ancora (`true`), sotto (`false`); di serie dove c'è posto.
  readonly up?: boolean;
  /// Centrato sull'ancora invece che allineato al suo inizio.
  readonly center?: boolean;
  /// Chi prende il fuoco all'apertura; `false` lo lascia dov'è.
  readonly focus?: string | false;
  /// Il riquadro lascia passare i tasti (un modulo con le sue scorciatoie).
  readonly keys?: boolean;
  /// Dopo Esc: torna a chi aveva aperto (un modulo aperto da un elenco).
  readonly back?: () => void;
  /// Alla chiusura, in qualunque modo.
  readonly done?: () => void;
  /// Dove nasce; di serie `#app`, poi il `body`.
  readonly host?: HTMLElement;
}

interface Open {
  readonly el: HTMLElement;
  readonly anchor: HTMLElement | null;
  readonly done?: () => void;
  readonly out: (e: PointerEvent) => void;
}

let now: Open | null = null;

const clamp = (v: number, lo: number, hi: number): number => Math.min(Math.max(v, lo), Math.max(lo, hi));
const FOCUSABLE = '[autofocus], [aria-checked="true"], [aria-pressed="true"], button, input';

/// Il riquadro aperto adesso, se c'è.
export function officePopNow(): HTMLElement | null {
  return now?.el ?? null;
}

/// Chiude il riquadro aperto; `refocus` riporta il fuoco al suo comando.
export function officePopOff(refocus = false): void {
  const o = now;
  if (!o) return;
  now = null;
  removeEventListener("pointerdown", o.out, true);
  if (o.anchor) {
    o.anchor.setAttribute("aria-expanded", "false");
    if (refocus && o.anchor.isConnected) o.anchor.focus({ preventScroll: true });
  }
  // Esce come immagine: il riquadro vero se ne va subito, così durante la
  // dissolvenza niente fuoco, tasti o clic gli arrivano più.
  const el = o.el;
  if (motionLevel() !== "reduced") exitGhost(el, { to: { opacity: 0 }, duration: 90, easing: "ease", whenReduced: "none" });
  el.remove();
  o.done?.();
}

/// Apre un riquadro sotto (o sopra) `anchor` e lo riempie con `fill`. Lo
/// stesso comando lo richiude: allora restituisce `null`.
export function officePop(anchor: HTMLElement, fill: (el: HTMLElement) => void, o: OfficePopOptions = {}): HTMLElement | null {
  const same = now !== null && now.anchor === anchor && !o.at;
  officePopOff();
  dismissTooltip(anchor);
  if (same) return null;
  const doc = anchor.ownerDocument;
  const host = o.host ?? doc.getElementById("app") ?? doc.body;
  const el = doc.createElement("div");
  el.className = o.cls ? `of-pop ${o.cls}` : "of-pop";
  el.setAttribute("role", "dialog");
  if (o.label) el.setAttribute("aria-label", o.label);
  el.tabIndex = -1;
  fill(el);
  host.append(el);

  const a = host.getBoundingClientRect();
  const b = o.at ?? anchor.getBoundingClientRect();
  const w = el.offsetWidth;
  const h = el.offsetHeight;
  const up = o.up ?? (b.bottom - a.top + h + 12 > a.height && b.top - a.top > h + 12);
  const x = clamp((o.center ? b.left + b.width / 2 - w / 2 : b.left) - a.left, 6, a.width - w - 6);
  const y = up ? b.top - a.top - h - 6 : b.bottom - a.top + 6;
  el.style.left = `${x}px`;
  el.style.top = `${clamp(y, 6, a.height - h - 6)}px`;
  el.style.transformOrigin = `${clamp(b.left + b.width / 2 - a.left - x, 0, w)}px ${up ? "100%" : "0"}`;
  animate(el, { from: { opacity: 0, y: up ? 5 : -5, scale: 0.96 }, spring: "snap", fadeRate: 1.6, whenReduced: "none" });

  const anchored = o.at ? null : anchor;
  const me: Open = {
    el,
    anchor: anchored,
    done: o.done,
    out: (e) => {
      const t = e.target instanceof Element ? e.target : null;
      if (t && (el.contains(t) || anchored?.contains(t) || t.closest(".context-menu"))) return;
      officePopOff();
    },
  };
  now = me;
  addEventListener("pointerdown", me.out, true);
  anchored?.setAttribute("aria-expanded", "true");
  el.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      officePopOff(true);
      o.back?.();
    } else if (!o.keys) e.stopPropagation();
  });
  if (o.focus !== false) {
    // Le parti del selettore in ordine di preferenza, non di documento: nel
    // simulatore `querySelector` prendeva la prima in pagina, e con «senza
    // colore» in testa il fuoco non andava mai sul colore scelto.
    const parts = (o.focus ?? FOCUSABLE).split(",");
    let f: HTMLElement | null = null;
    for (const part of parts) if ((f = el.querySelector<HTMLElement>(part.trim()))) break;
    (f ?? el).focus({ preventScroll: true });
  }
  return el;
}
