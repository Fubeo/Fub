// Pannello «Commenti» e filo di discussione del documento (Piano 7 T29, portato
// da `PLAN-ui/src/docx-side.js` 68–125).

import { composingKey } from "../../../kit/ime";
import { iconEl } from "../../../ui/icons";
import { docSideText } from "./strings";

export interface DocCommentReply {
  readonly author: string;
  readonly when: string;
  readonly text: string;
}

export interface DocCommentItem {
  readonly id: string;
  readonly quote: string;
  readonly author: string;
  readonly when: string;
  readonly text: string;
  readonly replies: readonly DocCommentReply[];
  readonly done: boolean;
}

export interface DocCommentsPanelOptions {
  readonly items: readonly DocCommentItem[];
  readonly activeId: string | null;
  readonly readOnly?: boolean;
  readonly onSelect: (id: string) => void;
  readonly onToggleDone: (id: string) => void;
  readonly onDelete: (id: string) => void;
}

export interface DocCommentThreadOptions {
  readonly comment: DocCommentItem;
  readonly readOnly?: boolean;
  /** Fub non conosce ancora il nome di chi risponde: il filo lo chiede (`author.ts`). */
  readonly askName?: boolean;
  /** `name` è quello scritto nel campo, o `null` senza il campo. */
  readonly onReply: (id: string, text: string, name: string | null) => void;
  readonly onToggleDone: (id: string) => void;
  readonly onDelete: (id: string) => void;
}

function cut80(text: string): string {
  return text.length > 80 ? `${text.slice(0, 78)}…` : text;
}

export function renderDocCommentsPanel(container: HTMLElement, opts: DocCommentsPanelOptions): void {
  const doc = container.ownerDocument;
  const readOnly = Boolean(opts.readOnly);
  container.textContent = "";

  if (opts.items.length === 0) {
    // Come i pannelli del foglio (`.xl-side .vuoto`): il titolo in grassetto, poi il suggerimento.
    const empty = doc.createElement("div");
    empty.className = "vuoto";
    const title = doc.createElement("b");
    title.textContent = docSideText("noComments");
    empty.append(title, docSideText("noCommentsHint"));
    container.append(empty);
    return;
  }

  for (const c of opts.items) {
    const card = doc.createElement("div");
    card.className = "note-card click dx-card";
    card.dataset.dxCm = c.id;
    card.setAttribute("role", "link");
    card.tabIndex = 0;
    if (c.done) card.dataset.done = "";
    if (opts.activeId === c.id) card.setAttribute("aria-current", "true");

    const head = doc.createElement("div");
    head.className = "dx-card-head";
    const who = doc.createElement("b");
    who.textContent = c.author.trim() || docSideText("anonymous");
    const time = doc.createElement("time");
    time.textContent = c.when;
    head.append(who, time);

    if (!readOnly) {
      const actions = doc.createElement("span");
      actions.className = "dx-cas";

      const doneBtn = doc.createElement("button");
      doneBtn.type = "button";
      doneBtn.className = "dx-ca";
      doneBtn.dataset.dxDone = c.id;
      doneBtn.setAttribute("aria-label", docSideText(c.done ? "reopen" : "resolve"));
      const doneIc = iconEl(c.done ? "restore" : "check");
      if (doneIc) doneBtn.append(doneIc);
      doneBtn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        opts.onToggleDone(c.id);
      });

      const dropBtn = doc.createElement("button");
      dropBtn.type = "button";
      dropBtn.className = "dx-ca";
      dropBtn.dataset.dxDrop = c.id;
      dropBtn.setAttribute("aria-label", docSideText("delete"));
      const trashIc = iconEl("trash");
      if (trashIc) dropBtn.append(trashIc);
      dropBtn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        opts.onDelete(c.id);
      });

      actions.append(doneBtn, dropBtn);
      head.append(actions);
    }

    const body = doc.createElement("p");
    body.textContent = c.text;
    // Il testo commentato, dove si conosce: senza, niente citazione vuota.
    if (c.quote) {
      const q = doc.createElement("q");
      q.textContent = cut80(c.quote);
      card.append(q);
    }
    card.append(head, body);

    for (const r of c.replies) {
      const re = doc.createElement("div");
      re.className = "dx-re";
      const rHead = doc.createElement("div");
      const rWho = doc.createElement("b");
      rWho.textContent = r.author.trim() || docSideText("anonymous");
      const rTime = doc.createElement("time");
      rTime.textContent = r.when;
      rHead.append(rWho, rTime);
      const rText = doc.createElement("p");
      rText.textContent = r.text;
      re.append(rHead, rText);
      card.append(re);
    }

    if (c.done) {
      const res = doc.createElement("small");
      res.className = "dx-res";
      res.textContent = docSideText("resolved");
      card.append(res);
    }

    const trigger = () => opts.onSelect(c.id);
    card.addEventListener("click", trigger);
    // Solo la scheda stessa: Invio su accetta, rifiuta o elimina, che stanno
    // dentro, è il loro clic, e fermarlo qui lo cancellerebbe.
    card.addEventListener("keydown", (ev) => {
      if (ev.target !== card) return;
      if (ev.key === "Enter" || ev.key === " ") {
        ev.preventDefault();
        trigger();
      }
    });

    container.append(card);
  }
}

/** Il campo «Il tuo nome», quando Fub non sa ancora chi firma. */
function appendNameField(root: HTMLElement): HTMLInputElement {
  const doc = root.ownerDocument;
  const label = doc.createElement("label");
  label.textContent = docSideText("nameLabel");
  const name = doc.createElement("input");
  name.className = "of-in";
  name.autocomplete = "name";
  name.dataset.x = "name";
  label.append(name);
  const hint = doc.createElement("small");
  hint.className = "of-note";
  hint.textContent = docSideText("nameHint");
  root.append(label, hint);
  return name;
}

/** Il modulo «Nuovo commento» (`dxCommentNew` del prototipo): `onSend` ha il testo e il nome scritto, se chiesto. */
export function fillNewComment(root: HTMLElement, opts: { readonly askName: boolean; readonly onSend: (text: string, name: string | null) => void }): void {
  const doc = root.ownerDocument;
  root.classList.add("of-form", "dx-thread");
  const label = doc.createElement("label");
  label.textContent = docSideText("newComment");
  const ta = doc.createElement("textarea");
  ta.className = "of-in";
  ta.rows = 3;
  ta.placeholder = docSideText("newCommentPlaceholder");
  label.append(ta);
  const name = opts.askName ? appendNameField(root) : null;
  const row = doc.createElement("div");
  row.className = "of-row";
  const keys = doc.createElement("span");
  keys.className = "of-note";
  keys.textContent = docSideText("newCommentKeys");
  const grow = doc.createElement("span");
  grow.className = "grow";
  const go = doc.createElement("button");
  go.type = "button";
  go.className = "of-btn of-btn-pri";
  go.dataset.x = "ok";
  go.textContent = docSideText("newCommentSend");
  const send = (): void => {
    const text = ta.value.trim();
    if (text) opts.onSend(text, name ? name.value : null);
    else ta.focus();
  };
  go.addEventListener("click", send);
  ta.addEventListener("keydown", (ev) => {
    // Invio che chiude una composizione (IME) sceglie la parola, non invia.
    if (ev.key !== "Enter" || ev.shiftKey || composingKey(ev)) return;
    ev.preventDefault();
    send();
  });
  row.append(keys, grow, go);
  root.prepend(label);
  root.append(row);
}

export function renderCommentThread(doc: Document, opts: DocCommentThreadOptions): HTMLDivElement {
  const root = doc.createElement("div");
  root.className = "of-pop";
  fillCommentThread(root, opts);
  return root;
}

/**
 * Riempie il riquadro del filo (`.of-pop` di `officePop`) da capo: la
 * citazione, i messaggi, la risposta e i pulsanti. Si richiama dopo ogni
 * cambio, così il filo dice sempre il commento di adesso.
 */
export function fillCommentThread(root: HTMLElement, opts: DocCommentThreadOptions): void {
  const doc = root.ownerDocument;
  const { comment } = opts;
  const readOnly = Boolean(opts.readOnly);
  root.classList.add("of-form", "dx-thread");
  root.textContent = "";

  const says = doc.createElement("div");
  says.className = "dx-says";

  const appendSay = (author: string, when: string, text: string) => {
    const say = doc.createElement("div");
    say.className = "dx-say";
    const h = doc.createElement("div");
    const b = doc.createElement("b");
    b.textContent = author.trim() || docSideText("anonymous");
    const t = doc.createElement("time");
    t.textContent = when;
    h.append(b, t);
    const p = doc.createElement("p");
    p.textContent = text;
    say.append(h, p);
    says.append(say);
  };

  appendSay(comment.author, comment.when, comment.text);
  for (const r of comment.replies) appendSay(r.author, r.when, r.text);

  if (comment.quote) {
    const q = doc.createElement("q");
    q.textContent = cut80(comment.quote);
    root.append(q);
  }
  root.append(says);

  if (!readOnly) {
    const name = opts.askName ? appendNameField(root) : null;
    const ta = doc.createElement("textarea");
    ta.className = "of-in";
    ta.rows = 2;
    ta.placeholder = docSideText("replyPlaceholder");
    ta.setAttribute("aria-label", docSideText("reply"));

    const row = doc.createElement("div");
    row.className = "of-row";

    const doneBtn = doc.createElement("button");
    doneBtn.type = "button";
    doneBtn.className = "of-btn";
    doneBtn.dataset.x = "done";
    doneBtn.textContent = docSideText(comment.done ? "reopen" : "resolve");
    doneBtn.addEventListener("click", () => opts.onToggleDone(comment.id));

    const rmBtn = doc.createElement("button");
    rmBtn.type = "button";
    rmBtn.className = "of-btn";
    rmBtn.dataset.x = "rm";
    rmBtn.textContent = docSideText("delete");
    rmBtn.addEventListener("click", () => opts.onDelete(comment.id));

    const grow = doc.createElement("span");
    grow.className = "grow";

    const sendBtn = doc.createElement("button");
    sendBtn.type = "button";
    sendBtn.className = "of-btn of-btn-pri";
    sendBtn.dataset.x = "re";
    sendBtn.textContent = docSideText("reply");

    const submitReply = () => {
      const txt = ta.value.trim();
      if (!txt) {
        ta.focus();
        return;
      }
      ta.value = "";
      opts.onReply(comment.id, txt, name ? name.value : null);
    };

    sendBtn.addEventListener("click", submitReply);
    ta.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" && !ev.shiftKey && !composingKey(ev)) {
        ev.preventDefault();
        submitReply();
      }
    });

    row.append(doneBtn, rmBtn, grow, sendBtn);
    root.append(ta, row);
  }
}
