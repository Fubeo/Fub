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
import { animate, exitGhost, halt, motionLevel } from "../../moto";
import { focusableElements } from "../../ui/a11y";
import { keepFieldHistory } from "../../ui/field-history";
import { openLifetime, type Lifetime } from "../../ui/lifetime";
import { dismissTooltip } from "../../ui/tooltip";
import { composingKey } from "../ime";
import { keepsFocus, staysOpen } from "../held-outside";
import { bornFrom, onWindowControls } from "../layers";
import { adopt } from "../owned";
import { heldIn, keepTyped, watchTyped } from "../typed";
import { isTab } from "../sign-key";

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
  /// Ciò che si è scritto e non confermato ferma chi porta via la pagina
  /// (`kit/typed.ts`). Si chiede: molti riquadri scrivono mentre si batte.
  readonly typed?: true;
  /// Dopo Esc: torna a chi aveva aperto (un modulo aperto da un elenco).
  readonly back?: () => void;
  /// Alla chiusura, in qualunque modo; `hadFocus` dice se il fuoco era
  /// ancora nel riquadro, cioè se si è perso con lui e non è andato altrove.
  readonly done?: (hadFocus: boolean) => void;
  /// Dove nasce; di serie `#app`, poi il `body`.
  readonly host?: HTMLElement;
  /// La vita di chi lo apre: quando finisce, il riquadro si chiude.
  readonly lifetime?: Lifetime;
}

interface Open {
  readonly el: HTMLElement;
  readonly anchor: HTMLElement | null;
  readonly done?: (hadFocus: boolean) => void;
  /// I suoi ascoltatori, e il legame con la vita di chi l'ha aperto.
  readonly own: Lifetime;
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
  o.own.close();
  if (o.anchor) {
    o.anchor.setAttribute("aria-expanded", "false");
    if (refocus && o.anchor.isConnected) o.anchor.focus({ preventScroll: true });
  }
  // Esce come immagine: il riquadro vero se ne va subito, così durante la
  // dissolvenza niente fuoco, tasti o clic gli arrivano più.
  const el = o.el;
  if (motionLevel() !== "reduced") exitGhost(el, { to: { opacity: 0 }, duration: 90, easing: "ease", whenReduced: "none" });
  // L'immagine d'uscita ha letto la posa a metà dell'ingresso: ora la corsa
  // d'ingresso si ferma, anche quando l'uscita non c'è (moto ridotto,
  // riquadro già staccato).
  halt(el);
  const hadFocus = el.contains(el.ownerDocument.activeElement);
  el.remove();
  o.done?.(hadFocus);
}

/// Chiude il riquadro aperto se è nato da un comando dentro `root`, o vive
/// dentro `root`: chi smonta una barra o un pannello non lascia riquadri orfani.
export function officePopOffWithin(root: Node): void {
  const o = now;
  if (o && (root.contains(o.el) || (o.anchor !== null && root.contains(o.anchor)))) officePopOff();
}

/// Apre un riquadro sotto (o sopra) `anchor` e lo riempie con `fill`. Lo
/// stesso comando lo richiude: allora restituisce `null`, e lo restituisce anche
/// se il riquadro aperto adesso tiene del testo non confermato: resta quello, con
/// l'avviso. `fill` riceve anche la
/// vita del riquadro, per ciò che deve finire quando si chiude.
export function officePop(anchor: HTMLElement, fill: (el: HTMLElement, own: Lifetime) => void, o: OfficePopOptions = {}): HTMLElement | null {
  // Un componente già chiuso non apre niente, e non chiude il riquadro altrui.
  if (o.lifetime?.closed) return null;
  const typed = now && heldIn(now.el);
  if (typed) {
    keepTyped(typed);
    return null;
  }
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
  bornFrom(el, anchor);
  const own = openLifetime();
  if (o.typed) own.add(watchTyped(el, () => o.label ?? "").stop);
  fill(el, own);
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
  const anchored = o.at ? null : anchor;
  animate(el, { from: { opacity: 0, y: up ? 5 : -5, scale: 0.96 }, spring: "snap", fadeRate: 1.6, whenReduced: "none" });
  const me: Open = { el, anchor: anchored, done: o.done, own };
  now = me;
  const view = doc.defaultView;
  if (view)
    own.listen(
      view,
      "pointerdown",
      (e) => {
        const t = e.target instanceof Element ? e.target : null;
        if (t && (el.contains(t) || anchored?.contains(t) || t.closest(".context-menu") || onWindowControls(t))) return;
        if (staysOpen(el, e)) return;
        officePopOff();
      },
      { capture: true },
    );
  // Il fuoco che esce verso un altro punto della pagina chiude il riquadro,
  // come un clic fuori. Senza destinazione la finestra ha perso il fuoco, e
  // tornerà qui; oppure gli è stato tolto, e lo dice il prossimo che lo
  // riceve (come `kit/popover.ts`).
  const holds = (t: Node): boolean => el.contains(t) || anchored?.contains(t) === true || (t instanceof Element && t.closest(".context-menu") !== null);
  const leave = (): void => {
    if (now === me) officePopOff();
  };
  let unbound = false;
  own.listen(el, "focusout", (e) => {
    const next = e.relatedTarget;
    if (!(next instanceof Node) || onWindowControls(next)) {
      unbound = true;
      return;
    }
    if (holds(next) || keepsFocus(own, el, next, leave)) return;
    leave();
  });
  own.listen(
    doc,
    "focusin",
    (e) => {
      if (!unbound || onWindowControls(e.target)) return;
      unbound = false;
      if (e.target instanceof Node && holds(e.target)) return;
      if (keepsFocus(own, el, e.target, leave)) return;
      leave();
    },
    { capture: true },
  );
  // Il riquadro sta in fondo all'app: Tab oltre il suo ultimo controllo (o
  // Maiusc+Tab prima del primo) porterebbe all'altro capo della pagina. Lo
  // chiude e torna al suo comando, come Tab in un elenco del simulatore.
  own.listen(el, "keydown", (e) => {
    if (!isTab(e) || e.defaultPrevented) return;
    const inside = focusableElements(el);
    const edge = e.shiftKey ? inside[0] : inside[inside.length - 1];
    // Il fuoco sul riquadro stesso (un clic sul suo fondo) vale un capo.
    if (inside.length > 0 && doc.activeElement !== edge && doc.activeElement !== el) return;
    e.preventDefault();
    const typed = heldIn(el);
    if (typed) keepTyped(typed);
    else officePopOff(true);
  });
  // Le sue coordinate sono quelle del comando all'apertura: la finestra che
  // cambia misura lo staccherebbe da lui.
  // Non quando si scrive in un suo campo: sul telefono la tastiera che sale
  // ridimensiona la finestra.
  if (view)
    own.listen(view, "resize", () => {
      const a = doc.activeElement;
      const scrive = a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement || (a instanceof HTMLElement && a.isContentEditable);
      if ((scrive && el.contains(a)) || heldIn(el)) return;
      leave();
    });
  if (o.lifetime) {
    const release = adopt(o.lifetime, () => {
      if (now === me) officePopOff();
    });
    own.add(release);
  }
  if (now !== me) return null;
  anchored?.setAttribute("aria-expanded", "true");
  own.listen(el, "keydown", (e) => {
    if (e.key === "Escape" || o.keys) return;
    keepFieldHistory(e);
    e.stopPropagation();
  });
  // Esc chiude anche col fuoco sul comando che l'ha aperto, o rimasto fuori
  // (`focus: false`): il tasto si ascolta sulla pagina, non solo sul
  // riquadro. Esc che chiude una composizione (IME) la annulla e basta.
  own.listen(doc, "keydown", (e) => {
    if (e.key !== "Escape" || composingKey(e)) return;
    const t = e.target instanceof Node ? e.target : null;
    const ours = t !== null && (el.contains(t) || anchored?.contains(t) === true);
    if (!ours && o.focus !== false) return;
    if (t !== null && t instanceof Element && t.closest(".context-menu")) return;
    // Una finestra aperta sopra (col fuoco fuori dal riquadro) chiude lei.
    if (!ours && t instanceof Element && t.closest('[role="dialog"], [role="alertdialog"], [aria-modal="true"]')) return;
    // Un Esc chiude una cosa sola: nemmeno gli altri ascoltatori della pagina
    // (una trappola del fuoco è anche lei sul documento, in cattura).
    e.stopImmediatePropagation();
    officePopOff(true);
    o.back?.();
  }, { capture: true });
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
