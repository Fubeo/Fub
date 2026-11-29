// Il menu del blocco aperto da un pulsante fuori dalla maniglia: «Trasforma»
// della mini-barra. Nel prototipo (`turn`, riga 3213) quel pulsante apre
// `blockMenu`, lo stesso menu della maniglia: il nome del blocco in cima,
// «Trasforma in ›», «Colore ›», «Commenta» e il resto. Qui lo si apre per il
// blocco dove comincia la selezione, sotto il pulsante che l'ha chiesto: chi
// chiama dà soltanto il suo riquadro, nessun elemento del DOM (0190).

import type { EditorView } from "@codemirror/view";
import { menuPointFor, type MenuPoint } from "../../../../../ui/menu";
import type { SelectionBox } from "../../../../core/editor-actions";
import { handlesView } from "./handles";
import { blockModel, innermostAt } from "./model";
import { cursorBlock } from "./selection";

/// Il menu del blocco aperto da fuori: il blocco, il punto dove si apre e chi
/// avvisare alla chiusura (il pulsante che lo dice «aperto», `aria-expanded`).
export type MenuFrom = { readonly index: number; readonly at: MenuPoint; readonly closed: () => void };

/// Apre il menu del blocco della selezione (il primo, se ne prende più d'uno)
/// sotto il riquadro `below`. `false` se i blocchi sono spenti
/// (`editor.blocks`) o la selezione non sta in un blocco: chi chiama apre il
/// suo menu.
export function openBlockMenu(view: EditorView, below: SelectionBox, closed: () => void): boolean {
  const handles = view.plugin(handlesView);
  const model = view.state.field(blockModel, false);
  if (!handles || !model) return false;
  const from = innermostAt(model.blocks, view.state.selection.main.from);
  const index = from >= 0 ? from : cursorBlock(view.state, model.blocks);
  if (index < 0) return false;
  handles.openMenu(false, null, { index, at: menuPointFor(below), closed });
  return true;
}
