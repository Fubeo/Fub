// Due voci del menu del blocco (`handles.ts`) che vengono da altre parti
// della Live: «Commenta», che è il comando dei commenti (Ctrl Alt M), e
// «Mostra come» di una scheda, che è lo stesso gesto della barra della scheda
// (`block-groups.ts`, `showEmbedAt`). Qui stanno la regola e le voci; il menu
// le mette al posto del prototipo (`blockMenu`, righe 2886 e 2888 dello
// script).
import { EditorSelection, type EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import type { MenuItem } from "../../../../../ui/menu";
import { displayBinding } from "../../../../../ui/commands";
import { liveStrings } from "../strings";
import { cellShownAsValue, cellValueRef } from "../cell-value";
import { embedRangeAtLine, liveCardDisplay, liveCardEmbed, showEmbedAt } from "../live-cards";
import { COMMENT_CHORD } from "../comments/discussions";
import type { Block } from "./model";

/// I segni in testa alla prima riga di un blocco: rientro, segno di elenco
/// con la casella, cancelletti di un titolo, `>` di una citazione.
const LEAD = /^\s*(?:(?:[-*+]|\d{1,9}[.)])\s+(?:\[[^\]\r\n]\]\s+)?|#{1,6}\s+|(?:>\s?)+)?/u;

/// Dove il cursore va perché il comando dei commenti prenda il blocco: dove
/// comincia il suo testo, dopo i segni.
export function commentPoint(state: EditorState, block: Block): number {
  const line = state.doc.lineAt(block.from);
  return Math.min(line.to, line.from + LEAD.exec(line.text)![0].length);
}

/// «Commenta» sul blocco: col cursore nel blocco, senza testo scelto, il
/// comando dei commenti commenta tutto il blocco e ne apre il campo, come
/// `commentBlock` del prototipo. Un cursore già nel blocco resta dov'è.
export function commentBlock(view: EditorView, block: Block, comment: () => void): void {
  const main = view.state.selection.main;
  if (!main.empty || main.head < block.from || main.head > block.to) {
    view.dispatch({ selection: EditorSelection.cursor(commentPoint(view.state, block)) });
  }
  comment();
}

/// I blocchi di testo che «Commenta» prende, come `textBlk` del prototipo
/// (riga 2746): paragrafi, titoli, voci, attività, citazioni, riquadri e
/// blocchi a scomparsa. Non il codice, le tabelle o una scheda.
const COMMENTABLE: ReadonlySet<Block["kind"]> = new Set(["paragraph", "heading", "bullet", "ordered", "task", "quote", "callout", "details"]);

export function commentable(state: EditorState, block: Block): boolean {
  return COMMENTABLE.has(block.kind) && !(block.kind === "paragraph" && embedRangeAtLine(state, block.from));
}

/// La voce «Commenta», con la scorciatoia dei commenti.
export function commentItem(run: () => void): MenuItem {
  return { label: liveStrings.t("blocks.menu.comment"), icon: "fmt-comment", hint: displayBinding(COMMENT_CHORD), run };
}

export type Display = "card" | "link" | "row" | "value";

/// «Mostra come» di un blocco che è una scheda sola: scheda, link, riga e,
/// per una cella sola di un foglio, il valore nel testo. È spuntato il modo
/// di adesso; `pick` dà il gesto di ogni scelta, che rilegge l'embed quando
/// si usa (`showAs`). `null` se il blocco non è una scheda.
export function showAsItem(state: EditorState, block: Block, pick: (as: Display) => () => void): MenuItem | null {
  const line = state.doc.lineAt(block.from);
  if (block.kind !== "paragraph" || block.to > line.to || !embedRangeAtLine(state, line.from)) return null;
  const embed = liveCardEmbed(line.text.trim());
  if (!embed) return null;
  const cell = cellValueRef(embed.page, embed.subpath === null ? null : embed.subpath.slice(1)) !== null;
  const now: Display = cell && cellShownAsValue(embed.alias) ? "value" : liveCardDisplay(embed.alias);
  const choices: Display[] = ["card", "link", "row", ...(cell ? ["value" as const] : [])];
  const labels = choices.map((as) => liveStrings.t(`blockgroup.card.show.${as}`));
  return {
    label: liveStrings.t("blockgroup.card.show"),
    description: labels.map((label) => label.toLocaleLowerCase()).join(", "),
    icon: "eye",
    items: choices.map((as, i): MenuItem => ({ label: labels[i]!, choice: "radio", checked: as === now, run: pick(as) })),
  };
}

/// Il gesto di «Mostra come» sulla riga che comincia a `from`: la transazione,
/// o `null` se lì non c'è più la scheda o se non cambierebbe niente.
export function showAs(state: EditorState, from: number, as: Display): ReturnType<typeof showEmbedAt> {
  const range = from <= state.doc.length ? embedRangeAtLine(state, from) : null;
  return range ? showEmbedAt(state, range, as) : null;
}
