// Protezione dei blocchi nascosti sotto la testata della pagina (frontmatter
// chiuso e primo H1 ripiegato nel titolo): nessuna maniglia, nessun
// trascinamento e nessun rilascio prima di loro.
import { Facet, type EditorState, type TransactionSpec } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { frontmatterRange } from "../render";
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

/// Dove va il cursore di un'azione data quando sta prima di ciò che la testata
/// copre, lo YAML chiuso e l'H1 ripiegato (una nota appena aperta): sotto, dove
/// comincia il testo che si vede. Lì davanti si scriverebbe al buio, o niente.
/// Se la nota finisce prima, apre la riga su cui scrivere. `null` se il cursore
/// è già nel testo, nello YAML aperto o in un commento sopra il titolo.
export function belowTitle(state: EditorState): TransactionSpec | null {
  const { main, ranges } = state.selection;
  if (!main.empty || ranges.length > 1) return null;
  const hiddenUntil = state.facet(headerHiddenUntil);
  const yaml = main.head === 0 ? frontmatterRange(state.doc) : null;
  if (!yaml && (hiddenUntil < 0 || main.head > hiddenUntil)) return null;
  // Davanti all'H1 lo dice la protezione del titolo (`foldGuard`), che fa
  // scendere un cursore appena la selezione passa da lei.
  const head = yaml
    ? hiddenUntil >= 0 ? Math.min(state.doc.length, hiddenUntil + 1) : yaml.to
    : state.update({ selection: state.selection }).newSelection.main.head;
  // Una nota che finisce con la chiusura dello YAML: il testo scritto in cima
  // lo porta sotto la protezione dello YAML (`guardOpening`), con l'a capo.
  if (head === main.head || head === yaml?.to && head === state.doc.length && hiddenUntil < 0 && state.doc.lineAt(head).length > 0) return null;
  if (state.doc.lineAt(head).from === head) return { selection: { anchor: head } };
  return { changes: { from: head, insert: state.lineBreak }, selection: { anchor: head + 1 }, userEvent: "input" };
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
