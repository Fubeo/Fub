// Protezione dei blocchi nascosti sotto la testata della pagina (frontmatter
// chiuso e primo H1 ripiegato nel titolo): nessuna maniglia, nessun
// trascinamento e nessun rilascio prima di loro.
import { Facet, type EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import type { Block } from "./model";

/// Posizione finale dell'intestazione nascosta della pagina (`-1` se assente).
/// La dà `titleFold` (`page.ts`) quando ripiega l'H1 nel titolo: copre l'H1 e
/// ciò che gli sta sopra, cioè il frontmatter.
export const headerHiddenUntil = Facet.define<number, number>({
  combine: (values) => values.reduce((max, value) => Math.max(max, value), -1),
});

/// Vero se `block` è coperto dalla testata della pagina (frontmatter chiuso o
/// H1 ripiegato nel titolo) e non deve mai avere maniglie né muoversi.
export function isHiddenHeaderBlock(state: EditorState, block: Block | undefined): boolean {
  if (!block) return false;
  const hiddenUntil = state.facet(headerHiddenUntil);
  return hiddenUntil >= 0 && block.to <= hiddenUntil;
}

/// Quanti blocchi iniziali fra `sibs` restano fissi in testa alla nota
/// (frontmatter ed eventuale H1 ripiegato nel titolo).
export function pinnedHeadCount(
  state: EditorState,
  blocks: readonly Block[],
  sibs: readonly number[],
): number {
  let count = 0;
  while (count < sibs.length) {
    const block = blocks[sibs[count]!];
    if (!block || (block.kind !== "frontmatter" && !isHiddenHeaderBlock(state, block))) break;
    count += 1;
  }
  return count;
}

/// Vero se il puntatore è sopra la testata della pagina o nei margini laterali
/// alla stessa altezza della testata (dove `posAtCoords` cadrebbe sul blocco 0).
export function overPageHeader(view: EditorView, y: number, target: EventTarget | null): boolean {
  if (target instanceof Element && target.closest(".cm-fub-page")) return true;
  const page = view.contentDOM.querySelector<HTMLElement>(":scope > .cm-fub-page");
  if (!page) return false;
  const rect = page.getBoundingClientRect();
  return rect.height > 0 && y <= rect.bottom;
}
