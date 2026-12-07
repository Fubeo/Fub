// Riquadro «Commenti» del margine (Piano 7 T46, portato da `PLAN-ui/src/xlsx-side.js` 39–44).
// Elenca tutti i commenti della cartella letti da `fub.comments`, evidenzia con
// `aria-current="true"` quello della cella attiva e consente salto ed eliminazione.

import { iconEl } from "../../../ui/icons";
import { gridSideText } from "./strings";

export interface GridCommentReply {
  readonly author: string;
  readonly text: string;
}

export interface GridCommentItem {
  readonly sheet: string;
  readonly sheetName?: string;
  readonly cell: string;
  readonly cellPreview?: string;
  readonly author: string;
  readonly text: string;
  readonly replies: readonly GridCommentReply[];
  readonly resolved: boolean;
}

export interface CommentsPanelOptions {
  readonly items: readonly GridCommentItem[];
  readonly activeSheet: string;
  readonly activeCell: string;
  readonly readOnly?: boolean;
  readonly onSelect: (item: GridCommentItem) => void;
  readonly onDelete?: (item: GridCommentItem) => void;
}

export function renderCommentsPanel(container: HTMLElement, opts: CommentsPanelOptions): void {
  const doc = container.ownerDocument;
  container.textContent = "";

  if (opts.items.length === 0) {
    const empty = doc.createElement("div");
    empty.className = "empty";
    const title = doc.createElement("p");
    title.textContent = gridSideText("noComments");
    const hint = doc.createElement("small");
    hint.textContent = gridSideText("noCommentsHint");
    empty.append(title, hint);
    container.append(empty);
    return;
  }

  const activeCellUpper = opts.activeCell.toUpperCase();

  for (const item of opts.items) {
    const card = doc.createElement("div");
    card.className = "note-card click dx-card";
    card.setAttribute("role", "link");
    card.tabIndex = 0;
    if (item.sheet === opts.activeSheet && item.cell.toUpperCase() === activeCellUpper) {
      card.setAttribute("aria-current", "true");
    }

    const q = doc.createElement("q");
    const refLabel = item.sheetName ? `${item.sheetName}!${item.cell}` : item.cell;
    q.textContent = item.cellPreview ? `${refLabel} · ${item.cellPreview}` : refLabel;

    const head = doc.createElement("div");
    const who = doc.createElement("b");
    who.textContent = item.author;
    head.append(who);

    if (!opts.readOnly && opts.onDelete) {
      const actions = doc.createElement("span");
      actions.className = "dx-cas";
      const delBtn = doc.createElement("button");
      delBtn.type = "button";
      delBtn.className = "dx-ca";
      delBtn.setAttribute("aria-label", gridSideText("deleteComment"));
      const trash = iconEl("trash");
      if (trash) delBtn.append(trash);
      const onDelete = opts.onDelete;
      delBtn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        onDelete(item);
      });
      actions.append(delBtn);
      head.append(actions);
    }

    const body = doc.createElement("p");
    body.textContent = item.text;

    card.append(q, head, body);

    for (const reply of item.replies) {
      const re = doc.createElement("div");
      re.className = "dx-re";
      const rHead = doc.createElement("div");
      const rWho = doc.createElement("b");
      rWho.textContent = reply.author;
      rHead.append(rWho);
      const rText = doc.createElement("p");
      rText.textContent = reply.text;
      re.append(rHead, rText);
      card.append(re);
    }

    const trigger = () => opts.onSelect(item);
    card.addEventListener("click", trigger);
    card.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" || ev.key === " ") {
        ev.preventDefault();
        trigger();
      }
    });

    container.append(card);
  }
}
