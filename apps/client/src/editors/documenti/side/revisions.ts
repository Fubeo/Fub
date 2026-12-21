// Pannello «Revisioni» del documento (Piano 7 T29, portato da `PLAN-ui/src/docx-side.js` 107–115).

import { composingKey } from "../../../kit/ime";
import { iconEl } from "../../../ui/icons";
import { docSideText } from "./strings";

export interface DocRevisionItem {
  readonly id: string;
  /**
   * `ins`, `del` e `rep` come il prototipo; `fmt` (un formato cambiato) e
   * `other` (celle unite o divise, e ciò che il motore aggiungerà) il
   * prototipo non li ha, il motore sì.
   */
  readonly kind: "ins" | "del" | "rep" | "fmt" | "other";
  readonly author: string;
  readonly when: string;
  readonly text: string;
  readonly text2?: string;
}

export interface RevisionsPanelOptions {
  readonly tracking: boolean;
  readonly items: readonly DocRevisionItem[];
  readonly readOnly?: boolean;
  readonly pageSize?: number;
  readonly onToggleTrack: (next: boolean, from: HTMLElement) => void;
  readonly onSelect: (id: string) => void;
  readonly onAccept: (id: string) => void;
  readonly onReject: (id: string) => void;
  readonly onAcceptAll: () => void;
  readonly onRejectAll: () => void;
}

const DEFAULT_PAGE_SIZE = 100;

function cut80(text: string): string {
  return text.length > 80 ? `${text.slice(0, 78)}…` : text;
}

export function renderRevisionsPanel(container: HTMLElement, opts: RevisionsPanelOptions): void {
  const doc = container.ownerDocument;
  const readOnly = Boolean(opts.readOnly);
  const pageSize = Math.max(10, opts.pageSize ?? DEFAULT_PAGE_SIZE);
  let limit = pageSize;

  const paint = () => {
    container.textContent = "";

    const top = doc.createElement("div");
    top.className = "dx-side-top";
    const tog = doc.createElement("button");
    tog.type = "button";
    tog.className = "tog";
    tog.setAttribute("role", "switch");
    tog.setAttribute("aria-checked", String(opts.tracking));
    tog.dataset.dxTrack = "";
    if (readOnly) tog.disabled = true;
    const label = doc.createElement("span");
    label.textContent = docSideText("trackChanges");
    const knob = doc.createElement("i");
    tog.append(label, knob);
    tog.addEventListener("click", () => {
      if (!readOnly) opts.onToggleTrack(!opts.tracking, tog);
    });
    top.append(tog);
    container.append(top);

    if (opts.items.length === 0) {
      // Come i pannelli del foglio (`.xl-side .vuoto`): il titolo in grassetto, poi il suggerimento.
      const empty = doc.createElement("div");
      empty.className = "vuoto";
      const title = doc.createElement("b");
      title.textContent = docSideText("noRevisions");
      empty.append(title, docSideText("noRevisionsHint"));
      container.append(empty);
      return;
    }

    const shown = opts.items.slice(0, limit);
    for (const r of shown) {
      const card = doc.createElement("div");
      card.className = "note-card click dx-card";
      card.dataset.dxRev = r.id;
      card.setAttribute("role", "link");
      card.tabIndex = 0;

      const head = doc.createElement("div");
      head.className = "dx-card-head";
      const who = doc.createElement("b");
      who.textContent = r.author.trim() || docSideText("anonymous");
      const time = doc.createElement("time");
      time.textContent = r.when;
      head.append(who, time);

      if (!readOnly) {
        const actions = doc.createElement("span");
        actions.className = "dx-cas";

        const acc = doc.createElement("button");
        acc.type = "button";
        acc.className = "dx-ca";
        acc.dataset.dxAcc = r.id;
        acc.setAttribute("aria-label", docSideText("accept"));
        const checkIc = iconEl("check");
        if (checkIc) acc.append(checkIc);
        acc.addEventListener("click", (ev) => {
          ev.stopPropagation();
          opts.onAccept(r.id);
        });

        const rej = doc.createElement("button");
        rej.type = "button";
        rej.className = "dx-ca";
        rej.dataset.dxRej = r.id;
        rej.setAttribute("aria-label", docSideText("reject"));
        const closeIc = iconEl("close");
        if (closeIc) rej.append(closeIc);
        rej.addEventListener("click", (ev) => {
          ev.stopPropagation();
          opts.onReject(r.id);
        });

        actions.append(acc, rej);
        head.append(actions);
      }

      const body = doc.createElement("p");
      if (r.kind === "rep") {
        body.append(doc.createTextNode(`${docSideText("replaced")}: `));
        const del = doc.createElement("del");
        del.textContent = cut80(r.text);
        const ins = doc.createElement("ins");
        ins.textContent = cut80(r.text2 ?? "");
        body.append(del, doc.createTextNode(" → "), ins);
      } else if (r.kind === "ins" || r.kind === "del") {
        body.append(doc.createTextNode(`${docSideText(r.kind === "ins" ? "added" : "deleted")}: `));
        const mark = doc.createElement(r.kind);
        mark.textContent = cut80(r.text);
        body.append(mark);
      } else {
        // Un formato o una tabella cambiati: il testo resta com'è, senza segno.
        body.append(doc.createTextNode(`${docSideText(r.kind === "fmt" ? "formatted" : "changed")}: ${cut80(r.text)}`));
      }

      card.append(head, body);
      const trigger = () => opts.onSelect(r.id);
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

    if (opts.items.length > limit) {
      const moreBtn = doc.createElement("button");
      moreBtn.type = "button";
      moreBtn.className = "of-btn";
      moreBtn.dataset.dxMore = "";
      moreBtn.textContent = docSideText("showMore", { n: opts.items.length - limit });
      moreBtn.addEventListener("click", () => {
        limit += pageSize;
        paint();
      });
      container.append(moreBtn);
    }

    if (opts.items.length > 1 && !readOnly) {
      const allRow = doc.createElement("div");
      allRow.className = "dx-side-all";
      const accAll = doc.createElement("button");
      accAll.type = "button";
      accAll.className = "of-btn";
      accAll.dataset.dxAll = "1";
      accAll.textContent = docSideText("acceptAll");
      accAll.addEventListener("click", () => opts.onAcceptAll());

      const rejAll = doc.createElement("button");
      rejAll.type = "button";
      rejAll.className = "of-btn";
      rejAll.dataset.dxAll = "0";
      rejAll.textContent = docSideText("rejectAll");
      rejAll.addEventListener("click", () => opts.onRejectAll());

      allRow.append(accAll, rejAll);
      container.append(allRow);
    }
  };

  paint();
}

/**
 * Il modulo che chiede chi registra, la prima volta che «Registra modifiche»
 * si accende senza un nome nelle Impostazioni (e con la firma del vault
 * accesa): il motore firma ogni revisione col nome che ha, e un nome
 * cambiato dopo non riscrive quelle già fatte. «Registra» con il campo vuoto
 * ci torna; «Senza nome» registra firmando «Anonimo».
 */
export function fillTrackName(root: HTMLElement, opts: { readonly onGo: (name: string) => void; readonly onSkip: () => void }): void {
  const doc = root.ownerDocument;
  root.classList.add("of-form", "dx-track-name");
  const label = doc.createElement("label");
  label.textContent = docSideText("nameLabel");
  const name = doc.createElement("input");
  name.className = "of-in";
  name.autocomplete = "name";
  name.dataset.x = "name";
  label.append(name);
  const hint = doc.createElement("small");
  hint.className = "of-note";
  hint.textContent = docSideText("trackNameHint");
  const row = doc.createElement("div");
  row.className = "of-row";
  const grow = doc.createElement("span");
  grow.className = "grow";
  const skip = doc.createElement("button");
  skip.type = "button";
  skip.className = "of-btn";
  skip.dataset.x = "skip";
  skip.textContent = docSideText("trackNameSkip");
  const go = doc.createElement("button");
  go.type = "button";
  go.className = "of-btn of-btn-pri";
  go.dataset.x = "ok";
  go.textContent = docSideText("trackNameGo");
  const send = (): void => {
    if (name.value.trim()) opts.onGo(name.value);
    else name.focus();
  };
  go.addEventListener("click", send);
  skip.addEventListener("click", () => opts.onSkip());
  name.addEventListener("keydown", (ev) => {
    // Invio che chiude una composizione (IME) sceglie la parola, non registra.
    if (ev.key !== "Enter" || composingKey(ev)) return;
    ev.preventDefault();
    send();
  });
  row.append(grow, skip, go);
  root.append(label, hint, row);
}
