// Il pannello del documento: le schede che la superficie porta nell'ispettore
// (`EditorSurface.panels`), accanto alla Struttura.
//
// Commenti: i fili nell'ordine in cui stanno nel testo, con chi, quando, il
// testo commentato e le risposte. Un clic sul testo commentato lo seleziona.
// Quando il documento si scrive, uno nuovo sulla selezione, e per ogni filo
// Rispondi, Risolvi ed Elimina; in sola lettura si leggono e basta.
//
// Revisioni: l'interruttore «Registra le modifiche» con chi le firma, e
// l'elenco delle modifiche con chi e quando, ognuna con Accetta e Rifiuta, e
// tutte insieme.
//
// Chi firma è uno, per commenti e revisioni: il campo Autore parte dal nome
// di Impostazioni › Profilo (`signer.ts`). Senza un nome il commento e la
// registrazione non partono, e il pannello dice accanto al campo che cosa
// manca (UX-6401): un nome di ripiego scritto nel file di un altro sarebbe
// una firma che nessuno ha scelto.
//
// Proprietà: la pagina, il file e il conteggio (`properties.ts`).
//
// Ogni gesto è una battuta del documento, coi comandi del motore. Una scheda
// montata ascolta il motore finché non la smonta la shell, e si ridisegna
// soltanto dove il documento è cambiato: una risposta che si sta scrivendo
// resta lì mentre si scrive altrove.
import type { SurfacePanel } from "../core/registry";
import { textButton, textField, type ButtonKind } from "../../kit";
import { resolvedLanguage, t } from "../../i18n/strings";
import { openLifetime, type Lifetime } from "../../ui/lifetime";
import { DURATION, enter, flip, prepareExit } from "../../moto";
import { setTooltip } from "../../ui/tooltip";
import { authorClass, authorSlot, authorSlots } from "./authors";
import { addComment, canComment, commentThreads, deleteComment, goToComment, replyComment, resolveComment, type Thread } from "./comments";
import type { RichEngine } from "./engine";
import { check, labelled, remark } from "./form";
import type { RichMedia } from "./panels";
import { mountProperties } from "./properties";
import { changeText, goToChange, resolveAll, resolveChange, revisions, type Change } from "./review";
import { reviewAuthor, setReviewAuthor, setTracking } from "./track";
import { loadReviewAuthor, rememberReviewAuthor } from "./signer";
import { identifier } from "../../ui/a11y";

/// Le schede, per il loro nome breve.
export type RichSideId = "comments" | "revisions" | "properties";

/// L'id con cui l'ispettore conosce ogni scheda: non si scontra con quelli
/// delle view dichiarate.
export const RICH_SIDE_VIEWS: Readonly<Record<RichSideId, string>> = {
  comments: "rich.side.comments",
  revisions: "rich.side.revisions",
  properties: "rich.side.properties",
};

/// Dove va il fuoco quando la barra apre una scheda.
export type RichSideTarget = "compose" | "list" | "author" | "count";

export interface RichSide {
  /// Le schede, sempre le stesse: la shell le rifà soltanto quando cambiano.
  readonly panels: readonly SurfacePanel[];
  /// Porta in vista la scheda `id` e le dà il fuoco; `false` se la shell non
  /// l'ha mostrata.
  show(id: RichSideId, target?: RichSideTarget): boolean;
  /// Quanti fili di commento ha il documento: il numero sul pulsante che,
  /// nello stretto, apre il pannello.
  comments(): number;
  destroy(): void;
}

/// Un'ora come la legge chi guarda, nella lingua della shell.
export function when(at: string | undefined): string {
  const date = at ? new Date(at) : null;
  if (!date || Number.isNaN(date.getTime())) return at ?? "";
  return new Intl.DateTimeFormat(resolvedLanguage(), { dateStyle: "medium", timeStyle: "short" }).format(date);
}

/// Un'azione di una voce, coi pulsanti del kit.
function button(into: HTMLElement, life: Lifetime, label: string, onPress: () => void, kind: ButtonKind = "normal"): HTMLButtonElement {
  const control = textButton({ label, kind, onPress, lifetime: life });
  into.append(control);
  return control;
}

/// Il pallino del colore di chi scrive, accanto al suo nome. Il colore lo dà
/// `paint`: il posto di un autore cambia quando ne compare uno prima di lui,
/// e una voce non si rifà per questo.
function dot(by: string | undefined): HTMLElement {
  const mark = document.createElement("span");
  mark.className = "rich-side-dot";
  mark.dataset.by = by ?? "";
  mark.setAttribute("aria-hidden", "true");
  return mark;
}

/// Dà a ogni pallino di `root` il colore del suo autore.
function paint(root: HTMLElement, slots: ReadonlyMap<string, number>): void {
  for (const mark of root.querySelectorAll<HTMLElement>(".rich-side-dot")) {
    mark.className = `rich-side-dot rich-autore ${authorClass(authorSlot(slots, mark.dataset.by))}`;
  }
}

/// Una scheda montata: il suo disposer, e dove mettere il fuoco.
interface Mounted {
  readonly host: HTMLElement;
  focus(target: RichSideTarget | undefined): void;
  /// Il nome della sessione è cambiato fuori dalla scheda (il profilo letto):
  /// il campo lo mostra, se chi scrive non ci sta scrivendo.
  syncAuthor(): void;
  close(): void;
}

/// Un campo che manca (il testo, l'autore): l'avviso accanto, che il campo
/// nomina come sua descrizione, e il campo segnato come da compilare, col
/// fuoco. Scrivere nel campo lo toglie (`answered`).
///
/// I moduli della scheda non si fanno controllare dal browser
/// (`noValidate`): con un campo obbligatorio vuoto WebKitGTK fermava l'invio
/// senza mostrare niente, e «Commenta» sembrava non fare nulla (UX-6401).
function missingField(field: HTMLInputElement | HTMLTextAreaElement, said: HTMLElement, text: string): void {
  said.id ||= identifier("rich-side-need");
  said.textContent = text;
  said.hidden = false;
  field.setAttribute("aria-invalid", "true");
  field.setAttribute("aria-describedby", said.id);
  field.focus();
}

/// Il campo che mancava ha di nuovo qualcosa: l'avviso che lo descriveva se
/// ne va.
function answered(field: HTMLInputElement | HTMLTextAreaElement): void {
  const said = field.getAttribute("aria-describedby");
  if (said) document.getElementById(said)?.toggleAttribute("hidden", true);
  field.removeAttribute("aria-invalid");
  field.removeAttribute("aria-describedby");
}

/// `reveal` chiede alla shell di mostrare la scheda con quell'id.
/// Di quanto entra una voce nuova (px).
const ENTER_PX = 4;

/// Rifà l'elenco `list` con `order`. Se `moving`, chi se ne va (`gone`) esce
/// come immagine, chi resta sale o scende al suo posto e chi arriva (`fresh`)
/// entra di qualche px. Una voce rifatta perché è cambiata non entra né esce:
/// sta dov'era. Senza moto, o con l'elenco nascosto, si rifà e basta.
function relist(
  list: HTMLElement,
  order: readonly HTMLElement[],
  change: { readonly gone: readonly HTMLElement[]; readonly fresh: ReadonlySet<HTMLElement> },
  empty: string | null,
  moving: boolean,
  life: Lifetime,
): void {
  const mutate = () => {
    list.replaceChildren(...order);
    if (empty !== null) {
      const msg = remark(list);
      msg.setAttribute("role", "listitem");
      msg.textContent = empty;
    }
  };
  if (!moving || list.getClientRects().length === 0) return mutate();
  const before = new Set(list.children);
  const leaving = change.gone.filter((el) => before.has(el)).map((el) => prepareExit(el));
  // Chi sale al posto di una voce che esce finisce col tempo dell'uscita.
  const pace = leaving.length > 0 ? { duration: DURATION.swap, easing: "ease-out" } : { spring: "snap" as const };
  flip(order.filter((el) => before.has(el)), mutate, { ...pace, scale: false, lifetime: life });
  for (const ghost of leaving) ghost.play({ to: { opacity: 0 }, duration: DURATION.swap, easing: "ease-in", lifetime: life });
  for (const el of order) if (change.fresh.has(el)) enter(el, { from: { y: ENTER_PX, opacity: 0 }, spring: "snap", whenReduced: "none", lifetime: life });
}

export function mountRichSide(engine: RichEngine, media: RichMedia, reveal: (viewId: string) => void): RichSide {
  const mounted = new Map<RichSideId, Mounted>();
  let destroyed = false;
  let counted: { doc: unknown; n: number } = { doc: null, n: 0 };

  /// La scheda dei commenti, montata in `host`.
  function mountComments(host: HTMLElement): Mounted {
    const life = openLifetime();
    const root = document.createElement("div");
    root.className = "rich-side rich-side-comments";
    host.append(root);

    // L'autore è uno, per i commenti e per le revisioni (`track.ts`).
    const author = document.createElement("input");
    author.type = "text";
    author.required = true;
    author.maxLength = 200;
    life.listen(author, "input", () => {
      setReviewAuthor(author.value);
      answered(author);
    });
    const authorField = (into: HTMLElement) => {
      const field = textField({ label: t("rich.comment.author"), lifetime: life });
      field.element.querySelector(".kit-field-box")!.replaceChildren(author);
      author.id = field.input.id;
      author.className = "kit-field-input";
      into.append(field.element);
    };
    const by = () => author.value.trim();
    // Un gesto del pannello (aggiungere, rispondere, risolvere, togliere)
    // muove le voci; una battuta nel documento no.
    let acting = false;
    const act = (run: () => unknown): void => {
      acting = true;
      try {
        run();
      } finally {
        acting = false;
      }
    };
    const area = (into: HTMLElement, label: string, rows: number) => {
      const said = document.createElement("textarea");
      said.rows = rows;
      said.required = true;
      said.maxLength = 4000;
      life.listen(said, "input", () => answered(said));
      return labelled(into, said, label);
    };

    // Il commento nuovo, sulla selezione: c'è quando il documento si scrive
    // e il formato scrive commenti.
    const compose = document.createElement("form");
    compose.className = "rich-side-compose";
    compose.noValidate = true;
    const said = area(compose, t("rich.comment.text"), 3);
    const hint = remark(compose);
    // Che cosa manca, il testo o chi firma: accanto al pulsante, fra il
    // campo Autore e lui.
    const missing = remark(compose, "alert");
    missing.hidden = true;
    const send = document.createElement("div");
    send.className = "rich-strip-panel-actions";
    const apply = textButton({ label: t("rich.comment.apply"), kind: "primary", onPress: () => {}, lifetime: life });
    apply.type = "submit";
    life.listen(compose, "submit", (event) => {
      event.preventDefault();
      if (said.value.trim() === "") return missingField(said, missing, t("rich.comment.need_text"));
      if (!by()) return missingField(author, missing, t("rich.comment.need_author"));
      act(() => {
        if (!engine.apply(addComment(said.value, by()), false)) return;
        said.value = "";
        void rememberReviewAuthor(by());
      });
    });

    const note = remark(root);
    const list = document.createElement("div");
    list.className = "rich-side-list";
    list.setAttribute("role", "list");
    list.setAttribute("aria-label", t("rich.comments"));
    root.append(compose, list);

    let writable: boolean | null = null;
    let composing = false;
    let doc: unknown = null;
    /// Ogni filo disegnato, con la firma di ciò che mostra.
    const drawn = new Map<number, { readonly el: HTMLElement; readonly sign: string; readonly life: Lifetime }>();

    function head(into: HTMLElement, comment: Thread["comment"]): void {
      const line = document.createElement("p");
      line.className = "rich-side-head";
      const name = document.createElement("strong");
      name.textContent = comment.by || t("rich.rev.anonymous");
      line.append(dot(comment.by), name);
      const date = when(comment.at);
      if (date) {
        const time = document.createElement("time");
        if (comment.at) time.dateTime = comment.at;
        time.textContent = date;
        line.append(" · ", time);
      }
      if (comment.done) line.append(` · ${t("rich.comment.resolved")}`);
      into.append(line);
      const body = document.createElement("p");
      body.className = "rich-side-text";
      body.textContent = comment.text ?? "";
      into.append(body);
    }

    /// Un filo: il testo commentato, il commento, le risposte e le azioni.
    function thread(item: Thread, own: Lifetime): HTMLElement {
      const { comment } = item;
      const el = document.createElement("div");
      el.className = "rich-side-item rich-side-comment";
      el.setAttribute("role", "listitem");
      el.dataset.comment = String(comment.id);
      if (comment.done) el.dataset.done = "";
      if (item.quote) {
        const quote = document.createElement("button");
        quote.type = "button";
        quote.className = "rich-side-quote";
        quote.textContent = item.quote;
        quote.disabled = !item.placed;
        quote.setAttribute("aria-label", t("rich.comment.go.quote", { quote: item.quote }));
        setTooltip(quote, t("rich.comment.go"));
        own.listen(quote, "click", () => engine.browse(goToComment(comment.id)));
        el.append(quote);
      }
      head(el, comment);
      for (const reply of item.replies) {
        const answer = document.createElement("div");
        answer.className = "rich-side-reply";
        answer.dataset.depth = String(Math.min(reply.depth, 3));
        head(answer, reply.comment);
        el.append(answer);
      }
      if (!writable) return el;
      const actions = document.createElement("div");
      actions.className = "rich-side-actions";
      const reply = button(actions, own, t("rich.comment.reply"), () => {
        reply.disabled = true;
        // La risposta è un `form` suo, dentro il filo.
        const form = document.createElement("form");
        form.className = "rich-side-answer";
        form.noValidate = true;
        const text = area(form, t("rich.comment.reply.text"), 2);
        if (!by()) authorField(form);
        const row = document.createElement("div");
        row.className = "rich-strip-panel-actions";
        const go = textButton({ label: t("rich.comment.reply"), kind: "primary", onPress: () => {}, lifetime: own });
        go.type = "submit";
        row.append(go);
        // Che cosa manca alla risposta, sopra il suo pulsante.
        const need = remark(form, "alert");
        need.hidden = true;
        form.append(row);
        own.listen(form, "submit", (event) => {
          event.preventDefault();
          if (text.value.trim() === "") return missingField(text, need, t("rich.comment.need_text"));
          if (!by()) return missingField(author, need, t("rich.comment.need_author"));
          act(() => {
            if (engine.apply(replyComment(comment.id, text.value, by()), false)) void rememberReviewAuthor(by());
          });
        });
        el.append(form);
        text.focus();
      });
      reply.hidden = !composing;
      button(actions, own, t(comment.done ? "rich.comment.reopen" : "rich.comment.resolve"), () => {
        act(() => engine.apply(resolveComment(comment.id, !comment.done), false));
      });
      button(actions, own, t("rich.comment.delete"), () => {
        act(() => engine.apply(deleteComment(comment.id), false));
      });
      el.append(actions);
      return el;
    }

    function draw(): void {
      // I commenti stanno fuori dal corpo: dove si scrive soltanto quello, si
      // leggono e non si cambiano.
      const nowWritable = engine.editable() && !engine.bodyOnly();
      if (nowWritable !== writable) {
        writable = nowWritable;
        composing = media.review === true && writable;
        compose.hidden = !composing;
        if (composing) {
          author.value = reviewAuthor();
          compose.replaceChildren(said.closest(".kit-field")!, hint);
          authorField(compose);
          send.replaceChildren(apply);
          compose.append(missing, send);
        }
        // Le azioni cambiano con la scrittura: i fili si rifanno tutti.
        for (const each of drawn.values()) each.life.close();
        drawn.clear();
        doc = null;
      }
      const can = composing && engine.read(canComment);
      said.disabled = !can;
      apply.disabled = !can;
      hint.textContent = composing && !can ? t("rich.comment.need_selection") : "";
      hint.hidden = hint.textContent === "";
      note.textContent = engine.editable() && engine.bodyOnly()
        ? t("rich.comment.body_only")
        : writable && media.review !== true
          ? t("rich.comment.unsupported")
          : "";
      note.hidden = note.textContent === "";

      const current = engine.state.doc;
      if (current === doc) return;
      const moving = acting && doc !== null;
      doc = current;
      const threads = engine.read((state) => commentThreads(state.doc));
      const keep = new Set<number>();
      const order: HTMLElement[] = [];
      const gone: HTMLElement[] = [];
      const fresh = new Set<HTMLElement>();
      for (const item of threads) {
        const sign = JSON.stringify([item.comment, item.quote, item.placed, item.replies]);
        const had = drawn.get(item.comment.id);
        keep.add(item.comment.id);
        if (had && had.sign === sign) {
          order.push(had.el);
          continue;
        }
        had?.life.close();
        const own = openLifetime();
        const el = thread(item, own);
        drawn.set(item.comment.id, { el, sign, life: own });
        if (!had) fresh.add(el);
        order.push(el);
      }
      for (const [id, each] of drawn) {
        if (keep.has(id)) continue;
        each.life.close();
        gone.push(each.el);
        drawn.delete(id);
      }
      relist(list, order, { gone, fresh }, threads.length === 0 ? t("rich.comment.none") : null, moving, life);
      paint(list, engine.read((state) => authorSlots(state.doc)));
    }

    draw();
    life.add(engine.subscribe(draw));
    return {
      host,
      focus(target) {
        if (target === "compose" && composing && !said.disabled) return said.focus();
        if (target === "compose" && composing && !by()) return author.focus();
        (list.querySelector<HTMLElement>("button:not(:disabled)") ?? said).focus();
      },
      syncAuthor() {
        if (document.activeElement === author || author.value.trim() !== "") return;
        author.value = reviewAuthor();
        if (author.value !== "") answered(author);
      },
      close() {
        for (const each of drawn.values()) each.life.close();
        drawn.clear();
        life.close();
        root.remove();
      },
    };
  }

  /// La scheda delle revisioni: l'interruttore, chi scrive, l'elenco.
  function mountRevisions(host: HTMLElement): Mounted {
    const life = openLifetime();
    const root = document.createElement("div");
    root.className = "rich-side rich-side-revisions";
    host.append(root);

    // L'interruttore è una casella col ruolo di `switch`: Invio la preme come
    // lo Spazio, perché è un comando.
    const head = document.createElement("div");
    head.className = "rich-side-compose";
    let acting = false;
    const act = (run: () => unknown): void => {
      acting = true;
      try {
        run();
      } finally {
        acting = false;
      }
    };
    const toggle = check(head, t("rich.track.switch"));
    toggle.setAttribute("role", "switch");
    toggle.closest("label")!.classList.add("rich-side-switch");
    const author = textField({ label: t("rich.comment.author"), lifetime: life }).element;
    const name = author.querySelector<HTMLInputElement>("input")!;
    name.maxLength = 200;
    name.required = true;
    head.append(author);
    // Un avviso, non una nota grigia: com'era, sotto il campo e del colore dei
    // suggerimenti, chi accendeva l'interruttore non lo vedeva (UX-6401).
    const need = remark(head, "alert");
    const all = document.createElement("div");
    all.className = "rich-side-actions";
    const acceptAll = button(all, life, t("rich.rev.accept_all.short"), () => act(() => engine.apply(resolveAll(true), false)));
    const rejectAll = button(all, life, t("rich.rev.reject_all.short"), () => act(() => engine.apply(resolveAll(false), false)));
    head.append(all);
    const list = document.createElement("div");
    list.className = "rich-side-list";
    list.setAttribute("role", "list");
    list.setAttribute("aria-label", t("rich.side.revisions"));
    // Fuori dall'ordine del Tab: tiene il fuoco quando l'ultima voce se ne va.
    list.tabIndex = -1;
    root.append(head, list);

    need.hidden = true;
    life.listen(name, "input", () => {
      setReviewAuthor(name.value);
      answered(name);
    });
    const flip = () => {
      const on = engine.tracking();
      if (!on && name.value.trim() === "") {
        toggle.checked = false;
        toggle.setAttribute("aria-checked", "false");
        missingField(name, need, t("rich.track.need_author"));
        return;
      }
      if (engine.apply(setTracking(!on), false) && !on) void rememberReviewAuthor(name.value);
    };
    life.listen(toggle, "change", flip);
    life.listen(toggle, "keydown", (event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      toggle.click();
    });

    let doc: unknown = null;
    let writable: boolean | null = null;
    /// Ogni voce disegnata, con la modifica di adesso: il testo prima di lei
    /// la sposta, e i suoi pulsanti la cercano dov'è.
    const drawn = new Map<string, { readonly el: HTMLElement; readonly life: Lifetime; readonly at: { change: Change } }>();

    /// Una voce: che cosa, chi, quando, il testo, e le sue due azioni.
    function entry(at: { change: Change }, text: string, own: Lifetime): HTMLElement {
      const { change } = at;
      const el = document.createElement("div");
      el.className = "rich-side-item rich-side-change";
      el.setAttribute("role", "listitem");
      el.dataset.kind = change.kind;
      const shown = text || t("rich.rev.paragraph");
      const go = document.createElement("button");
      go.type = "button";
      go.className = "rich-side-quote";
      go.textContent = shown;
      go.setAttribute("aria-label", t("rich.comment.go.quote", { quote: shown }));
      setTooltip(go, t("rich.comment.go"));
      own.listen(go, "click", () => engine.browse(goToChange(at.change.kind, at.change.from)));
      const line = document.createElement("p");
      line.className = "rich-side-head";
      const who = document.createElement("strong");
      who.textContent = change.rev.by || t("rich.rev.anonymous");
      line.append(dot(change.rev.by), t(change.kind === "ins" ? "rich.rev.kind.ins" : "rich.rev.kind.del"), " · ", who);
      const date = when(change.rev.at);
      if (date) {
        const time = document.createElement("time");
        if (change.rev.at) time.dateTime = change.rev.at;
        time.textContent = date;
        line.append(" · ", time);
      }
      el.append(line, go);
      if (writable) {
        const actions = document.createElement("div");
        actions.className = "rich-side-actions";
        button(actions, own, t("rich.rev.accept.one"), () => act(() => engine.apply(resolveChange(at.change.kind, at.change.from, true), false)));
        button(actions, own, t("rich.rev.reject.one"), () => act(() => engine.apply(resolveChange(at.change.kind, at.change.from, false), false)));
        el.append(actions);
      }
      return el;
    }

    const entries = (): HTMLElement[] => [...list.querySelectorAll<HTMLElement>(":scope > .rich-side-change")];
    const usable = (el: Element | null): el is HTMLElement =>
      el instanceof HTMLElement && el.isConnected && root.contains(el) && el.closest("[hidden]") === null &&
      !(el instanceof HTMLButtonElement || el instanceof HTMLInputElement ? el.disabled : false);

    /// Ridisegna tenendo il fuoco nella scheda. Un gesto del pannello, o un
    /// Ctrl+Z dato da qui, toglie o rimette voci e nasconde «… tutte»: il
    /// pulsante col fuoco può uscire, o essere spostato nell'elenco, e il fuoco
    /// cadrebbe su BODY, dove Ctrl+Z non arriva più al documento (IMP-126).
    /// Resta dov'era se c'è ancora; altrimenti va allo stesso pulsante della
    /// voce che ora sta al posto di quella uscita, o all'interruttore, o
    /// all'elenco. Il fuoco fuori dalla scheda non si tocca.
    function draw(): void {
      const before = document.activeElement;
      if (!(before instanceof HTMLElement) || !root.contains(before)) return paintList();
      const item = before.closest<HTMLElement>(".rich-side-change");
      const index = item ? entries().indexOf(item) : -1;
      const label = before instanceof HTMLButtonElement ? before.textContent : null;
      paintList();
      if (document.activeElement === before && usable(before)) return;
      if (usable(before)) return before.focus({ preventScroll: true });
      const left = entries();
      const near = index >= 0 ? left[Math.min(index, left.length - 1)] : undefined;
      const same = near && label !== null ? [...near.querySelectorAll("button")].find((b) => b.textContent === label) ?? null : null;
      if (usable(same)) return same.focus();
      if (usable(toggle)) return toggle.focus();
      list.focus();
    }

    /// L'interruttore, i pulsanti e l'elenco come dice il documento adesso.
    function paintList(): void {
      const on = engine.tracking();
      const nowWritable = engine.editable();
      toggle.checked = on;
      toggle.setAttribute("aria-checked", String(on));
      toggle.disabled = !nowWritable || (media.review !== true && !on) || !engine.allows(setTracking(!on));
      if (document.activeElement !== name) name.value = reviewAuthor();
      author.hidden = !nowWritable;
      if (nowWritable !== writable) {
        writable = nowWritable;
        for (const each of drawn.values()) each.life.close();
        drawn.clear();
        doc = null;
      }
      const current = engine.state.doc;
      if (current === doc) return;
      const moving = acting && doc !== null;
      doc = current;
      const changes = engine.read((state) => revisions(state.doc));
      acceptAll.hidden = rejectAll.hidden = !writable || changes.length === 0;
      // Una voce si riconosce da ciò che dice, non dal posto, che si sposta
      // con il testo prima di lei; due uguali si contano.
      const seen = new Map<string, number>();
      const keep = new Set<string>();
      const order: HTMLElement[] = [];
      const gone: HTMLElement[] = [];
      const fresh = new Set<HTMLElement>();
      for (const change of changes) {
        const text = engine.read((state) => changeText(state.doc, change));
        const base = JSON.stringify([change.kind, change.rev, text]);
        const n = seen.get(base) ?? 0;
        seen.set(base, n + 1);
        const key = `${base}#${n}`;
        keep.add(key);
        const had = drawn.get(key);
        if (had) {
          had.at.change = change;
          order.push(had.el);
          continue;
        }
        const own = openLifetime();
        const at = { change };
        const el = entry(at, text, own);
        drawn.set(key, { el, life: own, at });
        fresh.add(el);
        order.push(el);
      }
      for (const [key, each] of drawn) {
        if (keep.has(key)) continue;
        each.life.close();
        gone.push(each.el);
        drawn.delete(key);
      }
      relist(list, order, { gone, fresh }, changes.length === 0 ? t("rich.rev.none") : null, moving, life);
      paint(list, engine.read((state) => authorSlots(state.doc)));
    }

    draw();
    life.add(engine.subscribe(draw));
    return {
      host,
      focus(target) {
        // «Registra modifiche» della barra senza un nome: la scheda dice
        // perché non è partita, accanto al campo.
        if (target === "author" && !author.hidden && name.value.trim() === "") return missingField(name, need, t("rich.track.need_author"));
        if (target === "author" && !author.hidden) return name.focus();
        (toggle.disabled ? list.querySelector<HTMLElement>("button") : toggle)?.focus();
      },
      syncAuthor() {
        if (document.activeElement === name || name.value.trim() !== "") return;
        name.value = reviewAuthor();
        if (name.value !== "") answered(name);
      },
      close() {
        for (const each of drawn.values()) each.life.close();
        drawn.clear();
        life.close();
        root.remove();
      },
    };
  }

  const MOUNTS: Record<RichSideId, (host: HTMLElement) => Mounted> = {
    comments: mountComments,
    revisions: mountRevisions,
    properties: (host) => {
      const shown = mountProperties(engine, media.format, host);
      return { host, focus: (target) => shown.focus(target === "count" ? "count" : undefined), syncAuthor: () => {}, close: () => shown.close() };
    },
  };

  const panel = (id: RichSideId, title: () => string, icon: string): SurfacePanel => ({
    id: RICH_SIDE_VIEWS[id],
    title,
    icon,
    mount(host) {
      mounted.get(id)?.close();
      const made = MOUNTS[id](host);
      mounted.set(id, made);
      // Accetta, Rifiuta, Risolvi lasciano il fuoco sul pulsante: Ctrl+Z da
      // lì annulla nel documento, perché la scheda sta nell'ispettore
      // (`ui/off-sheet-keys.ts`).
      return () => {
        made.close();
        if (mounted.get(id) === made) mounted.delete(id);
      };
    },
  });

  // Il nome del profilo arriva dopo che le schede si sono montate: lo
  // prendono i campi ancora vuoti.
  void loadReviewAuthor().then(() => {
    if (destroyed) return;
    for (const each of mounted.values()) each.syncAuthor();
  });

  const all: readonly SurfacePanel[] = [
    panel("comments", () => t("rich.comments"), "rc-comments"),
    panel("revisions", () => t("rich.side.revisions"), "rc-track"),
    panel("properties", () => t("rich.side.properties"), "rc-page"),
  ];

  return {
    panels: all,
    show(id, target) {
      if (destroyed) return false;
      reveal(RICH_SIDE_VIEWS[id]);
      const shown = mounted.get(id);
      if (!shown?.host.isConnected) return false;
      shown.focus(target);
      return true;
    },
    comments() {
      const doc = engine.state.doc;
      if (doc !== counted.doc) counted = { doc, n: engine.read((state) => commentThreads(state.doc).length) };
      return counted.n;
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      for (const each of mounted.values()) each.close();
      mounted.clear();
    },
  };
}
