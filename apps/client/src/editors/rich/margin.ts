// I commenti a margine della pagina, come in Word e in LibreOffice.
//
// Ogni commento del documento è un fumetto a destra della carta, all'altezza
// del testo che commenta: chi l'ha scritto, quando, il testo e le risposte.
// Due fumetti che si toccano si spingono in basso. Quando accanto alla carta
// non c'è posto (la finestra stretta, la carta larga quanto la vista) il
// fumetto si riduce a un segno sul margine destro della carta, accanto alla
// riga, che lo apre sopra la pagina.
//
// È della vista, come i fogli: il documento non cambia, e il salvataggio non
// ne sa niente. Il commento acceso (il fumetto toccato, o quello del testo
// dove sta il cursore) dà al suo testo uno sfondo più pieno.
//
// Il margine sta nella pagina che scorre (`.rich-page`), fuori dalla
// scrivania: lo zoom della carta non rimpicciolisce il testo dei fumetti. La
// pagina gli fa posto a destra (`data-rich-margin="side"`, `structure.css`) e
// la carta si sposta a sinistra quanto serve.
import type { Node as PmNode } from "prosemirror-model";
import { Plugin, PluginKey, Selection, type EditorState, type Transaction } from "prosemirror-state";
import { Decoration, DecorationSet, type EditorView } from "prosemirror-view";
import { settings } from "../../host/query";
import { t } from "../../i18n/strings";
import { onEvent } from "../../state/kernel";
import { authorClass, authorSlot, authorSlots } from "./authors";
import { anchorsOf, commentsOf, commentThreads, type Thread } from "./comments";
import type { CommentView } from "./projection";
import { when } from "./side";

/// La larghezza di un fumetto e lo spazio fra la carta e il fumetto, in px.
/// `structure.css` fa posto a destra della pagina per la loro somma
/// (`MARGIN_ROOM_PX`): se cambiano, cambia anche lì.
export const NOTE_WIDTH_PX = 232;
export const NOTE_GAP_PX = 16;
export const MARGIN_ROOM_PX = NOTE_WIDTH_PX + NOTE_GAP_PX;
/// Lo spazio minimo fra due fumetti, in px.
export const NOTE_STEP_PX = 8;
/// Il segno nello stretto: la sua misura, la distanza minima fra due segni e
/// dal bordo destro della carta, in px.
export const SIGN_PX = 24;
const SIGN_STEP_PX = 28;
const SIGN_INSET_PX = 6;

/// Un fumetto: il commento, le sue risposte e dove guarda.
export interface MarginNote {
  readonly comment: CommentView;
  readonly replies: Thread["replies"];
  /// Dove sta il fumetto: l'inizio del testo commentato; senza, la sua fine;
  /// senza nessuno dei due segni, `null`, e il fumetto va in fondo.
  readonly at: number | null;
  /// Il testo commentato, quando i due segni lo racchiudono.
  readonly range: { readonly from: number; readonly to: number } | null;
}

/// I fumetti del documento, nell'ordine del testo; un commento a cui manca un
/// segno sta all'altro, e uno senza segni in fondo, nell'ordine del documento.
export function marginNotes(doc: PmNode): MarginNote[] {
  const threads = commentThreads(doc);
  if (threads.length === 0) return [];
  const anchors = anchorsOf(doc);
  const notes = threads.map((thread, order) => {
    const place = anchors.get(thread.comment.id);
    const start = place?.start;
    const end = place?.end;
    const range = start !== undefined && end !== undefined && end > start + 1 ? { from: start + 1, to: end } : null;
    const at = start !== undefined && end !== undefined ? Math.min(start, end) : (start ?? end ?? null);
    return { note: { comment: thread.comment, replies: thread.replies, at, range }, order };
  });
  notes.sort((a, b) => (a.note.at ?? Number.POSITIVE_INFINITY) - (b.note.at ?? Number.POSITIVE_INFINITY) || a.order - b.order);
  return notes.map((each) => each.note);
}

/// Il commento il cui testo contiene `pos`: il più interno, se si annidano.
export function commentAt(doc: PmNode, pos: number): number | null {
  if (commentsOf(doc).length === 0) return null;
  let found: { id: number; from: number } | null = null;
  for (const note of marginNotes(doc)) {
    const range = note.range;
    if (!range || pos < range.from || pos > range.to) continue;
    if (!found || range.from >= found.from) found = { id: note.comment.id, from: range.from };
  }
  return found?.id ?? null;
}

/// Le altezze dei fumetti: ognuno dove chiede, o sotto il precedente se lo
/// toccherebbe. `items` nell'ordine del testo.
export function stackTops(items: readonly { readonly top: number; readonly height: number }[], step: number): number[] {
  let bottom = Number.NEGATIVE_INFINITY;
  return items.map(({ top, height }) => {
    const placed = Math.max(top, bottom + step);
    bottom = placed + height;
    return placed;
  });
}

/// Fumetti a lato della carta, o segni sul suo margine: a lato soltanto se la
/// pagina, tolti i suoi margini, tiene la carta e il fumetto accanto.
export function marginMode(pageWidth: number, contentWidth: number): "side" | "sign" {
  return pageWidth >= contentWidth + MARGIN_ROOM_PX ? "side" : "sign";
}

/// L'impostazione che mostra i commenti a margine (`crates/fub-host`,
/// `editor_specs.rs`): accesa se non si legge.
export const RICH_COMMENT_MARGIN_KEY = "editor.rich-comment-margin";

/// Segue l'impostazione dei commenti a margine: `apply` ora e a ogni cambio,
/// finché non si chiama il disposer. Un'impostazione che non si legge lascia
/// i commenti accesi, come il loro valore di partenza.
export function followCommentMargin(apply: (on: boolean) => void): () => void {
  let generation = 0;
  let stopped = false;
  const load = async () => {
    const mine = ++generation;
    let on = true;
    try {
      const entries = await settings();
      on = entries.find((entry) => entry.spec.key === RICH_COMMENT_MARGIN_KEY)?.value !== false;
    } catch {
      on = true;
    }
    if (!stopped && mine === generation) apply(on);
  };
  const stop = onEvent("setting_changed", (event) => {
    if (event.key === RICH_COMMENT_MARGIN_KEY) void load();
  });
  void load();
  return () => {
    stopped = true;
    stop();
  };
}

// ── Il commento acceso ────────────────────────────────────────────────────

interface MarginState {
  readonly active: number | null;
  readonly decorations: DecorationSet;
}

const marginKey = new PluginKey<MarginState>("fub-rich-margin");

/// Accende il commento `id` (o nessuno): una transazione che non cambia né il
/// documento né la selezione.
export function activate(tr: Transaction, id: number | null): Transaction {
  return tr.setMeta(marginKey, { active: id });
}

/// Il commento acceso nello stato.
export function activeComment(state: EditorState): number | null {
  return marginKey.getState(state)?.active ?? null;
}

function lit(doc: PmNode, active: number | null): DecorationSet {
  if (active === null) return DecorationSet.empty;
  const note = marginNotes(doc).find((each) => each.comment.id === active);
  if (!note?.range) return DecorationSet.empty;
  return DecorationSet.create(doc, [Decoration.inline(note.range.from, note.range.to, { class: "rich-comment-on" })]);
}

/// Il plugin del margine: tiene il commento acceso (il fumetto toccato, o
/// quello del testo dove va il cursore), ne accende il testo e dice al
/// margine di ridisegnarsi.
export function commentMarginPlugin(margin: CommentMargin): Plugin<MarginState> {
  return new Plugin<MarginState>({
    key: marginKey,
    state: {
      init: () => ({ active: null, decorations: DecorationSet.empty }),
      apply: (tr, value, _old, state) => {
        const meta = tr.getMeta(marginKey) as { active: number | null } | undefined;
        let active = value.active;
        if (meta) active = meta.active;
        else if (tr.selectionSet) active = commentAt(state.doc, state.selection.head);
        else if (tr.docChanged && active !== null && !commentsOf(state.doc).some((c) => c.id === active)) active = null;
        if (active === value.active && !tr.docChanged) return value;
        return { active, decorations: lit(state.doc, active) };
      },
    },
    props: {
      decorations: (state) => (margin.enabled() ? (marginKey.getState(state)?.decorations ?? DecorationSet.empty) : DecorationSet.empty),
    },
    view: (view) => {
      margin.bind(view);
      return {
        update: (next, previous) => margin.update(next, previous),
        destroy: () => margin.unbind(view),
      };
    },
  });
}

// ── Il margine sulla pagina ───────────────────────────────────────────────

/// Ciò che il margine chiede al motore.
export interface MarginHost {
  /// La scrivania: il margine sta nella pagina che la contiene.
  readonly desk: HTMLElement;
  /// Va al testo del commento `id` e porta lì il fuoco.
  goTo(id: number): void;
}

interface Drawn {
  readonly note: HTMLElement;
  readonly sign: HTMLButtonElement;
  readonly signature: string;
}

/// Il margine dei commenti di una pagina. Disegna una volta per fotogramma,
/// dopo un cambio del documento, del commento acceso o delle misure, e
/// soltanto se il documento ha commenti: un file senza commenti non cambia.
export class CommentMargin {
  readonly #host: MarginHost;
  #on = false;
  #view: EditorView | null = null;
  #layer: HTMLElement | null = null;
  #page: HTMLElement | null = null;
  #frame = 0;
  #observer: ResizeObserver | null = null;
  #drawn = new Map<number, Drawn>();
  #mode: "side" | "sign" | null = null;
  /// Il fumetto aperto dal suo segno, nello stretto.
  #open: number | null = null;
  #stopOutside: (() => void) | null = null;

  constructor(host: MarginHost) {
    this.#host = host;
  }

  enabled(): boolean {
    return this.#on;
  }

  /// Mostra o nasconde i commenti a margine (l'impostazione
  /// `editor.rich-comment-margin`).
  setEnabled(on: boolean): void {
    if (this.#on === on) return;
    this.#on = on;
    // Lo sfondo acceso è una decorazione: si rilegge.
    this.#view?.setProps({});
    this.schedule();
  }

  bind(view: EditorView): void {
    this.#view = view;
    if (!this.#observer && typeof ResizeObserver !== "undefined") {
      this.#observer = new ResizeObserver(() => this.schedule());
      this.#observer.observe(view.dom);
    }
    this.schedule();
  }

  unbind(view: EditorView): void {
    if (this.#view === view) this.#view = null;
  }

  update(view: EditorView, previous: EditorState): void {
    this.#view = view;
    if (view.state.doc !== previous.doc || activeComment(view.state) !== activeComment(previous)) this.schedule();
  }

  /// Ridisegna tutto: la lingua è cambiata.
  refresh(): void {
    this.#drawn.forEach((drawn) => {
      drawn.note.remove();
      drawn.sign.remove();
    });
    this.#drawn.clear();
    this.schedule();
  }

  schedule(): void {
    if (this.#frame !== 0) return;
    if (typeof requestAnimationFrame === "undefined") {
      this.draw();
      return;
    }
    this.#frame = requestAnimationFrame(() => {
      this.#frame = 0;
      this.draw();
    });
  }

  /// Disegna subito.
  draw(): void {
    if (this.#frame !== 0 && typeof cancelAnimationFrame !== "undefined") {
      cancelAnimationFrame(this.#frame);
      this.#frame = 0;
    }
    const view = this.#view;
    const notes = view && this.#on ? marginNotes(view.state.doc) : [];
    const page = this.#host.desk.parentElement;
    if (!view || notes.length === 0 || !page || page.clientWidth === 0) {
      this.#clear();
      return;
    }
    this.#attach(page);
    const layer = this.#layer!;
    const slots = authorSlots(view.state.doc);
    const active = activeComment(view.state);
    const kept = new Set<number>();
    for (const note of notes) {
      kept.add(note.comment.id);
      this.#paint(note, slots, active);
    }
    for (const [id, drawn] of this.#drawn) {
      if (kept.has(id)) continue;
      drawn.note.remove();
      drawn.sign.remove();
      this.#drawn.delete(id);
    }
    if (this.#open !== null && !kept.has(this.#open)) this.#open = null;

    // La misura: prima il posto (che sposta la carta), poi le righe.
    const scale = ancestorScale(page);
    const style = getComputedStyle(page);
    const inset = Number.parseFloat(style.paddingLeft) || 0;
    const content = view.dom.getBoundingClientRect();
    const mode = marginMode(page.clientWidth - 2 * inset, content.width / scale.x);
    if (mode !== this.#mode) {
      this.#mode = mode;
      page.dataset.richMargin = mode;
      if (mode === "side") this.#open = null;
    }
    layer.dataset.mode = mode;
    const box = page.getBoundingClientRect();
    const localX = (value: number) => (value - box.left) / scale.x - page.clientLeft + page.scrollLeft;
    const localY = (value: number) => (value - box.top) / scale.y - page.clientTop + page.scrollTop;
    const text = view.dom.getBoundingClientRect();
    const bottom = endTop(view);
    const tops = notes.map((note) => {
      const y = note.at === null ? bottom : lineTop(view, note.at);
      return localY(y ?? bottom ?? text.bottom);
    });
    if (mode === "side") {
      const left = localX(text.right) + NOTE_GAP_PX;
      const heights = notes.map((note) => this.#drawn.get(note.comment.id)!.note.getBoundingClientRect().height / scale.y);
      const placed = stackTops(notes.map((_, i) => ({ top: tops[i]!, height: heights[i]! })), NOTE_STEP_PX);
      notes.forEach((note, i) => {
        const drawn = this.#drawn.get(note.comment.id)!;
        drawn.sign.hidden = true;
        drawn.note.hidden = false;
        const css = `top: ${Math.round(placed[i]!)}px; left: ${Math.round(left)}px; width: ${NOTE_WIDTH_PX}px`;
        if (drawn.note.style.cssText !== css) drawn.note.style.cssText = css;
      });
    } else {
      // Il segno sta al bordo destro del testo, ma mai fuori dalla parte
      // visibile: con la carta più larga del riquadro resta a portata.
      const seen = page.scrollLeft + page.clientWidth - SIGN_PX - SIGN_INSET_PX;
      const signLeft = Math.min(localX(text.right) - SIGN_PX - SIGN_INSET_PX, seen);
      const signs = stackTops(tops.map((top) => ({ top, height: SIGN_PX })), SIGN_STEP_PX - SIGN_PX);
      const room = page.clientWidth - 2 * inset;
      const width = Math.max(160, Math.min(NOTE_WIDTH_PX, room - 16));
      notes.forEach((note, i) => {
        const drawn = this.#drawn.get(note.comment.id)!;
        const open = this.#open === note.comment.id;
        drawn.sign.hidden = false;
        drawn.sign.setAttribute("aria-expanded", String(open));
        const signCss = `top: ${Math.round(signs[i]!)}px; left: ${Math.round(signLeft)}px`;
        if (drawn.sign.style.cssText !== signCss) drawn.sign.style.cssText = signCss;
        drawn.note.hidden = !open;
        if (open) {
          const left = Math.max(page.scrollLeft + inset, signLeft + SIGN_PX - width);
          const noteCss = `top: ${Math.round(signs[i]! + SIGN_PX + 4)}px; left: ${Math.round(left)}px; width: ${Math.round(width)}px`;
          if (drawn.note.style.cssText !== noteCss) drawn.note.style.cssText = noteCss;
        }
      });
    }
    // Durante la levitazione del foglio il riquadro scala: rimisura finché
    // torna a riposo per chiudere ogni residuo di sub-pixel.
    if (page.closest(".pane[data-lev]")) this.schedule();
  }

  /// Apre (o chiude) il fumetto `id` dal suo segno, nello stretto.
  toggle(id: number, focus: boolean): void {
    const opening = this.#open !== id;
    this.#open = opening ? id : null;
    const view = this.#view;
    if (opening && view) view.dispatch(activate(view.state.tr, id));
    this.draw();
    const drawn = this.#drawn.get(id);
    if (!drawn) return;
    if (opening && focus) drawn.note.focus();
    else if (!opening && focus) drawn.sign.focus();
  }

  destroy(): void {
    if (this.#frame !== 0) cancelAnimationFrame(this.#frame);
    this.#frame = 0;
    this.#observer?.disconnect();
    this.#observer = null;
    this.#clear();
    this.#view = null;
  }

  /// Il commento `id` è il fumetto acceso.
  #activate(id: number): void {
    const view = this.#view;
    if (view && activeComment(view.state) !== id) view.dispatch(activate(view.state.tr, id));
  }

  #attach(page: HTMLElement): void {
    if (this.#layer && this.#page === page) return;
    this.#clear();
    this.#page = page;
    const layer = document.createElement("aside");
    layer.className = "rich-margin";
    layer.setAttribute("aria-label", t("rich.margin.label"));
    page.append(layer);
    this.#layer = layer;
    this.#observer?.observe(page);
    // Un clic fuori dal fumetto aperto lo chiude.
    const outside = (event: Event) => {
      if (this.#open === null || layer.contains(event.target as Node)) return;
      this.#open = null;
      this.draw();
    };
    // Carta più larga del riquadro: i segni seguono lo scorrimento di lato.
    let lastLeft = page.scrollLeft;
    const scrolled = () => {
      if (page.scrollLeft === lastLeft) return;
      lastLeft = page.scrollLeft;
      if (this.#mode === "sign") this.schedule();
    };
    page.addEventListener("pointerdown", outside);
    page.addEventListener("scroll", scrolled, { passive: true });
    this.#stopOutside = () => {
      page.removeEventListener("pointerdown", outside);
      page.removeEventListener("scroll", scrolled);
    };
  }

  #clear(): void {
    this.#stopOutside?.();
    this.#stopOutside = null;
    if (this.#page) {
      this.#observer?.unobserve(this.#page);
      delete this.#page.dataset.richMargin;
    }
    this.#layer?.remove();
    this.#layer = null;
    this.#page = null;
    this.#drawn.clear();
    this.#mode = null;
    this.#open = null;
  }

  /// Il fumetto e il segno di un commento, rifatti soltanto se cambia ciò che
  /// mostrano.
  #paint(note: MarginNote, slots: ReadonlyMap<string, number>, active: number | null): void {
    const { comment } = note;
    const signature = JSON.stringify([comment, note.replies, note.range !== null, note.at === null, [comment.by, ...note.replies.map((r) => r.comment.by)].map((by) => authorSlot(slots, by))]);
    let drawn = this.#drawn.get(comment.id);
    if (!drawn || drawn.signature !== signature) {
      const fresh = { note: this.#note(note, slots), sign: this.#sign(note), signature };
      if (drawn) {
        drawn.note.replaceWith(fresh.note);
        drawn.sign.replaceWith(fresh.sign);
        if (document.activeElement === drawn.note) fresh.note.focus();
      } else {
        this.#layer!.append(fresh.sign, fresh.note);
      }
      drawn = fresh;
      this.#drawn.set(comment.id, drawn);
    }
    const on = active === comment.id;
    drawn.note.toggleAttribute("data-active", on);
    drawn.sign.toggleAttribute("data-active", on);
  }

  #note(note: MarginNote, slots: ReadonlyMap<string, number>): HTMLElement {
    const { comment } = note;
    const el = document.createElement("article");
    el.className = "rich-margin-note";
    el.id = `rich-margin-${comment.id}-${Math.random().toString(36).slice(2, 8)}`;
    el.tabIndex = 0;
    el.dataset.comment = String(comment.id);
    if (comment.done) el.dataset.done = "";
    const author = comment.by || t("rich.rev.anonymous");
    const date = when(comment.at);
    el.setAttribute("aria-label", date ? t("rich.margin.note.dated", { author, date }) : t("rich.margin.note", { author }));
    if (note.range) el.title = t("rich.margin.go");
    el.append(...entry(comment, slots));
    for (const reply of note.replies) {
      const part = document.createElement("div");
      part.className = "rich-margin-reply";
      part.dataset.depth = String(Math.min(reply.depth, 3));
      part.append(...entry(reply.comment, slots));
      el.append(part);
    }
    if (!note.range) {
      const lost = document.createElement("p");
      lost.className = "rich-margin-lost";
      lost.textContent = t(note.at === null ? "rich.margin.lost" : "rich.margin.broken");
      el.append(lost);
    }
    const id = comment.id;
    el.addEventListener("click", () => this.#activate(id));
    el.addEventListener("focus", () => this.#activate(id));
    el.addEventListener("keydown", (event) => {
      if (event.target !== el) return;
      if (event.key === "Enter" && note.range) {
        event.preventDefault();
        this.#open = null;
        this.#host.goTo(id);
      } else if (event.key === "Escape" && this.#open === id) {
        event.preventDefault();
        event.stopPropagation();
        this.toggle(id, true);
      }
    });
    return el;
  }

  #sign(note: MarginNote): HTMLButtonElement {
    const { comment } = note;
    const sign = document.createElement("button");
    sign.type = "button";
    sign.className = "rich-margin-sign";
    sign.hidden = true;
    sign.dataset.comment = String(comment.id);
    const author = comment.by || t("rich.rev.anonymous");
    sign.setAttribute("aria-label", t("rich.margin.open", { author }));
    sign.title = t("rich.margin.open", { author });
    sign.setAttribute("aria-expanded", "false");
    const count = document.createElement("span");
    count.textContent = String(1 + note.replies.length);
    count.setAttribute("aria-hidden", "true");
    sign.append(count);
    // Il clic sul segno non toglie il fuoco al testo prima di aprire.
    sign.addEventListener("mousedown", (event) => event.preventDefault());
    sign.addEventListener("click", (event) => {
      // Da tastiera (Invio, spazio) il fuoco va nel fumetto aperto.
      this.toggle(comment.id, event.detail === 0);
    });
    return sign;
  }
}

/// Chi, quando e il testo di un commento o di una risposta.
function entry(comment: CommentView, slots: ReadonlyMap<string, number>): HTMLElement[] {
  const head = document.createElement("p");
  head.className = "rich-margin-head";
  const dot = document.createElement("span");
  // Il pallino dell'autore, come nella scheda Commenti del pannello.
  dot.className = `rich-side-dot rich-autore ${authorClass(authorSlot(slots, comment.by))}`;
  dot.setAttribute("aria-hidden", "true");
  const name = document.createElement("strong");
  name.textContent = comment.by || t("rich.rev.anonymous");
  head.append(dot, name);
  const date = when(comment.at);
  if (date) {
    const time = document.createElement("time");
    if (comment.at) time.dateTime = comment.at;
    time.textContent = date;
    head.append(time);
  }
  if (comment.done) {
    const done = document.createElement("span");
    done.className = "rich-margin-done";
    done.textContent = t("rich.comment.resolved");
    head.append(done);
  }
  const body = document.createElement("p");
  body.className = "rich-margin-text";
  body.textContent = comment.text ?? "";
  return [head, body];
}

/// Fattore di scala delle trasformazioni CSS su `el` e sui suoi antenati
/// (es. la levitazione del foglio). A riposo è 1; durante una scala riporta i
/// rettangoli di viewport alle coordinate locali della pagina.
function ancestorScale(el: HTMLElement): { readonly x: number; readonly y: number } {
  let x = 1;
  let y = 1;
  for (let node: HTMLElement | null = el; node; node = node.parentElement) {
    const raw = getComputedStyle(node).transform;
    if (!raw || raw === "none") continue;
    let sx = 0;
    let sy = 0;
    if (typeof DOMMatrixReadOnly !== "undefined") {
      const matrix = new DOMMatrixReadOnly(raw);
      sx = Math.hypot(matrix.a, matrix.b);
      sy = Math.hypot(matrix.c, matrix.d);
    } else {
      const match = raw.match(/^matrix\(([^)]+)\)$/);
      if (match) {
        const [a, b, c, d] = match[1]!.split(",").map(Number);
        if ([a, b, c, d].every(Number.isFinite)) {
          sx = Math.hypot(a!, b!);
          sy = Math.hypot(c!, d!);
        }
      }
    }
    if (sx > 0) x *= sx;
    if (sy > 0) y *= sy;
  }
  return { x, y };
}

/// L'alto della riga di `pos` sullo schermo, se si vede.
function lineTop(view: EditorView, pos: number): number | null {
  try {
    const size = view.state.doc.content.size;
    const at = Math.max(0, Math.min(size, pos));
    return view.coordsAtPos(at, 1).top;
  } catch {
    return null;
  }
}

/// L'alto dell'ultima riga del documento: dove va un commento senza segni.
function endTop(view: EditorView): number | null {
  try {
    return view.coordsAtPos(Selection.atEnd(view.state.doc).from, -1).top;
  } catch {
    return null;
  }
}
