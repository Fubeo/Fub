// Riquadro «Commenti» della barra destra, come quello del simulatore
// (`xlsx-side.js`): le schede dei commenti del foglio aperto, quella della
// cella attiva segnata con `aria-current`; il clic porta alla cella, il
// cestino lo elimina. Disegna soltanto: i dati li legge `pannelli.ts`.

import { iconEl } from "../../../ui/icons";
import { setTooltip } from "../../../ui/tooltip";
import { gridSideText } from "./strings";

export interface GridCommentReply {
  readonly author: string;
  readonly text: string;
  /// Quando, già scritto per chi legge; vuoto se il file non lo dice.
  readonly when: string;
}

export interface GridCommentItem {
  readonly sheet: string;
  readonly cell: string;
  readonly cellPreview?: string;
  readonly author: string;
  readonly text: string;
  readonly when: string;
  readonly replies: readonly GridCommentReply[];
  readonly resolved: boolean;
}

export interface CommentsPanelOptions {
  /// I commenti del foglio aperto, in ordine di riga e colonna.
  readonly items: readonly GridCommentItem[];
  readonly activeCell: string;
  readonly readOnly?: boolean;
  readonly onSelect: (item: GridCommentItem) => void;
  readonly onDelete?: (item: GridCommentItem) => void;
}

/// Chi scrive e quando, nella stessa riga.
function byline(doc: Document, author: string, when: string): DocumentFragment {
  const part = doc.createDocumentFragment();
  const who = doc.createElement("b");
  who.textContent = author;
  part.append(who);
  if (when !== "") {
    const time = doc.createElement("time");
    time.textContent = when;
    part.append(time);
  }
  return part;
}

/// Il vuoto del simulatore: una riga in grassetto e come aggiungerne uno.
function renderEmpty(doc: Document): HTMLDivElement {
  const empty = doc.createElement("div");
  empty.className = "vuoto";
  const title = doc.createElement("b");
  title.textContent = gridSideText("noComments");
  const key = doc.createElement("kbd");
  key.textContent = gridSideText("noCommentsKey");
  empty.append(
    title,
    doc.createTextNode(gridSideText("noCommentsBefore")),
    key,
    doc.createTextNode(gridSideText("noCommentsAfter")),
  );
  return empty;
}

export function renderCommentsPanel(container: HTMLElement, opts: CommentsPanelOptions): void {
  const doc = container.ownerDocument;
  container.textContent = "";
  if (opts.items.length === 0) {
    container.append(renderEmpty(doc));
    return;
  }
  const here = opts.activeCell.toUpperCase();
  for (const item of opts.items) {
    const card = doc.createElement("div");
    card.className = "note-card click dx-card";
    card.setAttribute("role", "link");
    card.tabIndex = 0;
    if (item.cell.toUpperCase() === here) card.setAttribute("aria-current", "true");
    if (item.resolved) card.dataset.done = "";

    const quote = doc.createElement("q");
    quote.textContent = item.cellPreview ? `${item.cell} · ${item.cellPreview}` : item.cell;

    const head = doc.createElement("div");
    head.className = "dx-card-head";
    head.append(byline(doc, item.author, item.when));
    if (!opts.readOnly && opts.onDelete) {
      const actions = doc.createElement("span");
      actions.className = "dx-cas";
      const drop = doc.createElement("button");
      drop.type = "button";
      drop.className = "dx-ca";
      drop.dataset.dxDrop = "";
      drop.setAttribute("aria-label", gridSideText("deleteComment"));
      setTooltip(drop, gridSideText("deleteComment"));
      const trash = iconEl("trash");
      if (trash) drop.append(trash);
      const onDelete = opts.onDelete;
      drop.addEventListener("click", (event) => {
        event.stopPropagation();
        onDelete(item);
      });
      drop.addEventListener("keydown", (event) => event.stopPropagation());
      actions.append(drop);
      head.append(actions);
    }

    const body = doc.createElement("p");
    body.textContent = item.text;
    card.append(quote, head, body);

    for (const reply of item.replies) {
      const re = doc.createElement("div");
      re.className = "dx-re";
      const replyHead = doc.createElement("div");
      replyHead.append(byline(doc, reply.author, reply.when));
      const text = doc.createElement("p");
      text.textContent = reply.text;
      re.append(replyHead, text);
      card.append(re);
    }

    const select = () => opts.onSelect(item);
    card.addEventListener("click", select);
    card.addEventListener("keydown", (event) => {
      if (event.target !== card || (event.key !== "Enter" && event.key !== " ")) return;
      event.preventDefault();
      select();
    });
    container.append(card);
  }
}
