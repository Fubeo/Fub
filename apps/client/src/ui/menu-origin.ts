// Da dove si apre un menu: l'elemento toccato, e se sta nell'editor.
//
// Il prototipo ha due menu: quello della cornice (`.context-menu`, voci da 32,
// scorciatoia nel carattere dell'interfaccia, angoli da 12) e quello
// dell'editor (`.pop .m`, voci da 34, sintassi in monospazio, angoli da 14).
// L'app li fa con lo stesso oggetto; la classe `menu-editor` dice quale veste.

import type { MenuPoint } from "./menu";

/// Le superfici dell'editor: il foglio e la sua vista, la barra del formato,
/// lo spazio «Esporta in PDF».
const EDITOR_SURFACES = ".pane-editor, .pane-view, .format-bar, .export-space";

/// L'elemento da cui si apre il menu: il pulsante, il bersaglio del clic, o
/// ciò che sta nel punto.
export function menuOrigin(at: MouseEvent | HTMLElement | MenuPoint): Element | null {
  if (at instanceof HTMLElement) return at;
  if (at instanceof MouseEvent) return at.target instanceof Element ? at.target : null;
  return document.elementFromPoint?.(at.x, at.y) ?? null;
}

/// Il menu si apre dall'editor, e ne prende la veste.
export function opensFromEditor(at: MouseEvent | HTMLElement | MenuPoint): boolean {
  return menuOrigin(at)?.closest(EDITOR_SURFACES) != null;
}
