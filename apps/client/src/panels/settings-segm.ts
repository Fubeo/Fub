// La scelta breve delle impostazioni: il pozzetto della cornice (`.segm`) col
// foglietto `i.thumb` che scivola sull'opzione scelta (`createGlider`, molla
// `soft`), come `createSegm` del kit. Qui sta a parte perché una riga delle
// impostazioni si ridisegna dopo ogni scrittura: il gruppo passa intero nel
// disegno nuovo (`keep`), altrimenti il foglietto salterebbe a metà corsa.
import { createGlider, type Glider } from "../moto/glider";
import { SPRINGS } from "../moto/spring";
import { openLifetime, type Lifetime } from "../ui/lifetime";

const GROUP = ".setting-segmented";

export interface SegmentOption {
  readonly value: string;
  readonly label: string;
  /// Un piccolo segno davanti al nome, muto per il lettore di schermo.
  readonly glyph?: Element | undefined;
}

const SVG = "http://www.w3.org/2000/svg";
/// Quanto le due righe esterne stanno lontane da quella in mezzo (simulatore,
/// `settings.js`, `setGlyph`).
const DENSITY: Readonly<Record<string, number>> = { compact: 3, comfortable: 4.5, relaxed: 6 };

/// Il segno di una scelta (`item.glyph` della mappa): per la densità, tre righe
/// più o meno fitte. Il simulatore va per posizione; qui per valore, così un
/// ordine diverso dell'host non scambia i segni.
export function choiceGlyph(kind: string | undefined, value: string): SVGElement | undefined {
  const gap = kind === "dens" ? DENSITY[value] : undefined;
  if (gap === undefined) return undefined;
  const svg = document.createElementNS(SVG, "svg");
  for (const [name, set] of Object.entries({ class: "setting-segm-glyph", viewBox: "0 0 16 16", width: "16", height: "16", "aria-hidden": "true" })) {
    svg.setAttribute(name, set);
  }
  const path = document.createElementNS(SVG, "path");
  for (const [name, set] of Object.entries({
    d: `M3 ${8 - gap}h10M3 8h10M3 ${8 + gap}h10`, fill: "none", stroke: "currentColor", "stroke-width": "1.4", "stroke-linecap": "round",
  })) path.setAttribute(name, set);
  svg.append(path);
  return svg;
}

/// Il gruppo, col nome dell'etichetta della riga (`<id>-label`). `selected` è
/// `null` quando nessuna opzione è quella in vigore. I tasti e i clic li lega
/// chi lo chiede.
export function segmentGroup(id: string, options: readonly SegmentOption[], selected: string | null): HTMLElement {
  const group = document.createElement("div");
  group.className = "segm setting-segmented";
  group.id = id;
  group.setAttribute("role", "radiogroup");
  group.setAttribute("aria-labelledby", `${id}-label`);
  const thumb = document.createElement("i");
  thumb.className = "thumb";
  thumb.setAttribute("aria-hidden", "true");
  group.append(thumb);
  for (const option of options) {
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("role", "radio");
    button.setAttribute("aria-checked", String(option.value === selected));
    button.dataset.choice = option.value;
    if (option.glyph) button.append(option.glyph);
    button.append(option.label);
    group.append(button);
  }
  return group;
}

function radios(group: HTMLElement): HTMLButtonElement[] {
  return [...group.querySelectorAll<HTMLButtonElement>(':scope > button[role="radio"]')];
}

const gliders = new WeakMap<HTMLElement, Glider>();

/// Porta il foglietto sull'opzione scelta adesso; senza scelta lo spegne.
export function moveThumb(group: HTMLElement): void {
  gliders.get(group)?.to(radios(group).find((radio) => radio.getAttribute("aria-checked") === "true") ?? null);
}

function sameChoices(a: HTMLElement, b: HTMLElement): boolean {
  const left = radios(a);
  const right = radios(b);
  return left.length === right.length && left.every((radio, index) =>
    radio.dataset.choice === right[index]!.dataset.choice && radio.textContent === right[index]!.textContent);
}

function copyAttributes(from: HTMLElement, to: HTMLElement): void {
  for (const name of to.getAttributeNames()) if (!from.hasAttribute(name) && name !== "style") to.removeAttribute(name);
  for (const name of from.getAttributeNames()) {
    const value = from.getAttribute(name)!;
    if (to.getAttribute(name) !== value) to.setAttribute(name, value);
  }
}

export interface Segments {
  /// Mette in `next`, il disegno nuovo non ancora montato, i gruppi di `old`
  /// con le stesse scelte, aggiornati allo stato nuovo.
  keep(old: ParentNode, next: readonly HTMLElement[]): void;
  /// Dopo il montaggio: un foglietto a ogni gruppo di `root` che non ce l'ha,
  /// ognuno sulla sua scelta, e via quelli dei gruppi usciti.
  sync(root: HTMLElement): void;
}

export function createSegments(lifetime: Lifetime): Segments {
  const owned = new Map<HTMLElement, Lifetime>();
  lifetime.add(() => {
    for (const life of owned.values()) life.close();
    owned.clear();
  });
  return {
    keep(old, next) {
      const groups = new Map([...old.querySelectorAll<HTMLElement>(GROUP)].filter((group) => owned.has(group)).map((group) => [group.id, group]));
      if (groups.size === 0) return;
      for (const root of next) {
        for (const fresh of root.querySelectorAll<HTMLElement>(GROUP)) {
          const kept = groups.get(fresh.id);
          if (!kept || !sameChoices(kept, fresh)) continue;
          copyAttributes(fresh, kept);
          const states = radios(fresh);
          radios(kept).forEach((radio, index) => copyAttributes(states[index]!, radio));
          fresh.replaceWith(kept);
        }
      }
    },
    sync(root) {
      if (lifetime.closed) return;
      for (const [group, life] of owned) {
        if (root.contains(group)) continue;
        life.close();
        owned.delete(group);
        gliders.delete(group);
      }
      for (const group of root.querySelectorAll<HTMLElement>(GROUP)) {
        const thumb = group.querySelector<HTMLElement>(":scope > .thumb");
        if (!gliders.has(group) && thumb) {
          const life = openLifetime();
          owned.set(group, life);
          gliders.set(group, createGlider(group, thumb, { spring: SPRINGS.soft, lifetime: life }));
        }
        moveThumb(group);
      }
    },
  };
}
