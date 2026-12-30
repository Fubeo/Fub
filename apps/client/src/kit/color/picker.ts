// Il selettore del colore del kit: in cima i colori consigliati (tondi, col
// nome), poi quelli del documento, i recenti e, se c'è, il tema; sotto il
// quadrato saturazione × valore, la striscia della tinta, quella dell'alfa, il
// codice in uno dei quattro modi e il contagocce.
//
// - **Il nome prima della tinta.** Ogni campione dice il suo nome nel
//   suggerimento e a chi ascolta, e quello scelto porta la spunta: un colore
//   non si riconosce soltanto dalla tinta (WCAG 1.4.1).
// - **Cursori veri.** Il quadrato e le strisce sono `role="slider"`, con le
//   frecce (Maiuscolo: dieci alla volta), Home e Fine; il quadrato dice i due
//   valori nel suo `aria-valuetext`.
// - **Due tempi.** Mentre si tira, `onInput` vede ogni colore; al rilascio, a
//   un campione, a Invio nel codice o a una freccia, `onChange` riceve quello
//   scelto. Chi disegna mostra il primo e scrive il secondo.
// - **Il contagocce** è quello del browser (`EyeDropper`) se c'è, altrimenti
//   quello che chi chiama offre; senza nessuno dei due non si mostra.
//
// I colori entrano ed escono come `#rrggbb` (o `#rrggbbaa`), `none` per
// nessun colore, `null` per una selezione mista. Il kit non ha testo suo: le
// parole arrivano in `text`.

import { identifier } from "../../ui/a11y";
import { icon, iconEl, registerIcon } from "../../ui/icons";
import type { Lifetime } from "../../ui/lifetime";
import { attachTooltip } from "../../ui/tooltip";
import { COLOR_FORMATS, formatColor, hsvToRgb, oklchOutsideScreen, parseColor, parseHex, rgbToHsv, toHexText, type ColorFormat, type Hsva } from "./model";
import { composingKey } from "../ime";

/// Un colore da scegliere con un clic, col suo nome.
export interface ColorChoice {
  readonly color: string;
  readonly name: string;
}

export interface ColorPickerText {
  /// Il quadrato, e come dice i suoi due valori (in percentuale).
  readonly area: string;
  readonly areaValue: (saturation: number, value: number) => string;
  readonly hue: string;
  readonly alpha: string;
  readonly format: string;
  readonly formats: Readonly<Record<ColorFormat, string>>;
  /// Il campo del codice, e che cosa dice quando non si legge.
  readonly code: string;
  readonly invalid: string;
  readonly eyedropper: string;
  readonly recommended: string;
  readonly documentColors: string;
  readonly recent: string;
  readonly theme: string;
  readonly none: string;
}

export interface ColorPickerTargets {
  readonly label: string;
  readonly active: "fill" | "stroke";
  readonly fillColor: string;
  readonly strokeColor: string;
  readonly fillLabel: string;
  readonly strokeLabel: string;
  readonly fillDisabled?: boolean;
  readonly fillDisabledReason?: string;
  readonly swapLabel: string;
  /// I tasti nel fumetto delle due schede e di «Scambia» (`data-tip="Riempimento|X alterna"`
  /// e `"Scambia|Maiusc X"` del prototipo): chi chiama li fa funzionare.
  readonly tastoAlterna?: string;
  readonly tastoScambia?: string;
  readonly onTarget: (target: "fill" | "stroke") => void;
  readonly onSwap: () => void;
}

export interface ColorPickerPaintType {
  readonly label: string;
  readonly active: "solid" | "linear" | "radial";
  readonly labels: { readonly solid: string; readonly linear: string; readonly radial: string };
  readonly onChange: (kind: "solid" | "linear" | "radial") => void;
  /// Con Lineare o Radiale, la barra della sfumatura e questa nota sotto le scelte
  /// (`.svc-grad`, svg-v28.js 189): chi scrive la sfumatura e dove si cambia.
  readonly nota?: string;
}

export interface ColorPickerOptions {
  value: string | null;
  text: ColorPickerText;
  recommended?: readonly ColorChoice[];
  documentColors?: readonly ColorChoice[];
  recent?: readonly ColorChoice[];
  theme?: readonly ColorChoice[];
  /// La striscia dell'alfa. Di serie no: i file del disegno scrivono
  /// l'opacità a parte.
  alpha?: boolean;
  /// «Nessuno» fra i campioni.
  allowNone?: boolean;
  /// Il quadrato, le strisce e il codice: un colore qualunque. Di serie sì;
  /// senza, si sceglie soltanto fra i campioni.
  free?: boolean;
  /// Il contagocce di chi chiama, quando il browser non ne ha uno.
  eyedropper?: () => Promise<string | null>;
  /// Un contagocce di chi chiama che vale **prima** di quello del browser (il
  /// disegno prende il colore da una sua forma, non dallo schermo), col tasto
  /// che lo apre nel fumetto (Piano 8 T16).
  contagocce?: { readonly pick: () => Promise<string | null>; readonly tasti?: string };
  /// Il modo del codice da cui partire e chi lo ricorda quando cambia (Piano 8 T16).
  formato?: { readonly value: ColorFormat; readonly onChange: (format: ColorFormat) => void };
  /// Che cosa dire quando un OKLCH scritto sta fuori dallo spazio dello schermo
  /// e il colore si porta dentro (Piano 8 T16).
  avvisoFuoriSchermo?: string;
  /// Mostra subito quell'avviso: per chi rifà il selettore dopo la scelta.
  fuoriSchermo?: boolean;
  /// Testata del Semplice (Piano 8 T16: «Colore / di ciò che disegni»).
  titolo?: { readonly heading: string; readonly subtitle?: string };
  /// Schede Riempimento / Contorno + Scambia del Completo (Piano 8 T16).
  bersagli?: ColorPickerTargets;
  /// Tipo pittura Pieno / Lineare / Radiale del Completo (Piano 8 T16).
  tipo?: ColorPickerPaintType;
  /// «Colore a piacere» apribile/chiudibile (Piano 8 T16).
  piacere?: { readonly label: string; readonly expanded: boolean; readonly onToggle?: (expanded: boolean) => void };
  /// Opacità 0–100 % trascinabile/scrivibile con anteprima su scacchiera (Piano 8 T16).
  /// `onChange` segue il trascinamento, `onCommit` arriva una volta a gesto finito.
  /// `min` è il minimo che il valore può avere, 0 se manca.
  opacita?: { readonly label: string; readonly value: number; readonly min?: number; readonly onChange: (pct: number) => void; readonly onCommit?: (pct: number) => void };
  /// Avviso contrasto basso sulla carta (< 3:1; Piano 8 T16).
  avvisoContrasto?: { readonly paperHex: string; readonly message: (ratio: string) => string; readonly active?: boolean };
  /// Nota sulla carta di notte (Piano 8 T16).
  notaCarta?: string;
  /// Pulsante «+» Salva come campione dentro «In questo disegno» (Piano 8 T16).
  aggiungiCampione?: { readonly label: string; readonly onAdd: () => void };
  /// Collegamento «Campioni ›» nella testata di «In questo disegno» (Piano 8 T16).
  campioniLink?: { readonly label: string; readonly onClick: () => void };
  /// Azioni in fondo nel Completo (Predefiniti, Scegli uguali…; Piano 8 T16).
  piede?: readonly { readonly label: string; readonly onClick: () => void }[];
  onInput?: (color: string) => void;
  /// `portato` è vero quando il codice scritto stava fuori dallo schermo.
  onChange: (color: string, portato?: boolean) => void;
  lifetime: Lifetime;
}

export interface ColorPicker {
  readonly element: HTMLElement;
  value(): string | null;
  /// Scrive il colore senza chiamare nessuno: è il programma.
  setValue(color: string | null): void;
  /// Il fuoco va al campione scelto, o al primo.
  focus(): void;
}

interface BrowserEyeDropper {
  open(): Promise<{ sRGBHex: string }>;
}

/// Il contagocce del browser, se c'è.
function browserEyeDropper(): (() => Promise<string | null>) | null {
  const Constructor = (globalThis as { EyeDropper?: new () => BrowserEyeDropper }).EyeDropper;
  if (typeof Constructor !== "function") return null;
  return async () => {
    try {
      return (await new Constructor().open()).sRGBHex;
    } catch {
      // Esc o un rifiuto: nessun colore.
      return null;
    }
  };
}

const NONE = "none";

/// Il contagocce, registrato una volta come le icone delle superfici.
const DROPPER_ICON = "kit-eyedropper";
function ensureDropperIcon(): void {
  if (icon(DROPPER_ICON) !== "") return;
  registerIcon(DROPPER_ICON, ["M14.5 5.5 18.5 9.5", "M16 4a2.1 2.1 0 0 1 3 3l-2 2-3-3z", "M14 8 6 16l-1 4 4-1 8-8"]);
}
/// Le due frecce di «Scambia» (`svc-swap` di `svg-v28.js` 9).
const SWAP_ICON = "kit-color-swap";
function ensureSwapIcon(): void {
  if (icon(SWAP_ICON) !== "") return;
  registerIcon(SWAP_ICON, ["M7 4h7a3 3 0 0 1 3 3v7", "M14 11l3 3 3-3", "M17 20h-7a3 3 0 0 1-3-3v-7", "M10 13l-3-3-3 3"]);
}
const sameColor = (one: string | null, two: string | null): boolean =>
  one !== null && two !== null && one.toLowerCase() === two.toLowerCase();

function relLum(rgb: { readonly r: number; readonly g: number; readonly b: number }): number {
  const lin = (c: number) => {
    const n = c / 255;
    return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(rgb.r) + 0.7152 * lin(rgb.g) + 0.0722 * lin(rgb.b);
}

function contrastRatio(aHex: string, bHex: string): number | null {
  const a = parseHex(aHex);
  const b = parseHex(bHex);
  if (!a || !b) return null;
  const la = relLum(a);
  const lb = relLum(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

export function createColorPicker(options: ColorPickerOptions): ColorPicker {
  const { text, lifetime } = options;
  let current = options.value;
  let hsv: Hsva = { h: 0, s: 0, v: 0, a: 1 };
  let format: ColorFormat = options.formato?.value ?? "hex";
  const swatches: HTMLButtonElement[] = [];

  const element = document.createElement("div");
  element.className = "kit-color";

  // --- Intestazione / Bersagli / Tipo (opzionali, Piano 8 T16) ---------------

  if (options.bersagli) {
    const tOpts = options.bersagli;
    const head = document.createElement("div");
    head.className = "kit-color-head";
    const tabs = document.createElement("div");
    tabs.className = "kit-color-tabs";
    tabs.setAttribute("role", "group");
    tabs.setAttribute("aria-label", tOpts.label);

    const makeTab = (kind: "fill" | "stroke", lbl: string, col: string, disabled?: boolean, reason?: string) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "kit-color-tab";
      btn.dataset.target = kind;
      btn.setAttribute("aria-pressed", String(tOpts.active === kind));
      if (disabled) {
        btn.setAttribute("aria-disabled", "true");
        if (reason) lifetime.add(attachTooltip(btn, reason));
      } else if (tOpts.tastoAlterna) {
        lifetime.add(attachTooltip(btn, lbl, { tasti: tOpts.tastoAlterna }));
      }
      const dot = document.createElement("i");
      dot.className = kind === "stroke" ? "kit-color-tab-dot kit-color-tab-ring" : "kit-color-tab-dot";
      if (col === NONE) {
        dot.classList.add("none");
      } else if (kind === "stroke") {
        dot.style.borderColor = col;
      } else {
        dot.style.backgroundColor = col;
      }
      const sp = document.createElement("span");
      sp.textContent = lbl;
      btn.append(dot, sp);
      lifetime.listen(btn, "click", () => {
        if (disabled) return;
        tOpts.onTarget(kind);
      });
      return btn;
    };

    const swapBtn = document.createElement("button");
    swapBtn.type = "button";
    swapBtn.className = "kit-color-swap";
    swapBtn.setAttribute("aria-label", tOpts.swapLabel);
    ensureSwapIcon();
    const swapFigure = iconEl(SWAP_ICON);
    if (swapFigure) swapBtn.append(swapFigure);
    else swapBtn.textContent = "⇄";
    lifetime.add(attachTooltip(swapBtn, tOpts.swapLabel, tOpts.tastoScambia ? { tasti: tOpts.tastoScambia } : undefined));
    lifetime.listen(swapBtn, "click", () => tOpts.onSwap());

    tabs.append(
      makeTab("fill", tOpts.fillLabel, tOpts.fillColor, tOpts.fillDisabled, tOpts.fillDisabledReason),
      swapBtn,
      makeTab("stroke", tOpts.strokeLabel, tOpts.strokeColor),
    );
    head.append(tabs);
    element.append(head);
  } else if (options.titolo) {
    const title = document.createElement("div");
    title.className = "kit-color-title";
    const b = document.createElement("b");
    b.textContent = options.titolo.heading;
    title.append(b);
    if (options.titolo.subtitle) {
      const sub = document.createElement("span");
      sub.textContent = options.titolo.subtitle;
      title.append(sub);
    }
    element.append(title);
  }

  let gradFill: HTMLElement | null = null;
  if (options.tipo) {
    const kOpts = options.tipo;
    const seg = document.createElement("div");
    seg.className = "kit-color-seg";
    seg.setAttribute("role", "group");
    seg.setAttribute("aria-label", kOpts.label);
    (["solid", "linear", "radial"] as const).forEach((kind) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.setAttribute("aria-pressed", String(kOpts.active === kind));
      btn.textContent = kOpts.labels[kind];
      lifetime.listen(btn, "click", () => kOpts.onChange(kind));
      seg.append(btn);
    });
    element.append(seg);
    if (kOpts.active !== "solid" && kOpts.nota) {
      const grad = document.createElement("div");
      grad.className = "kit-color-grad";
      const bar = document.createElement("div");
      bar.className = "kit-color-gbar";
      gradFill = document.createElement("i");
      bar.append(gradFill);
      const note = document.createElement("p");
      note.className = "kit-color-note";
      note.textContent = kOpts.nota;
      grad.append(bar, note);
      element.append(grad);
    }
  }

  // --- I campioni -----------------------------------------------------------

  const group = (
    title: string,
    choices: readonly ColorChoice[],
    none: boolean,
    extras?: {
      readonly link?: { readonly label: string; readonly onClick: () => void };
      readonly addButton?: { readonly label: string; readonly onAdd: () => void };
    },
  ): void => {
    if (choices.length === 0 && !none && !extras?.addButton) return;
    const section = document.createElement("div");
    section.className = "kit-color-group";
    const heading = document.createElement("div");
    heading.className = "kit-color-group-title";
    heading.id = identifier("kit-color-group");
    heading.textContent = title;
    if (extras?.link) {
      const headRow = document.createElement("div");
      headRow.className = "kit-color-group-head";
      const link = document.createElement("button");
      link.type = "button";
      link.className = "kit-color-link";
      link.textContent = extras.link.label;
      lifetime.listen(link, "click", () => extras.link!.onClick());
      headRow.append(heading, link);
      section.append(headRow);
    } else {
      section.append(heading);
    }
    const row = document.createElement("div");
    row.className = "kit-color-swatches";
    row.setAttribute("role", "group");
    row.setAttribute("aria-labelledby", heading.id);
    const add = (color: string, name: string): void => {
      const swatch = document.createElement("button");
      swatch.type = "button";
      swatch.className = color === NONE ? "kit-color-swatch none" : "kit-color-swatch";
      swatch.dataset.color = color;
      swatch.title = name;
      swatch.setAttribute("aria-label", name);
      swatch.setAttribute("aria-pressed", "false");
      const chip = document.createElement("span");
      chip.className = "kit-color-chip";
      if (color !== NONE) chip.style.backgroundColor = color;
      const check = document.createElement("span");
      check.className = "kit-color-check";
      check.setAttribute("aria-hidden", "true");
      check.textContent = "✓";
      swatch.append(chip, check);
      lifetime.listen(swatch, "click", () => choose(color));
      swatches.push(swatch);
      row.append(swatch);
    };
    if (none) add(NONE, text.none);
    for (const choice of choices) add(choice.color.toLowerCase(), choice.name);
    if (extras?.addButton) {
      const addBtn = document.createElement("button");
      addBtn.type = "button";
      addBtn.className = "kit-color-swatch kit-color-add";
      addBtn.setAttribute("aria-label", extras.addButton.label);
      addBtn.title = extras.addButton.label;
      const chip = document.createElement("span");
      chip.className = "kit-color-chip";
      chip.textContent = "+";
      addBtn.append(chip);
      lifetime.listen(addBtn, "click", () => extras.addButton!.onAdd());
      row.append(addBtn);
    }
    section.append(row);
    element.append(section);
  };
  group(text.recommended, options.recommended ?? [], options.allowNone === true);
  group(
    text.documentColors,
    options.documentColors ?? [],
    false,
    options.campioniLink || options.aggiungiCampione
      ? { link: options.campioniLink, addButton: options.aggiungiCampione }
      : undefined,
  );
  group(text.recent, options.recent ?? [], false);
  group(text.theme, options.theme ?? [], false);

  // --- Il quadrato e le strisce ---------------------------------------------

  const slider = (className: string, label: string): { readonly track: HTMLElement; readonly thumb: HTMLElement } => {
    const track = document.createElement("div");
    track.className = className;
    track.tabIndex = 0;
    track.setAttribute("role", "slider");
    track.setAttribute("aria-label", label);
    const thumb = document.createElement("span");
    thumb.className = "kit-color-thumb";
    thumb.setAttribute("aria-hidden", "true");
    track.append(thumb);
    return { track, thumb };
  };
  const area = slider("kit-color-area", text.area);
  area.track.setAttribute("aria-valuemin", "0");
  area.track.setAttribute("aria-valuemax", "100");
  const hue = slider("kit-color-hue", text.hue);
  hue.track.setAttribute("aria-valuemin", "0");
  hue.track.setAttribute("aria-valuemax", "360");
  hue.track.setAttribute("aria-orientation", "horizontal");
  const alpha = options.alpha ? slider("kit-color-alpha", text.alpha) : null;
  alpha?.track.setAttribute("aria-valuemin", "0");
  alpha?.track.setAttribute("aria-valuemax", "100");
  const free = options.free !== false;
  let freeHost: HTMLElement = element;
  if (free && options.piacere) {
    const pOpts = options.piacere;
    const sec = document.createElement("div");
    sec.className = "kit-color-group";
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "kit-color-free-toggle";
    toggle.setAttribute("aria-expanded", String(pOpts.expanded));
    const rb = document.createElement("span");
    rb.className = "kit-color-rb";
    rb.setAttribute("aria-hidden", "true");
    toggle.append(rb, document.createTextNode(pOpts.label));
    const body = document.createElement("div");
    body.className = "kit-color-free-body";
    body.hidden = !pOpts.expanded;
    lifetime.listen(toggle, "click", () => {
      const next = body.hidden;
      body.hidden = !next;
      toggle.setAttribute("aria-expanded", String(next));
      pOpts.onToggle?.(next);
    });
    sec.append(toggle, body);
    element.append(sec);
    freeHost = body;
  }
  if (free) freeHost.append(area.track, hue.track);
  if (free && alpha) freeHost.append(alpha.track);

  // --- Il codice e il contagocce --------------------------------------------

  const row = document.createElement("div");
  row.className = "kit-color-code";
  const select = document.createElement("select");
  select.className = "kit-color-format";
  select.id = identifier("kit-color-format");
  for (const each of COLOR_FORMATS) {
    const option = document.createElement("option");
    option.value = each;
    option.textContent = text.formats[each];
    select.append(option);
  }
  select.value = format;
  const selectLabel = document.createElement("label");
  selectLabel.className = "sr-only";
  selectLabel.htmlFor = select.id;
  selectLabel.textContent = text.format;
  const input = document.createElement("input");
  input.type = "text";
  input.className = "kit-color-input";
  input.id = identifier("kit-color-code");
  input.autocomplete = "off";
  input.spellcheck = false;
  const inputLabel = document.createElement("label");
  inputLabel.className = "sr-only";
  inputLabel.htmlFor = input.id;
  inputLabel.textContent = text.code;
  row.append(selectLabel, select, inputLabel, input);
  const dropper = options.contagocce?.pick ?? browserEyeDropper() ?? options.eyedropper ?? null;
  if (dropper) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "kit-color-dropper";
    button.setAttribute("aria-label", text.eyedropper);
    if (options.contagocce?.tasti) lifetime.add(attachTooltip(button, text.eyedropper, { tasti: options.contagocce.tasti }));
    else button.title = text.eyedropper;
    ensureDropperIcon();
    const figure = iconEl(DROPPER_ICON);
    if (figure) button.append(figure);
    lifetime.listen(button, "click", () => {
      void dropper().then((picked) => {
        if (picked && parseColor(picked)) choose(toHexText({ ...parseColor(picked)!, a: hsv.a }));
      });
    });
    row.append(button);
  }
  if (free) freeHost.append(row);

  // Avviso contrasto, nota carta scura e opacità 0–100% (opzionali, Piano 8 T16)
  let warnEl: HTMLElement | null = null;
  if (free && options.avvisoContrasto) {
    warnEl = document.createElement("div");
    warnEl.className = "kit-color-warn";
    warnEl.hidden = true;
    freeHost.append(warnEl);
  }
  let gamutEl: HTMLElement | null = null;
  if (free && options.avvisoFuoriSchermo) {
    gamutEl = document.createElement("div");
    gamutEl.className = "kit-color-warn";
    gamutEl.dataset.kind = "gamut";
    gamutEl.textContent = options.avvisoFuoriSchermo;
    gamutEl.hidden = true;
    freeHost.append(gamutEl);
  }
  if (free && options.notaCarta) {
    const note = document.createElement("p");
    note.className = "kit-color-note";
    note.textContent = options.notaCarta;
    freeHost.append(note);
  }

  let opacityInput: HTMLInputElement | null = null;
  let opacityFill: HTMLElement | null = null;
  let opacityPct = options.opacita ? Math.round(Math.max(options.opacita.min ?? 0, Math.min(100, options.opacita.value))) : 100;
  if (free && options.opacita) {
    const opOpts = options.opacita;
    const opRow = document.createElement("div");
    opRow.className = "kit-color-opacity";
    const lbl = document.createElement("span");
    lbl.className = "kit-color-group-title";
    lbl.textContent = opOpts.label;

    const box = document.createElement("span");
    box.className = "kit-color-opacity-box";
    const opIn = document.createElement("input");
    opIn.type = "text";
    opIn.inputMode = "numeric";
    opIn.setAttribute("aria-label", opOpts.label);
    opIn.value = String(opacityPct);
    const pctUnit = document.createElement("span");
    pctUnit.textContent = "%";
    box.append(opIn, pctUnit);

    const prev = document.createElement("span");
    prev.className = "kit-color-opacity-prev";
    const fill = document.createElement("i");
    prev.append(fill);

    const applyOpacity = (nextRaw: number) => {
      opacityPct = Math.round(Math.max(opOpts.min ?? 0, Math.min(100, nextRaw)));
      opIn.value = String(opacityPct);
      fill.style.opacity = String(opacityPct / 100);
      opOpts.onChange(opacityPct);
    };
    // `onCommit` arriva una volta a gesto finito, solo se il valore è cambiato.
    let committed = opacityPct;
    const commitOpacity = () => {
      if (opacityPct === committed) return;
      committed = opacityPct;
      opOpts.onCommit?.(opacityPct);
    };

    lifetime.listen(box, "pointerdown", (ev) => {
      const pe = ev as PointerEvent;
      if (document.activeElement === opIn || pe.button !== 0) return;
      pe.preventDefault();
      const x0 = pe.clientX;
      const a0 = opacityPct;
      let moved = false;
      box.setPointerCapture?.(pe.pointerId);
      const onMove = (m: PointerEvent) => {
        const dx = m.clientX - x0;
        if (Math.abs(dx) > 3) moved = true;
        if (moved) applyOpacity(a0 + dx / (m.shiftKey ? 0.3 : 2));
      };
      const onUp = (up: PointerEvent) => {
        box.removeEventListener("pointermove", onMove);
        box.removeEventListener("pointerup", onUp);
        box.removeEventListener("pointercancel", onUp);
        if (moved) commitOpacity();
        else if (up.type === "pointerup") {
          opIn.focus();
          opIn.select();
        }
      };
      box.addEventListener("pointermove", onMove);
      box.addEventListener("pointerup", onUp);
      box.addEventListener("pointercancel", onUp);
    });
    lifetime.listen(opIn, "keydown", (ev) => {
      const ke = ev as KeyboardEvent;
      if (ke.key === "Enter") {
        const parsed = parseFloat(opIn.value.replace(",", "."));
        if (Number.isFinite(parsed)) applyOpacity(parsed);
        commitOpacity();
        opIn.blur();
      } else if (ke.key === "ArrowUp" || ke.key === "ArrowDown") {
        ke.preventDefault();
        applyOpacity(opacityPct + (ke.key === "ArrowUp" ? 1 : -1) * (ke.shiftKey ? 10 : 1));
        commitOpacity();
      }
    });
    lifetime.listen(opIn, "blur", () => {
      const parsed = parseFloat(opIn.value.replace(",", "."));
      if (Number.isFinite(parsed)) applyOpacity(parsed);
      else opIn.value = String(opacityPct);
      commitOpacity();
    });

    opRow.append(lbl, box, prev);
    freeHost.append(opRow);
    opacityInput = opIn;
    opacityFill = fill;
  }

  if (options.piede && options.piede.length > 0) {
    const foot = document.createElement("div");
    foot.className = "kit-color-foot";
    for (const action of options.piede) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "kit-color-link";
      btn.textContent = action.label;
      lifetime.listen(btn, "click", () => action.onClick());
      foot.append(btn);
    }
    element.append(foot);
  }

  // --- Lo stato --------------------------------------------------------------

  const colorText = (): string => toHexText(hsvToRgb(hsv));

  const paint = (): void => {
    const filled = current !== null && current !== NONE;
    const base = hsvToRgb({ h: hsv.h, s: 1, v: 1, a: 1 });
    area.track.style.backgroundColor = toHexText(base);
    area.thumb.style.left = `${hsv.s * 100}%`;
    area.thumb.style.top = `${(1 - hsv.v) * 100}%`;
    area.track.setAttribute("aria-valuenow", String(Math.round(hsv.s * 100)));
    area.track.setAttribute("aria-valuetext", text.areaValue(Math.round(hsv.s * 100), Math.round(hsv.v * 100)));
    hue.thumb.style.left = `${(hsv.h / 360) * 100}%`;
    hue.track.setAttribute("aria-valuenow", String(Math.round(hsv.h)));
    if (alpha) {
      alpha.track.style.setProperty("--kit-color-solid", toHexText({ ...hsvToRgb(hsv), a: 1 }));
      alpha.thumb.style.left = `${hsv.a * 100}%`;
      alpha.track.setAttribute("aria-valuenow", String(Math.round(hsv.a * 100)));
      alpha.track.setAttribute("aria-valuetext", `${Math.round(hsv.a * 100)}%`);
    }
    if (document.activeElement !== input || !filled) {
      input.value = filled ? formatColor(hsvToRgb(hsv), format) : "";
      input.removeAttribute("aria-invalid");
    }
    input.placeholder = current === null ? "—" : current === NONE ? text.none : "";
    for (const swatch of swatches) {
      const on = sameColor(swatch.dataset.color ?? null, current);
      swatch.setAttribute("aria-pressed", String(on));
      swatch.classList.toggle("selected", on);
    }
    if (warnEl && options.avvisoContrasto) {
      const check = options.avvisoContrasto;
      const ratio = filled && current ? contrastRatio(current, check.paperHex) : null;
      const low = check.active !== false && ratio !== null && ratio < 3;
      warnEl.hidden = !low;
      if (low && ratio !== null) {
        warnEl.textContent = check.message(String(Math.round(ratio * 10) / 10).replace(".", ","));
      }
    }
    if (gradFill) {
      // Dal colore schiarito al 75% verso il bianco al colore (`svcRefresh`, svg-v28.js 273).
      const end = filled && current ? toHexText({ ...hsvToRgb(hsv), a: 1 }) : "#1d8a4e";
      const rgb = parseHex(end) ?? { r: 29, g: 138, b: 78, a: 1 };
      const light = toHexText({ r: rgb.r + (255 - rgb.r) * 0.75, g: rgb.g + (255 - rgb.g) * 0.75, b: rgb.b + (255 - rgb.b) * 0.75, a: 1 });
      gradFill.style.background =
        options.tipo?.active === "radial" ? `radial-gradient(circle, ${light}, ${end})` : `linear-gradient(90deg, ${light}, ${end})`;
    }
    if (opacityFill && opacityInput) {
      opacityFill.style.backgroundColor = filled && current ? current : "transparent";
      opacityFill.style.opacity = String(opacityPct / 100);
    }
  };

  const load = (color: string | null): void => {
    current = color === null ? null : color.toLowerCase();
    const parsed = current && current !== NONE ? parseHex(current) : null;
    if (parsed) hsv = rgbToHsv(parsed, hsv.h);
    if (gamutEl) gamutEl.hidden = true;
    paint();
  };

  /// Un colore scelto, che parte.
  const choose = (color: string, portato = false): void => {
    load(color);
    if (portato) options.onChange(current!, true);
    else options.onChange(current!);
  };

  /// Un colore mentre si tira: si mostra, e parte al rilascio.
  const preview = (next: Hsva): void => {
    hsv = next;
    current = colorText();
    paint();
    options.onInput?.(current);
  };

  // --- I gesti ---------------------------------------------------------------

  const drag = (track: HTMLElement, at: (x: number, y: number) => Hsva): void => {
    let pointer: number | null = null;
    const move = (event: PointerEvent): void => {
      const box = track.getBoundingClientRect();
      const x = box.width > 0 ? Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)) : 0;
      const y = box.height > 0 ? Math.min(1, Math.max(0, (event.clientY - box.top) / box.height)) : 0;
      preview(at(x, y));
    };
    lifetime.listen(track, "pointerdown", (event) => {
      if (event.button > 0) return;
      event.preventDefault();
      pointer = event.pointerId;
      track.setPointerCapture?.(event.pointerId);
      track.focus();
      move(event);
    });
    lifetime.listen(track, "pointermove", (event) => {
      if (pointer === event.pointerId) move(event);
    });
    const end = (event: PointerEvent): void => {
      if (pointer !== event.pointerId) return;
      pointer = null;
      track.releasePointerCapture?.(event.pointerId);
      options.onChange(colorText());
    };
    lifetime.listen(track, "pointerup", end);
    lifetime.listen(track, "pointercancel", end);
  };
  drag(area.track, (x, y) => ({ ...hsv, s: x, v: 1 - y }));
  drag(hue.track, (x) => ({ ...hsv, h: x * 360 }));
  if (alpha) drag(alpha.track, (x) => ({ ...hsv, a: Math.round(x * 100) / 100 }));

  /// Le frecce di un cursore: `step` sposta di una unità (dieci con
  /// Maiuscolo), `edge` va al minimo o al massimo.
  const keys = (track: HTMLElement, step: (dx: number, dy: number) => Hsva, edge: (end: 0 | 1) => Hsva): void => {
    lifetime.listen(track, "keydown", (event) => {
      const times = event.shiftKey ? 10 : 1;
      let next: Hsva | null = null;
      if (event.key === "ArrowRight") next = step(times, 0);
      else if (event.key === "ArrowLeft") next = step(-times, 0);
      else if (event.key === "ArrowUp") next = step(0, times);
      else if (event.key === "ArrowDown") next = step(0, -times);
      else if (event.key === "Home") next = edge(0);
      else if (event.key === "End") next = edge(1);
      if (!next) return;
      event.preventDefault();
      preview(next);
      options.onChange(colorText());
    });
  };
  const unit = (value: number, delta: number, scale: number): number => Math.min(1, Math.max(0, value + delta / scale));
  keys(area.track, (dx, dy) => ({ ...hsv, s: unit(hsv.s, dx, 100), v: unit(hsv.v, dy, 100) }), (end) => ({ ...hsv, s: end, v: end }));
  keys(hue.track, (dx, dy) => ({ ...hsv, h: Math.min(360, Math.max(0, hsv.h + dx + dy)) }), (end) => ({ ...hsv, h: end * 360 }));
  if (alpha) keys(alpha.track, (dx, dy) => ({ ...hsv, a: Math.round(unit(hsv.a, dx + dy, 100) * 100) / 100 }), (end) => ({ ...hsv, a: end }));

  lifetime.listen(select, "change", () => {
    format = select.value as ColorFormat;
    options.formato?.onChange(format);
    paint();
  });
  const commitInput = (): void => {
    const parsed = parseColor(input.value);
    if (!parsed) {
      input.setAttribute("aria-invalid", "true");
      input.title = text.invalid;
      return;
    }
    input.removeAttribute("aria-invalid");
    input.removeAttribute("title");
    // Un OKLCH fuori dallo schermo si porta dentro (`channelsOf` abbassa il
    // croma) e si dice: il colore scelto non è proprio quello scritto.
    const outside = oklchOutsideScreen(input.value);
    const color = toHexText(options.alpha ? parsed : { ...parsed, a: 1 });
    if (sameColor(color, current)) paint();
    else choose(color, outside);
    if (gamutEl) gamutEl.hidden = !outside;
  };
  lifetime.listen(input, "keydown", (event) => {
    if (event.key !== "Enter" || composingKey(event)) return;
    event.preventDefault();
    commitInput();
  });
  lifetime.listen(input, "change", () => commitInput());

  load(current);
  if (gamutEl) gamutEl.hidden = options.fuoriSchermo !== true;

  return {
    element,
    value: () => current,
    setValue: load,
    focus() {
      const target = swatches.find((swatch) => swatch.classList.contains("selected")) ?? swatches[0] ?? area.track;
      target.focus();
    },
  };
}
