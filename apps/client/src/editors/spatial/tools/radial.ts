// Il menu radiale v30c (Piano 8 T17, T18, T21): un anello SVG di otto spicchi
// con gli angoli tondi attorno al centro, arco esterno a sinistra per i colori,
// arco esterno a destra per gli spessori, pillola in cima, entrata con molle e
// scelta con bolla a gelatina (`radial-scelta.ts`).
//
// Si usa sia «premi, trascina, lascia» sia «aperto» (clic o tastiera); mantiene
// intatti ruoli ARIA (`role="menu"`, `menuitem`, `menuitemradio`), cifre del
// tastierino 1–9, frecce, Tab sugli archi, `[` `]` per lo spessore, `X` per
// riempimento/contorno e tasto destro / Maiusc+F10 per fissare una casella.

import { trapFocus } from "../../../ui/a11y";
import { iconEl } from "../../../ui/icons";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";
import { closeContextMenu } from "../../../ui/menu";
import { animate } from "../../../moto";
import {
  SVR_G,
  svrAngIn,
  svrClampCenter,
  svrDonut,
  svrDot,
  svrF,
  svrPos,
  svrPt,
  svrTile,
} from "./radial-forma";
import {
  animateRadialCloseGhost,
  animateRadialPicked,
  animateRadialPulse,
  showRadialFlash,
} from "./radial-scelta";

const SVG_NS = "http://www.w3.org/2000/svg";

/// Le otto direzioni, dall'alto in senso orario: l'ordine delle voci.
export const DIRECTIONS = ["n", "ne", "e", "se", "s", "sw", "w", "nw"] as const;
export type Direction = (typeof DIRECTIONS)[number];

/// Il cerchio di mezzo, dove la direzione non vale ancora.
export const DEAD_PX = 28;
/// Il menu contestuale che il sistema manda dietro al tasto laterale della
/// penna, mentre è premuto o appena lasciato, o dietro al tasto del menu
/// che l'ha aperto, non chiude il menu.
const ECHO_MS = 500;

/// Le cifre del tastierino, per direzione.
const DIGITS: Readonly<Record<string, Direction | "close">> = {
  "8": "n",
  "9": "ne",
  "6": "e",
  "3": "se",
  "2": "s",
  "1": "sw",
  "4": "w",
  "7": "nw",
  "5": "close",
};

/// Una voce dell'anello interno (8 direzioni).
export interface RadialItem {
  /// Il nome, che il lettore di schermo legge e il menu scrive sopra di sé.
  readonly label: string;
  /// Un'icona registrata (`ui/icons.ts`).
  readonly icon?: string;
  /// Un campione di colore, con la forma che lo distingue senza colore.
  readonly swatch?: { readonly color: string };
  /// La scorciatoia del comando fuori dal menu, scritta come si preme.
  readonly hint?: string;
  /// Dettaglio secondario nella pillola (es. nome del passo di Annulla o esadecimale).
  readonly detail?: string;
  /// Motivo per cui la voce è spenta (mostrato in `.draw-radial-warn`).
  readonly why?: string;
  /// La voce c'è ma adesso non fa niente.
  readonly disabled?: boolean;
  /// La voce tiene aperto il menu (es. Annulla, Ripeti) quando cliccata.
  readonly stay?: boolean;
  /// Voce attualmente attiva (es. strumento o colore in uso).
  readonly active?: boolean;
  /// Id della casella fissabile (`t0..t2`, `c0..c2`).
  readonly slot?: string;
  /// Vero se la casella è fissata con puntina.
  readonly pinned?: boolean;
  /// Testo della pillola al centro dopo la scelta (`[titolo, dettaglio]`).
  readonly flash?: readonly [string, string];
  readonly run: () => void;
}

/// Una voce sugli archi esterni (sinistra: colori / Altri colori / F&S; destra: spessori).
export interface RadialOuterItem {
  readonly key: string;
  readonly kind: "color" | "width" | "more" | "fs";
  readonly label: string;
  readonly detail?: string;
  readonly color?: string;
  readonly widthPx?: number;
  readonly active?: boolean;
  readonly stay?: boolean;
  readonly noFlash?: boolean;
  readonly flash?: readonly [string, string];
  readonly fillColor?: string;
  readonly strokeColor?: string;
  readonly target?: "fill" | "stroke";
  readonly run: () => void;
}

/// Il puntatore ancora giù che ha aperto il menu: il menu lo segue.
export interface RadialPointer {
  readonly pointerType: string;
  /// L'identità del puntatore, se la si conosce.
  readonly pointerId: number | null;
}

export interface RadialOptions {
  /// Il nome del menu.
  readonly label: string;
  /// Ciò che vale adesso, nel mezzo: un'icona e un colore.
  readonly center?: { readonly icon?: string; readonly color?: string };
  /// Il puntatore che l'ha aperto, se è ancora giù.
  readonly held?: RadialPointer | null;
  /// Aperto dalla tastiera: il nome sopra il menu segue il fuoco da subito.
  readonly keyboard?: boolean;
  /// Arco esterno a sinistra (colori, Altri colori…, Riempimento/Contorno).
  readonly leftArc?: readonly RadialOuterItem[];
  /// Arco esterno a destra (spessori preferiti).
  readonly rightArc?: readonly RadialOuterItem[];
  /// Tasto destro o Maiusc+F10 su una casella fissabile.
  readonly onPin?: (slot: string) => void;
  /// `[` (-1) o `]` (+1) col radiale aperto.
  readonly onStepWidth?: (dir: -1 | 1) => void;
  /// `X` (invert=false) o `Maiusc+X` (invert=true) nel Completo.
  readonly onSwapTarget?: (invert: boolean) => void;
  /// Il puntatore che l'ha aperto si è alzato, all'ora dell'evento.
  readonly onRelease?: (at: number) => void;
  /// Il menu si è chiuso, con una voce o senza.
  readonly onClose?: () => void;
  /// La vita della vista che apre il radiale: chiusa a metà, toglie la bolla, l'immagine
  /// ferma e la pillola ancora in volo.
  readonly lifetime?: Lifetime;
  /// Un avviso nella didascalia finché non si indica una voce: per esempio che le
  /// caselle sono tutte fissate e lo strumento di adesso non ha trovato posto.
  readonly note?: string;
}

export interface Radial {
  /// Lo strato del menu, sopra la finestra.
  readonly element: HTMLElement;
  close(): void;
}

interface PlacedOuter {
  readonly item: RadialOuterItem;
  readonly side: "left" | "right";
  readonly a: number;
  readonly s0: number;
  readonly s1: number;
  readonly button: HTMLButtonElement;
}

/// Il menu aperto, se c'è: uno alla volta.
let opened: { readonly lifetime: Lifetime; readonly close: () => void; readonly closeSilent: () => void } | null = null;
/// La pulizia del fantasma di chiusura in corso, per rimuoverlo subito a una riapertura.
let activeGhostCleanup: (() => void) | null = null;

function clearActiveGhost(): void {
  const fn = activeGhostCleanup;
  activeGhostCleanup = null;
  fn?.();
}

function trackGhost(cleanup: () => void): void {
  clearActiveGhost();
  activeGhostCleanup = cleanup;
}

/// La direzione di uno spostamento sullo schermo, `dx` a destra e `dy` in
/// basso: l'indice in [`DIRECTIONS`].
export function sectorOf(dx: number, dy: number): number {
  const turn = Math.atan2(dx, -dy) / (Math.PI / 4);
  return ((Math.round(turn) % 8) + 8) % 8;
}

/// Il punto dove sta il centro del menu chiesto in `x`, `y` (regola v30c `svrClampCenter`).
export function radialCenter(x: number, y: number, width: number, height: number): readonly [number, number] {
  return svrClampCenter(x, y, width, height);
}

function makeRainbowSvg(r: number): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", `${-r - 1} ${-r - 1} ${(r + 1) * 2} ${(r + 1) * 2}`);
  svg.setAttribute("width", String(r * 2));
  svg.setAttribute("height", String(r * 2));
  svg.setAttribute("aria-hidden", "true");
  const cols = ["#d55e00", "#e69f00", "#f0e442", "#009e73", "#56b4e9", "#0072b2", "#cc79a7"];
  cols.forEach((c, i) => {
    const a0 = (i * 360) / cols.length;
    const a1 = ((i + 1) * 360) / cols.length + 0.6;
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", `M0 0L${svrPt(svrPos(a0, r))}A${r} ${r} 0 0 1 ${svrPt(svrPos(a1, r))}Z`);
    path.setAttribute("fill", c);
    svg.append(path);
  });
  const plus = document.createElementNS(SVG_NS, "path");
  plus.setAttribute("class", "draw-radial-plus");
  plus.setAttribute("d", "M0 -3.2V3.2M-3.2 0H3.2");
  svg.append(plus);
  return svg;
}

/// Apre il menu in `x`, `y` sullo schermo, con le otto voci dall'alto in
/// senso orario; `null` lascia vuoto un posto.
export function openRadial(x: number, y: number, items: readonly (RadialItem | null)[], options: RadialOptions): Radial {
  opened?.closeSilent();
  clearActiveGhost();
  closeContextMenu();
  const lifetime = openLifetime();
  const [cx, cy] = radialCenter(x, y, window.innerWidth, window.innerHeight);

  const layer = document.createElement("div");
  layer.className = "draw-radial";
  const at = document.createElement("div");
  at.className = "draw-radial-at draw-radial-ring";
  at.setAttribute("role", "menu");
  at.setAttribute("aria-label", options.label);
  at.tabIndex = -1;
  at.style.left = `${cx}px`;
  at.style.top = `${cy}px`;
  const body = document.createElement("div");
  body.className = "draw-radial-body";
  at.append(body);
  layer.append(at);

  // --- La forma SVG v30c (320×320, anello + spicchi + archi + tacca) ----------

  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "draw-radial-svg");
  svg.setAttribute("viewBox", "-160 -160 320 320");
  svg.setAttribute("aria-hidden", "true");

  const shadowGroup = document.createElementNS(SVG_NS, "g");
  shadowGroup.setAttribute("class", "draw-radial-rs");

  const donut = document.createElementNS(SVG_NS, "path");
  donut.setAttribute("class", "draw-radial-donut");
  donut.setAttribute("fill-rule", "evenodd");
  donut.setAttribute("d", svrDonut(SVR_G.r0, SVR_G.r1));
  shadowGroup.append(donut);

  const well = document.createElementNS(SVG_NS, "circle");
  well.setAttribute("class", "draw-radial-well");
  well.setAttribute("r", String(SVR_G.r0 + 0.5));
  shadowGroup.append(well);

  const leftItems = options.leftArc ?? [];
  const rightItems = options.rightArc ?? [];

  const leftAngles: { s0: number; s1: number; a: number }[] = [];
  if (leftItems.length > 0) {
    const hasMore = leftItems.some((o) => o.kind === "more");
    const hasFs = leftItems.some((o) => o.kind === "fs");
    const gaps = (hasMore ? 1 : 0) + (hasFs ? 1 : 0);
    const span = leftItems.length * SVR_G.stepL + gaps * SVR_G.sp;
    let cursor = 270 - span / 2;
    for (const o of leftItems) {
      if (o.kind === "fs") cursor += SVR_G.sp;
      const s0 = cursor;
      const s1 = cursor + SVR_G.stepL;
      leftAngles.push({ s0, s1, a: s0 + SVR_G.stepL / 2 });
      cursor = s1;
      if (o.kind === "more") cursor += SVR_G.sp;
    }
    const band = document.createElementNS(SVG_NS, "path");
    band.setAttribute("class", "draw-radial-band");
    band.setAttribute(
      "d",
      svrTile(SVR_G.r2, SVR_G.r3, leftAngles[0]!.s0 - 1.6, leftAngles[leftAngles.length - 1]!.s1 + 1.6, 0, 12.5, 12.5),
    );
    shadowGroup.append(band);
  }

  const rightAngles: { s0: number; s1: number; a: number }[] = [];
  if (rightItems.length > 0) {
    const n = rightItems.length;
    for (let i = 0; i < n; i++) {
      const s0 = 90 - (n * SVR_G.stepR) / 2 + SVR_G.stepR * i;
      const s1 = s0 + SVR_G.stepR;
      rightAngles.push({ s0, s1, a: s0 + SVR_G.stepR / 2 });
    }
    const band = document.createElementNS(SVG_NS, "path");
    band.setAttribute("class", "draw-radial-band");
    band.setAttribute(
      "d",
      svrTile(SVR_G.r2, SVR_G.r3, rightAngles[0]!.s0 - 1.6, rightAngles[rightAngles.length - 1]!.s1 + 1.6, 0, 12.5, 12.5),
    );
    shadowGroup.append(band);
  }

  const hubBg = document.createElementNS(SVG_NS, "circle");
  hubBg.setAttribute("class", "draw-radial-hub-bg");
  hubBg.setAttribute("r", String(SVR_G.hub));
  shadowGroup.append(hubBg);

  svg.append(shadowGroup);

  // Gli otto spicchi di evidenziazione (.draw-radial-hw)
  const tileHighlights: SVGPathElement[] = DIRECTIONS.map((_, index) => {
    const a = index * 45;
    const hw = document.createElementNS(SVG_NS, "path");
    hw.setAttribute("class", "draw-radial-hw");
    hw.setAttribute("d", svrTile(SVR_G.r0 + 3, SVR_G.r1 - 3, a - 22.5, a + 22.5, 4, 10, 6));
    svg.append(hw);
    return hw;
  });

  // La tacca verde che ruota verso la voce indicata
  const notch = document.createElementNS(SVG_NS, "path");
  notch.setAttribute("class", "draw-radial-notch");
  notch.setAttribute("d", "M0 -26.2L-3.2 -23L3.2 -23Z");
  svg.append(notch);

  body.append(svg);

  // --- Pillola e centro ------------------------------------------------------

  const caption = document.createElement("div");
  caption.className = "draw-radial-caption";
  caption.setAttribute("aria-hidden", "true");
  const center = document.createElement("div");
  center.className = "draw-radial-center";
  center.setAttribute("aria-hidden", "true");
  if (options.center?.color !== undefined) center.style.setProperty("--radial-color", options.center.color);
  const paintCenter = (iconName: string | undefined, color: string | undefined) => {
    center.replaceChildren();
    const col = color ?? options.center?.color;
    if (col !== undefined) center.style.setProperty("--radial-color", col);
    const glyph = iconName === undefined ? null : iconEl(iconName);
    if (glyph !== null) center.append(glyph);
  };
  paintCenter(options.center?.icon, options.center?.color);
  body.append(center);
  at.append(caption);

  // --- Le otto voci dell'anello interno --------------------------------------

  const disabledInner: boolean[] = [];
  const buttons: (HTMLButtonElement | null)[] = [];
  DIRECTIONS.forEach((direction, index) => {
    const item = items[index] ?? null;
    if (item === null) {
      buttons.push(null);
      disabledInner.push(true);
      return;
    }
    const control = document.createElement("button");
    control.type = "button";
    control.className = "draw-radial-item";
    control.dataset.direction = direction;
    if (item.active) control.dataset.on = "";
    control.setAttribute("role", "menuitem");
    control.setAttribute("aria-label", item.label);
    control.tabIndex = -1;
    const digit = Object.keys(DIGITS).find((key) => DIGITS[key] === direction)!;
    control.setAttribute("aria-keyshortcuts", digit);
    const [px, py] = svrPos(index * 45, SVR_G.ic);
    control.style.left = `${svrF(px)}px`;
    control.style.top = `${svrF(py)}px`;
    if (item.icon !== undefined) {
      const icon = iconEl(item.icon);
      if (icon !== null) control.append(icon);
    } else if (item.swatch !== undefined) {
      const frame = document.createElement("span");
      frame.className = "draw-swatch-frame";
      frame.dataset.shape = "circle";
      const chip = document.createElement("span");
      chip.className = "draw-swatch";
      chip.style.setProperty("--swatch", item.swatch.color);
      frame.append(chip);
      control.append(frame);
    }
    if (item.pinned) {
      const pinBadge = document.createElement("span");
      pinBadge.className = "draw-radial-pin";
      pinBadge.setAttribute("aria-hidden", "true");
      control.append(pinBadge);
    }
    const empty = !item.icon && item.swatch === undefined;
    const disabled = item.disabled === true || empty;
    disabledInner.push(disabled);
    if (disabled) control.setAttribute("aria-disabled", "true");
    control.addEventListener("click", () => activateInner(index, false));
    control.addEventListener("contextmenu", (event) => {
      if (item.slot && options.onPin) {
        event.preventDefault();
        event.stopPropagation();
        options.onPin(item.slot);
      }
    });
    control.addEventListener("pointerenter", (event) => {
      if (held === null && event.pointerType !== "touch") pointInner(index);
    });
    control.addEventListener("pointerleave", () => {
      if (held === null && hotInner === index) pointInner(null);
    });
    control.addEventListener("focus", () => {
      focusedInner = index;
      focusedOuter = null;
      show();
    });
    body.append(control);
    buttons.push(control);
  });

  // --- Gli archi esterni (sinistra: colori, destra: spessori) ----------------

  const outerPlaced: PlacedOuter[] = [];
  const mountOuter = (list: readonly RadialOuterItem[], angles: readonly { s0: number; s1: number; a: number }[], side: "left" | "right") => {
    list.forEach((o, i) => {
      const ang = angles[i]!;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "draw-radial-arc-item";
      btn.dataset.arc = side;
      btn.dataset.outer = String(outerPlaced.length);
      if (o.active) btn.dataset.on = "";
      btn.setAttribute("role", "menuitemradio");
      btn.setAttribute("aria-checked", String(Boolean(o.active)));
      btn.setAttribute("aria-label", o.label);
      btn.tabIndex = -1;
      const [px, py] = svrPos(ang.a, SVR_G.oc);
      btn.style.left = `${svrF(px)}px`;
      btn.style.top = `${svrF(py)}px`;

      if (o.kind === "more") {
        btn.append(makeRainbowSvg(6.5));
      } else if (o.kind === "width") {
        const dot = document.createElement("span");
        dot.className = "draw-radial-wdot";
        const diam = svrF(svrDot(o.widthPx ?? 2));
        dot.style.setProperty("--d", `${diam}px`);
        btn.append(dot);
      } else if (o.kind === "fs") {
        const pair = document.createElement("span");
        pair.className = "draw-radial-fs";
        pair.style.setProperty("--c1", o.fillColor ?? "transparent");
        pair.style.setProperty("--c2", o.strokeColor ?? "currentColor");
        btn.append(pair);
      } else {
        const chip = document.createElement("span");
        chip.className = o.color === "none" ? "draw-radial-sw draw-radial-sw-none" : "draw-radial-sw";
        if (o.color && o.color !== "none") chip.style.setProperty("--c", o.color);
        btn.append(chip);
      }

      const idx = outerPlaced.length;
      btn.addEventListener("click", () => activateOuter(idx));
      btn.addEventListener("pointerenter", (event) => {
        if (held === null && event.pointerType !== "touch") pointOuter(idx);
      });
      btn.addEventListener("pointerleave", () => {
        if (held === null && hotOuter === idx) pointOuter(null);
      });
      btn.addEventListener("focus", () => {
        focusedOuter = idx;
        focusedInner = null;
        show();
      });
      body.append(btn);
      outerPlaced.push({ item: o, side, a: ang.a, s0: ang.s0, s1: ang.s1, button: btn });
    });
  };
  mountOuter(leftItems, leftAngles, "left");
  mountOuter(rightItems, rightAngles, "right");

  const usable = (index: number): boolean => buttons[index] !== null && !disabledInner[index];

  // --- Stato visibile --------------------------------------------------------

  let hotInner: number | null = null;
  let hotOuter: number | null = null;
  let focusedInner: number | null = null;
  let focusedOuter: number | null = null;
  let keyed = options.keyboard === true;
  let held = options.held ?? null;
  let lifted = -Infinity;
  const born = performance.now();

  const renderCaption = (label: string, extra?: string, warn?: string) => {
    caption.replaceChildren();
    if (!label) return;
    caption.append(document.createTextNode(label));
    if (warn) {
      const span = document.createElement("span");
      span.className = "draw-radial-warn";
      span.textContent = warn;
      caption.append(document.createTextNode(" "), span);
    } else if (extra) {
      caption.append(document.createTextNode(` · ${extra}`));
    }
  };

  const show = (): void => {
    buttons.forEach((control, index) => {
      const isHot = index === hotInner;
      control?.toggleAttribute("data-hot", isHot);
      tileHighlights[index]!.classList.toggle("draw-radial-hw-hot", isHot && usable(index));
    });
    outerPlaced.forEach((entry, idx) => {
      entry.button.toggleAttribute("data-hot", idx === hotOuter);
    });

    if (hotOuter !== null) {
      const entry = outerPlaced[hotOuter]!;
      renderCaption(entry.item.label, entry.item.detail);
      notch.classList.add("draw-radial-notch-on");
      notch.setAttribute("transform", `rotate(${svrF(entry.a)})`);
      center.removeAttribute("data-pointing");
      if (entry.item.kind === "color" && entry.item.color) {
        paintCenter(options.center?.icon, entry.item.color);
      } else {
        paintCenter(options.center?.icon, options.center?.color);
      }
      return;
    }

    const namedInner = hotInner ?? (keyed ? focusedInner : null);
    const namedOuter = hotInner === null && keyed ? focusedOuter : null;

    if (namedOuter !== null) {
      const entry = outerPlaced[namedOuter]!;
      renderCaption(entry.item.label, entry.item.detail);
      notch.classList.add("draw-radial-notch-on");
      notch.setAttribute("transform", `rotate(${svrF(entry.a)})`);
      center.removeAttribute("data-pointing");
      return;
    }

    const item = namedInner === null ? null : items[namedInner];
    if (item === null || item === undefined) {
      if (options.note) renderCaption(options.note);
      else caption.textContent = "";
    } else if (disabledInner[namedInner!] && item.why) {
      renderCaption(item.label, undefined, item.why);
    } else {
      // Il dettaglio prima della scorciatoia: «Tratto» dopo Annulla, «in uso» sullo
      // strumento di adesso, come la didascalia del prototipo (`svg-v28.js:579`).
      renderCaption(item.label, item.detail ?? item.hint);
    }

    if (hotInner === null) {
      center.removeAttribute("data-pointing");
      notch.classList.remove("draw-radial-notch-on");
      paintCenter(options.center?.icon, options.center?.color);
    } else {
      center.dataset.pointing = DIRECTIONS[hotInner]!;
      notch.classList.add("draw-radial-notch-on");
      notch.setAttribute("transform", `rotate(${hotInner * 45})`);
      const hovered = items[hotInner];
      if (hovered && !disabledInner[hotInner]) {
        paintCenter(hovered.icon ?? options.center?.icon, hovered.swatch?.color ?? options.center?.color);
      } else {
        paintCenter(options.center?.icon, options.center?.color);
      }
    }
  };

  const pointInner = (index: number | null): void => {
    hotInner = index;
    hotOuter = null;
    show();
  };

  const pointOuter = (index: number | null): void => {
    hotOuter = index;
    hotInner = null;
    show();
  };

  const focusAtInner = (index: number): void => {
    buttons.forEach((control, i) => {
      if (control !== null) control.tabIndex = i === index ? 0 : -1;
    });
    outerPlaced.forEach((entry) => {
      entry.button.tabIndex = -1;
    });
    focusedInner = index;
    focusedOuter = null;
    buttons[index]?.focus();
    show();
  };

  const focusAtOuter = (index: number): void => {
    buttons.forEach((control) => {
      if (control !== null) control.tabIndex = -1;
    });
    outerPlaced.forEach((entry, i) => {
      entry.button.tabIndex = i === index ? 0 : -1;
    });
    focusedOuter = index;
    focusedInner = null;
    outerPlaced[index]?.button.focus();
    show();
  };

  const nextInner = (from: number, step: 1 | -1): number | null => {
    for (let i = 1; i <= DIRECTIONS.length; i++) {
      const index = (((from + step * i) % 8) + 8) % 8;
      if (usable(index)) return index;
    }
    return null;
  };

  // --- Scegliere e chiudere --------------------------------------------------

  let done = false;
  let closedWithChoice = false;
  let silentClose = false;
  const close = (): void => {
    if (done) return;
    done = true;
    if (opened?.lifetime === lifetime) opened = null;
    lifetime.close();
    options.onClose?.();
  };
  const closeSilent = (): void => {
    silentClose = true;
    close();
  };

  function activateInner(index: number, fromHeldRelease: boolean): void {
    if (done || !usable(index)) return;
    const item = items[index]!;
    if (item.stay && !fromHeldRelease) {
      item.run();
      const btn = buttons[index];
      if (btn) animateRadialPulse(btn);
      return;
    }
    closedWithChoice = true;
    const btn = buttons[index];
    const glyph = btn?.querySelector("svg") ?? null;
    trackGhost(animateRadialCloseGhost(at, document.body, `[data-direction="${DIRECTIONS[index]}"]`, options.lifetime));
    animateRadialPicked({
      tile: tileHighlights[index] ?? null,
      ...(options.lifetime ? { lifetime: options.lifetime } : {}),
      host: document.body,
      cx,
      cy,
      angleDeg: index * 45,
      outer: false,
      radius: SVR_G.ic,
      color: item.swatch?.color,
      isColorItem: item.swatch !== undefined,
      glyph,
    });
    if (item.flash) {
      showRadialFlash(document.body, item.flash[0], item.flash[1], cx, cy, options.lifetime);
    }
    close();
    item.run();
  }

  function activateOuter(index: number): void {
    const placed = outerPlaced[index];
    if (done || !placed) return;
    if (placed.item.stay) {
      placed.item.run();
      animateRadialPulse(placed.button, true);
      return;
    }
    closedWithChoice = true;
    trackGhost(animateRadialCloseGhost(at, document.body, `[data-outer="${index}"]`, options.lifetime));
    animateRadialPicked({
      ...(options.lifetime ? { lifetime: options.lifetime } : {}),
      host: document.body,
      cx,
      cy,
      angleDeg: placed.a,
      outer: true,
      radius: SVR_G.oc,
      color: placed.item.color,
      isColorItem: placed.item.kind === "color",
    });
    if (!placed.item.noFlash && placed.item.flash) {
      showRadialFlash(document.body, placed.item.flash[0], placed.item.flash[1], cx, cy, options.lifetime);
    }
    close();
    placed.item.run();
  }

  // --- Puntatore tenuto premuto ----------------------------------------------

  const ours = (event: PointerEvent): boolean =>
    held !== null && event.pointerType === held.pointerType && (held.pointerId === null || event.pointerId === held.pointerId);

  const aim = (event: PointerEvent): void => {
    const dx = event.clientX - cx;
    const dy = event.clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist < DEAD_PX) {
      pointInner(null);
      return;
    }
    if (outerPlaced.length > 0 && dist >= SVR_G.r1 + 2 && dist <= SVR_G.r3 + 22) {
      const a = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
      const found = outerPlaced.findIndex((entry) => svrAngIn(a, entry.s0, entry.s1));
      if (found >= 0) {
        pointOuter(found);
        return;
      }
    }
    pointInner(sectorOf(dx, dy));
  };

  lifetime.listen(
    document,
    "pointermove",
    (event) => {
      if (ours(event)) aim(event);
    },
    { capture: true },
  );

  const release = (event: PointerEvent): void => {
    if (!ours(event)) return;
    if (held!.pointerType === "pen") lifted = event.timeStamp;
    held = null;
    options.onRelease?.(event.timeStamp);
    if (event.type === "pointerup") aim(event);
    if (event.type === "pointerup" && hotOuter !== null) activateOuter(hotOuter);
    else if (event.type === "pointerup" && hotInner !== null && usable(hotInner)) activateInner(hotInner, true);
    else pointInner(null);
  };
  lifetime.listen(document, "pointerup", release, { capture: true });
  lifetime.listen(document, "pointercancel", release, { capture: true });

  lifetime.listen(layer, "pointerdown", (event) => {
    if (ours(event)) return;
    const target = event.target as Element;
    if (target.closest(".draw-radial-item, .draw-radial-arc-item") !== null) return;
    event.preventDefault();
    close();
  });

  lifetime.listen(layer, "contextmenu", (event) => {
    event.preventDefault();
    if (held !== null || event.timeStamp - lifted < ECHO_MS || event.timeStamp - born < ECHO_MS) return;
    close();
  });

  // Rotella ignorata mentre il radiale è aperto (T18).
  lifetime.listen(
    layer,
    "wheel",
    (event) => {
      event.preventDefault();
      event.stopPropagation();
    },
    { passive: false },
  );

  lifetime.listen(window, "resize", close);
  lifetime.listen(window, "blur", close);

  // --- Tastiera (cifre 1–9, frecce, Tab sugli archi, [ ], X, F10/Menu) -------

  lifetime.listen(at, "keydown", (event) => {
    const from = focusedInner ?? -1;
    const digit = event.code.startsWith("Numpad") ? DIGITS[event.code.slice(6)] : DIGITS[event.key];
    if (digit !== undefined && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      if (digit === "close") close();
      else {
        const index = DIRECTIONS.indexOf(digit);
        if (usable(index)) activateInner(index, false);
        else if (buttons[index] !== null) {
          keyed = true;
          buttons[index]!.focus();
        }
      }
      return;
    }

    if (event.key === "Tab") {
      const all: ({ kind: "inner"; idx: number } | { kind: "outer"; idx: number })[] = [];
      buttons.forEach((b, i) => {
        if (b !== null) all.push({ kind: "inner", idx: i });
      });
      outerPlaced.forEach((_, i) => all.push({ kind: "outer", idx: i }));
      if (all.length === 0) return;
      event.preventDefault();
      keyed = true;
      const curPos = all.findIndex((entry) =>
        entry.kind === "inner" ? entry.idx === focusedInner : entry.idx === focusedOuter,
      );
      const nextEntry = all[(curPos + (event.shiftKey ? -1 : 1) + all.length) % all.length]!;
      if (nextEntry.kind === "inner") focusAtInner(nextEntry.idx);
      else focusAtOuter(nextEntry.idx);
      return;
    }

    if ((event.key === "[" || event.key === "]") && options.onStepWidth) {
      event.preventDefault();
      options.onStepWidth(event.key === "]" ? 1 : -1);
      return;
    }

    if ((event.key === "x" || event.key === "X") && options.onSwapTarget) {
      event.preventDefault();
      options.onSwapTarget(event.shiftKey);
      return;
    }

    if ((event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) && focusedInner !== null) {
      const slot = items[focusedInner]?.slot;
      if (slot && options.onPin) {
        event.preventDefault();
        options.onPin(slot);
      }
      return;
    }

    let to: number | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") to = nextInner(from < 0 ? 7 : from, 1);
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") to = nextInner(from < 0 ? 0 : from, -1);
    else if (event.key === "Home") to = nextInner(7, 1);
    else if (event.key === "End") to = nextInner(0, -1);
    else return;
    event.preventDefault();
    keyed = true;
    if (to !== null) focusAtInner(to);
  });

  document.body.append(layer);
  lifetime.add(() => {
    if (!closedWithChoice && !silentClose && layer.isConnected) {
      trackGhost(animateRadialCloseGhost(at, document.body, null));
    }
    layer.remove();
  });
  // Entrata v30c (`svg-v28.js` 603–607): strato `opacity 0→1` con `soft`,
  // anello `scale 0.8→1` con `soft`, pillola `translateY(-4px)→0` con `snap`,
  // gli otto spicchi `scale 0.6→1` e `opacity 0→1` sfalsati di 12 ms con `soft`
  // (`fill: "backwards"` garantito dal driver di `moto`). Col moto ridotto
  // niente molle né scala: comparsa immediata.
  animate(at, { from: { opacity: 0 }, spring: "soft", whenReduced: "none", lifetime });
  animate(body, { from: { scale: 0.8 }, spring: "soft", whenReduced: "none", lifetime });
  animate(caption, { from: { y: -4 }, spring: "snap", whenReduced: "none", lifetime });
  buttons.forEach((control, index) => {
    if (control === null) return;
    animate(control, {
      from: { scale: 0.6, opacity: 0 },
      spring: "soft",
      delay: index * 12,
      whenReduced: "none",
      lifetime,
    });
  });
  lifetime.add(trapFocus(at, close));
  const first = nextInner(7, 1);
  if (first === null) at.focus();
  else focusAtInner(first);
  opened = { lifetime, close, closeSilent };
  return { element: layer, close };
}

/// Chiude il menu radiale, se è aperto.
export function closeRadial(): void {
  opened?.close();
}
