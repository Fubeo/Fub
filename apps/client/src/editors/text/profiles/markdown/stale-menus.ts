// I menu aperti sopra il testo. Le loro voci portano i posti letti quando si
// sono aperti (il link da togliere, l'immagine da ridimensionare, la parola da
// correggere): se il testo cambia sotto di loro, scriverebbero su altro.

import { EditorView } from "@codemirror/view";
import type { Extension } from "@codemirror/state";
import { closeContextMenuFrom } from "../../../../ui/menu";
import { closeSlashPalette } from "../../../../ui/palette";

/// Chiude il menu del testo e il «/» aperti da `parent`. Vero se il menu del
/// testo aveva il fuoco, che adesso è tornato in `parent`.
export function closeTextMenus(parent: HTMLElement): boolean {
  const held = closeContextMenuFrom(parent);
  closeSlashPalette(parent);
  return held;
}

/// Il menu del testo si chiude a ogni modifica della nota, da qualunque parte
/// arrivi: un altro riquadro, il file cambiato fuori, un annulla. La voce
/// scelta non ne risente, perché il menu si chiude prima di eseguirla.
export function closeMenuOnChange(parent: HTMLElement): Extension {
  return EditorView.updateListener.of((update) => {
    if (update.docChanged) closeContextMenuFrom(parent);
  });
}
