// Carta del disegno (giorno / notte presa dalle impostazioni PDF, Piano 8 T19,
// portato da `svvPaper` in `PLAN-ui/src/svg-view.js` 496–500).
// Usa `data-carta` (non `data-paper`, già usato dal rettangolo del foglio nel disegno)
// e lascia intatti i byte SVG esportati.

import type { Lifetime, Teardown } from "../../../../ui/lifetime";

/// La carta di notte: i suoi colori, o `null` se li dà la pelle
/// (`.draw-editor[data-carta="notte"]`, il foglio del tema scuro). Un ruolo
/// del tema non si scrive sull'elemento (`check-inline-theme.mjs`).
export interface NightPaperTone {
  readonly paper: readonly [number, number, number] | string | null;
  readonly edge: string | null;
}

export interface PaperSource {
  readonly isNight: () => NightPaperTone | null;
  readonly onChange: (listener: () => void) => Teardown;
}

export interface DrawPaperOptions {
  readonly root: HTMLElement;
  readonly source?: PaperSource | null;
  readonly lifetime: Lifetime;
  readonly onToneChange?: (night: boolean) => void;
}

export interface DrawPaperController {
  readonly isNight: () => boolean;
  readonly sync: () => void;
}

function formatPaperColor(paper: NonNullable<NightPaperTone["paper"]>): string {
  return typeof paper === "string" ? paper : `rgb(${paper[0]} ${paper[1]} ${paper[2]})`;
}

export function applyDrawPaper(root: HTMLElement, night: NightPaperTone | null): boolean {
  const prev = root.dataset.carta;
  const next = night ? "notte" : "giorno";
  root.dataset.carta = next;
  if (night?.paper != null) root.style.setProperty("--draw-paper", formatPaperColor(night.paper));
  else root.style.removeProperty("--draw-paper");
  if (night?.edge != null) root.style.setProperty("--draw-paper-edge", night.edge);
  else root.style.removeProperty("--draw-paper-edge");
  return prev !== undefined && prev !== next;
}

export function attachDrawPaper(options: DrawPaperOptions): DrawPaperController {
  const { root, source, lifetime, onToneChange } = options;
  let nightNow = false;

  const sync = () => {
    const tone = source ? source.isNight() : null;
    nightNow = tone !== null;
    const changed = applyDrawPaper(root, tone);
    if (changed) onToneChange?.(nightNow);
  };

  sync();

  if (source) {
    const off = source.onChange(() => sync());
    lifetime.add(off);
  }

  return {
    isNight: () => nightNow,
    sync,
  };
}
