// «Link» nella discussione (come il prototipo): il link che porta al punto
// della nota dove sta il commento. Un commento non ha un indirizzo suo nel
// Markdown: il link punta al blocco che lo contiene, con lo stesso `^id` di
// «Copia il link al blocco» (`../blocks/anchor.ts`), scritto se manca.

import type { EditorState } from "@codemirror/state";
import { blockAnchor, blockLink, type BlockAnchor } from "../blocks/anchor";
import { blockModel, innermostAt } from "../blocks/model";

export interface CommentLink {
  /// Il link wiki da copiare.
  readonly link: string;
  /// Ciò che segue `#`: `^id` o il testo del titolo.
  readonly fragment: string;
  /// La modifica che scrive l'id, se il blocco non l'aveva.
  readonly changes: BlockAnchor["changes"];
}

/// Il link al blocco che contiene `pos`, nella nota `page` (`doc` è il suo file); `null` senza il
/// modello dei blocchi (Sorgente semplice) o fuori da ogni blocco.
export function commentLink(state: EditorState, pos: number, page: string | null, doc: string | null = null): CommentLink | null {
  const model = state.field(blockModel, false);
  if (!model) return null;
  const index = innermostAt(model.blocks, pos);
  if (index < 0) return null;
  const anchor = blockAnchor(state, model.blocks, index);
  return { link: blockLink(page, anchor.fragment, doc), fragment: anchor.fragment, changes: anchor.changes };
}

/// La nota ha di che fare il link: il modello dei blocchi.
export function canLinkComments(state: EditorState): boolean {
  return state.field(blockModel, false) !== undefined;
}
