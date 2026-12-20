// La notte del documento (piano dell'editor Word, T28), da `dxTone` del
// prototipo (`PLAN-ui/src/docx-view.js`): di notte la carta adattata veste il
// tema, quella del file resta bianca. Qui si decide l'inchiostro della carta
// (`ctx.state.ink`, che la superficie scrive in `data-ink`) e si dà al pittore
// la carta scura su cui portare i colori del file (`adapt.ts`), come i tratti
// a penna.
//
// L'aspetto lo dice la shell (`ctx.state.look`, la classe `look-*`): `file` è
// la carta bianca, `adattato` quella del tema; in Scrittura è `tema`, cioè
// sempre la carta del tema, come nel prototipo (`!dxPaged(d)`).

import { adapter, type Paper } from "../../../theme/adapt";
import type { Look } from "../../../theme/content-look";
import { currentTheme, type Theme } from "../../../theme/theme";
import { openLifetime } from "../../../ui/lifetime";
import type { DxInk, DxMode, DxPaper } from "../attrs";
import type { Disposer, DxPartContext } from "../context";

/** L'aspetto in vigore: prima che la shell lo dica, il predefinito del modo. */
export function lookOf(look: Look | null, mode: DxMode): Look {
  return look ?? (mode === "scrittura" ? "tema" : "file");
}

/** L'inchiostro della carta: scuro solo di notte, e non sulla carta del file. */
export function inkOf(theme: Theme, look: Look | null, mode: DxMode): DxInk {
  return theme === "dark" && lookOf(look, mode) !== "file" ? "dark" : "light";
}

/** La carta (`data-paper`): bianca quella del file, adattata le altre. */
export function paperOf(look: Look | null, mode: DxMode): DxPaper {
  return lookOf(look, mode) === "file" ? "white" : "adapt";
}

/**
 * La carta come la vede `at`: il fondo e l'inchiostro (`--paper`, `--ink` di
 * `skin/docx.css`) risolti in `rgb()` da una sonda, perché un valore del tema
 * può essere scritto in un altro modo (una variabile, `oklch()`), che
 * `adapter` non legge. `null` se `at` non è nel documento.
 */
export function readPaper(at: HTMLElement): Paper | null {
  if (!at.isConnected) return null;
  const probe = document.createElement("i");
  probe.hidden = true;
  at.append(probe);
  try {
    probe.style.color = "var(--paper)";
    const bg = getComputedStyle(probe).color;
    probe.style.color = "var(--ink)";
    const ink = getComputedStyle(probe).color;
    return bg && ink ? { bg, ink } : null;
  } finally {
    probe.remove();
  }
}

export interface NightDeps {
  readonly theme: () => Theme;
  readonly paper: (at: HTMLElement) => Paper | null;
  /** Dove guardare il cambio di tema: di serie `<html>` (`data-theme`, `data-contrast`). */
  readonly watch?: HTMLElement;
}

const DEFAULT_DEPS: NightDeps = { theme: currentTheme, paper: readPaper };

export function mountNight(ctx: DxPartContext, deps: NightDeps = DEFAULT_DEPS): Disposer {
  const life = openLifetime();
  let toneKey: string | null = null;
  let stale = false;

  // La carta scura si legge dopo che la superficie ha scritto `data-ink`
  // (anche lei ascolta lo stato): in un microtask, una volta sola per giro.
  const retone = (): void => {
    if (stale) return;
    stale = true;
    queueMicrotask(() => {
      stale = false;
      if (ctx.signal.aborted) return;
      const paper = ctx.state.get().ink === "dark" ? deps.paper(ctx.layers.chrome) : null;
      const key = paper ? `${paper.bg}|${paper.ink}` : null;
      if (key === toneKey) return;
      toneKey = key;
      ctx.painter.setTone(paper ? adapter(paper) : null);
    });
  };

  const apply = (): void => {
    const { look, mode } = ctx.state.get();
    ctx.state.set({ ink: inkOf(deps.theme(), look, mode) });
    retone();
  };

  life.add(ctx.state.subscribe((state, previous) => {
    if (state.look !== previous.look || state.mode !== previous.mode) apply();
  }));
  // Il tema e il contrasto cambiano i colori della carta anche a inchiostro
  // fermo (scuro → scuro ad alto contrasto): la carta si rilegge comunque.
  const watcher = new MutationObserver(() => {
    toneKey = "";
    apply();
  });
  watcher.observe(deps.watch ?? document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-contrast"] });
  life.add(() => watcher.disconnect());
  apply();

  return () => life.close();
}
