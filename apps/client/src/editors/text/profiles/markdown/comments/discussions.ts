// I commenti di una nota Markdown come gesti (E16, D11 A, D12 C): scrivere il
// primo messaggio, aprire la discussione dal margine o dal pannello,
// rispondere, Risolvi, Elimina, «Svuota i risolti».
//
// Il buffer è l'unica autorità: ogni gesto rilegge il commento dal testo di
// adesso (la nota può essere cambiata da fuori mentre la discussione era
// aperta) e lo scrive con una transazione sola, isolata nella cronologia: un
// passo d'annullamento per gesto. Nessuna IPC: soltanto le impostazioni, per
// sapere chi firma, si leggono quando si apre un riquadro.
import { isolateHistory, undo } from "@codemirror/commands";
import { ChangeSet, Prec, StateEffect, StateField, type ChangeSpec, type Extension, type Text } from "@codemirror/state";
import { Decoration, EditorView, keymap, type DecorationSet } from "@codemirror/view";
import type { SyntaxForm } from "../../../../../host/contract";
import { errorText } from "../../../../../host/errors";
import { openPopover, type PopoverHandle, type VirtualAnchor } from "../../../../../kit/popover";
import { heldIn, keepTyped } from "../../../../../kit/typed";
import { declareKept } from "../../../../../state/open-fields";
import { openLifetime, type Lifetime } from "../../../../../ui/lifetime";
import { notify, withCode } from "../../../../../ui/notify";
import { writeClipboardText } from "../../../../../platform/clipboard";
import type { SurfacePanels } from "../../../../core/registry";
import { commentsDeclared } from "../render-inline";
import { liveStrings } from "../strings";
import { asksName, lastSigner, readSigner, saveName } from "./author";
import { commentMargin, hiddenArchive, hideReadingArchive, mountReadingMargin, readingSpot } from "./margin";
import {
  allDiscussions,
  cleanName,
  discussionAnchor,
  discussionAt,
  messageSource,
  newCommentChanges,
  oneLine,
  placeComment,
  readsAsComment,
  signature,
  stamp,
  type CommentPlace,
  type Discussion,
} from "./model";
import { clearArchiveChanges, deleteChanges, readArchive, resolveChanges, type ArchivedDiscussion } from "./resolve";
import { findSpot, moveSpot, spotOf, type Spot } from "./spot";
import { commentIcons, composerView, discussionView, type DiscussionView } from "./thread";
import { commentsPanel } from "./inspector";
import { commentWrittenNotice, replyWrittenNotice } from "./notice";
import { canLinkComments, commentLink } from "./link";
import { commentCount } from "./count";

/// La scorciatoia di «Commenta» (la stessa del documento ricco).
export const COMMENT_CHORD = "Mod-Alt-m";
/// L'id dell'azione dell'editor.
export const COMMENT_ACTION = "markdown.comment.add";

/// Ciò che la superficie presta ai commenti.
export interface CommentsHost {
  forms(): readonly SyntaxForm[] | undefined;
  mode(): "source" | "live_preview" | "reading";
  readOnly(): boolean;
  /// Lavora sulla vista di scrittura; `null` se la superficie è chiusa.
  withView<T>(run: (view: EditorView) => T): T | null;
  /// La resa della Lettura.
  reading(): HTMLElement;
  /// Porta la superficie in vista: Lettura o Scrittura, com'è.
  focus(): void;
  /// Il nome della nota per «Link» nella discussione. Senza, il pulsante
  /// non c'è.
  page?(): string | null;
  /// Il file della nota: serve al link se il nome non sta in un wikilink.
  docId?(): string;
}

/// Che cosa vede il pannello: le discussioni aperte e quelle archiviate.
export interface CommentsSnapshot {
  readonly open: readonly Discussion[];
  readonly resolved: readonly ArchivedDiscussion[];
  readonly readOnly: boolean;
  readonly active: number | null;
}

export interface MarkdownComments {
  /// Le estensioni per la modalità di adesso.
  extension(): Extension;
  readonly panels: SurfacePanels;
  canComment(): boolean;
  /// «Commenta»: la discussione nuova sulla selezione, o quella che c'è già.
  comment(): boolean;
  /// Apre la discussione del commento che si guarda da `anchor`.
  open(anchor: number): void;
  /// La discussione che contiene `pos`, se la nota ha i commenti: il menu
  /// del tasto destro sul commento (C8) la legge da qui.
  at(pos: number): Discussion | null;
  /// «Risolvi» dal menu del commento: come il pulsante della discussione,
  /// con l'avviso e il suo «Annulla».
  resolve(anchor: number): void;
  /// Il pannello: lo stato di adesso e chi lo segue.
  snapshot(): CommentsSnapshot;
  watch(listener: () => void): () => void;
  /// «Svuota i risolti».
  clearResolved(): void;
  /// Dopo ogni resa della Lettura: il margine e l'archivio nascosto. Torna
  /// chi li toglie.
  readingRendered(): () => void;
  /// Le forme della nota sono cambiate.
  formsChanged(): void;
  destroy(): void;
}

/// Il passo acceso: quello che si sta commentando, o quello della discussione
/// aperta.
const setLit = StateEffect.define<{ from: number; to: number; fresh: boolean } | null>();
const lit = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, tr) {
    let next = value.map(tr.changes);
    for (const effect of tr.effects) {
      if (!effect.is(setLit)) continue;
      const range = effect.value;
      next = range && range.from < range.to
        ? Decoration.set([Decoration.mark({
            class: range.fresh ? "cm-fub-comment-range cm-fub-comment-range-on" : "cm-fub-comment-range-on",
          }).range(range.from, range.to)])
        : Decoration.none;
    }
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});

/// Le modifiche arrivate dopo un certo testo: per rimettere un gesto al posto
/// giusto, o per annullarlo quando il testo è andato avanti.
interface Tracker {
  since: ChangeSet;
}

/// Quanti «Annulla» aspettano insieme: oltre, i più vecchi non si seguono più.
const PENDING_UNDO = 6;
/// Il pannello si ridisegna dopo questa pausa nello scrivere (ms).
const PANEL_DELAY_MS = 160;

/// Una risposta non inviata, il posto della sua discussione e com'era.
interface Draft {
  readonly text: string;
  readonly spot: Spot;
  readonly discussion: Discussion;
}

interface OpenDiscussion {
  /// Dove si guarda il commento; non vale più se il commento non c'è (`gone`).
  anchor: number;
  readonly spot: Spot;
  discussion: Discussion;
  readonly view: DiscussionView;
  readonly handle: PopoverHandle;
  readonly life: Lifetime;
  /// Il commento non c'è più: resta il riquadro, per una risposta non inviata.
  gone: boolean;
}

export function markdownComments(host: CommentsHost): MarkdownComments {
  commentIcons();
  const t = liveStrings.t;
  const life = openLifetime();
  const trackers = new Set<Tracker>();
  const watchers = new Set<() => void>();
  const listChanged = new Set<() => void>();
  let current: OpenDiscussion | null = null;
  let composing: { handle: PopoverHandle; life: Lifetime } | null = null;
  /// Conta le richieste di apertura di un riquadro: se ne arriva un'altra
  /// mentre si aspetta chi firma, quella vecchia lascia il posto.
  let asked = 0;
  let readingLife: Lifetime | null = null;
  let panelTimer: ReturnType<typeof setTimeout> | null = null;
  const undos: Tracker[] = [];
  /// Le risposte non inviate dei riquadri chiusi: riaprendo la discussione
  /// tornano nel campo. Contano come testo non inviato per chi porta via la
  /// scheda o la pagina; se il commento non c'è più si mostrano com'era.
  const drafts = new Set<Draft>();
  life.add(declareKept({
    name: () => t("comments.reply.label"),
    // Quella nel campo aperto si conta da sé (`thread.ts`).
    holds: () => drafts.size > 0 && !current?.view.unsent(),
    at: () => (host.mode() === "reading" ? host.reading() : host.withView((view) => view.dom)),
    reopen: () => {
      const draft = [...drafts][0]!;
      host.withView((view) => {
        const found = findSpot(draft.spot, view.state, forms());
        show(view, found ?? draft.discussion, draft, !found);
      });
      current?.view.focus();
    },
  }));

  const forms = () => host.forms();
  const writable = () => !host.readOnly() && !life.closed;

  const track = (view: EditorView): Tracker => {
    const tracker = { since: ChangeSet.empty(view.state.doc.length) };
    trackers.add(tracker);
    return tracker;
  };

  const changed = () => {
    for (const watcher of [...watchers]) watcher();
  };
  const changedSoon = () => {
    if (watchers.size === 0 || panelTimer !== null) return;
    panelTimer = setTimeout(() => {
      panelTimer = null;
      changed();
    }, PANEL_DELAY_MS);
  };

  const activeAnchor = () => (current && !current.gone ? current.anchor : null);
  const margin = commentMargin({
    forms,
    active: () => activeAnchor(),
    open: (anchor) => open(anchor),
  });
  const refreshMargin = (view: EditorView, range: { from: number; to: number; fresh: boolean } | null | undefined) => {
    view.dispatch({ effects: range === undefined ? [margin.refreshActive] : [margin.refreshActive, setLit.of(range)] });
  };

  const follow = EditorView.updateListener.of((update) => {
    if (!update.docChanged) return;
    for (const tracker of trackers) tracker.since = tracker.since.compose(update.changes);
    changedSoon();
    for (const draft of drafts) moveSpot(draft.spot, update, forms());
    const shown = current;
    if (!shown) return;
    moveSpot(shown.spot, update, forms());
    const found = findSpot(shown.spot, update.state, forms());
    if (!found) {
      // Il commento è uscito dal testo mentre si guardava: chi l'ha tolto
      // (un'altra superficie, il disco, una cancellazione) l'ha voluto, e il
      // riquadro lo dice invece di restare su un testo che non c'è più. Resta
      // solo con una risposta non inviata: chi l'ha scritta la può copiare.
      if (!shown.view.unsent()) shown.handle.close("manual");
      if (!shown.gone) notify(t("comments.gone"), "info");
      shown.gone = true;
      return;
    }
    shown.gone = false;
    shown.discussion = found;
    shown.anchor = discussionAnchor(found.thread);
    shown.view.update(found);
    shown.handle.reposition();
  });

  const keys = Prec.high(keymap.of([{ key: COMMENT_CHORD, run: () => comment() }]));
  /// Il clic sul testo commentato apre la sua discussione, come il clic sul
  /// segno al margine (prototipo, `mark.cmt`). Il cursore resta dove il clic
  /// l'ha messo; non apre niente un clic che ha scelto del testo, un doppio
  /// clic, un clic con un tasto di modifica.
  const markClick = EditorView.domEventHandlers({
    click(event, view) {
      if (event.button !== 0 || event.detail > 1 || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return false;
      const mark = event.target instanceof Element ? event.target.closest(".cm-fub-comment-range") : null;
      if (!mark || !view.contentDOM.contains(mark) || !view.state.selection.main.empty) return false;
      const found = discussionAt(view.state, view.posAtDOM(mark, 0), forms());
      if (!found) return false;
      if (activeAnchor() === discussionAnchor(found.thread)) return false;
      open(discussionAnchor(found.thread));
      return false;
    },
  });
  const writing: Extension = [margin.extension, lit, follow, keys, markClick, commentCount(forms)];
  const live: Extension = [writing, hiddenArchive];

  /// Scrive un gesto: una transazione sola, un passo d'annullamento.
  const write = (view: EditorView, changes: ChangeSpec, userEvent: string): ChangeSet | null => {
    if (!writable()) {
      notify(t("comments.read_only"), "info");
      return null;
    }
    const tr = view.state.update({ changes, userEvent, annotations: isolateHistory.of("full") });
    view.dispatch(tr);
    return tr.changes;
  };

  /// L'avviso dopo Risolvi, Elimina, «Svuota»: «Annulla» torna indietro di un
  /// passo se il testo non è cambiato, altrimenti toglie soltanto il gesto,
  /// portato sul testo di adesso.
  const offerUndo = (view: EditorView, message: string, before: Text, changes: ChangeSet) => {
    const after = view.state.doc;
    const inverse = changes.invert(before);
    const tracker = track(view);
    undos.push(tracker);
    while (undos.length > PENDING_UNDO) trackers.delete(undos.shift()!);
    notify(message, "info", {
      label: t("comments.undo"),
      run: () => {
        if (!trackers.has(tracker)) return;
        trackers.delete(tracker);
        if (!writable()) return;
        host.withView((each) => {
          if (each.state.doc === after) undo(each);
          else each.dispatch({ changes: inverse.map(tracker.since), userEvent: "comment.undo", annotations: isolateHistory.of("full") });
        });
      },
    });
  };

  const closeCurrent = () => {
    const shown = current;
    if (!shown) return;
    current = null;
    shown.handle.close("manual");
  };

  /// Dove si àncora il riquadro: il passo, il segno o il punto; se il commento
  /// non c'è più, l'editor.
  const anchorOf = (view: EditorView | null, discussion: Discussion, gone: boolean): Element | VirtualAnchor => {
    const at = discussionAnchor(discussion.thread);
    if (host.mode() === "reading") {
      if (gone) return host.reading();
      return readingSpot(host.reading(), at) ?? host.reading();
    }
    return {
      getBoundingClientRect: () => {
        const v = view;
        const lost = current ? current.gone : gone;
        const shown = current?.anchor ?? at;
        const sign = lost ? null : v?.dom.querySelector<HTMLElement>(`.cm-fub-comment-sign[data-anchor="${shown}"]`);
        const found = v && !lost ? discussionAt(v.state, shown, forms()) : null;
        if (!v || !found) return (sign ?? v?.dom)?.getBoundingClientRect() ?? { left: 0, top: 0, width: 0, height: 0 };
        const end = found.thread.passage?.contentTo ?? found.thread.from;
        const a = v.coordsAtPos(shown, 1);
        const b = v.coordsAtPos(end, -1) ?? a;
        if (!a) return sign?.getBoundingClientRect() ?? v.dom.getBoundingClientRect();
        const left = Math.min(a.left, b?.left ?? a.left);
        const right = b && b.top === a.top ? b.right : a.left;
        return { left, top: a.top, width: Math.max(1, right - left), height: (b?.bottom ?? a.bottom) - a.top };
      },
    };
  };

  /// Il primo messaggio aperto lascia il posto a un altro riquadro: `false` se è
  /// scritto a metà, e allora resta, col fuoco e l'avviso, come per un clic fuori.
  const leaveComposer = (): boolean => {
    const form = composing && heldIn(composing.handle.element);
    if (form) keepTyped(form);
    else composing?.handle.close("manual");
    return !form;
  };

  function open(anchor: number): void {
    if (life.closed || !leaveComposer()) return;
    asked += 1;
    closeCurrent();
    host.withView((view) => {
      const found = discussionAt(view.state, anchor, forms());
      if (!found) return;
      const draft = [...drafts].find((each) => findSpot(each.spot, view.state, forms())?.thread.from === found.thread.from);
      show(view, found, draft ?? null, false);
    });
  }

  /// Chiuso con Esc, il fuoco torna al segno del commento `anchor`: il segno
  /// da cui si era aperto può essere stato ridisegnato, acceso o con una
  /// risposta in più. Senza segno torna nel testo.
  function refocus(anchor: number): void {
    if (document.activeElement !== document.body) return;
    const selector = `:is(.cm-fub-comment-sign, .cm-fub-comment-bubble)[data-anchor="${anchor}"]`;
    const sign = host.mode() === "reading"
      ? host.reading().querySelector<HTMLElement>(selector)
      : host.withView((each) => each.dom.querySelector<HTMLElement>(selector));
    if (sign) sign.focus({ preventScroll: true });
    else host.focus();
  }

  /// Il riquadro di `found`, con la sua risposta non inviata. Con `gone` il
  /// commento non è più nel testo: resta da mostrare la risposta.
  function show(view: EditorView, found: Discussion, draft: Draft | null, gone: boolean): void {
    // Un commento nuovo che aspettava ancora la firma non si apre qui sopra.
    asked += 1;
    closeCurrent();
    const own = openLifetime();
    const me = lastSigner();
    const spot = gone && draft ? draft.spot : spotOf(view.state, found);
    /// Esc lascia il testo soltanto dal suo campo, come dice l'avviso di chi si
    /// ferma: da un pulsante o dalla nota chiude il riquadro e basta.
    let discard = false;
    const shown = discussionView(found, signature(me.name, me.mode), {
      // Una risposta tenuta da parte ha sempre il suo campo, per copiarla o
      // lasciarla: a non scrivere in sola lettura pensa `write`.
      readOnly: !writable() && !draft,
      reply: (text, name) => reply(text, name),
      resolve: () => finish("resolve"),
      remove: () => finish("delete"),
      ...(host.page && canLinkComments(view.state) ? { link: copyLink } : {}),
    }, own);
    const passage = gone ? null : found.thread.passage;
    const handle = openPopover({
      anchor: anchorOf(view, found, gone),
      content: shown.element,
      placement: "bottom",
      align: "start",
      label: t("comments.discussion"),
      className: "cm-fub-comment-popover",
      lifetime: own,
      keepOnEscape: (focus) => {
        discard = shown.isField(focus);
        return false;
      },
      onClose: (reason) => {
        if (shown.unsent() && !discard) drafts.add({ text: shown.unsent(), spot, discussion: opened.discussion });
        own.close();
        if (current?.handle !== handle) return;
        current = null;
        host.withView((each) => refreshMargin(each, null));
        changed();
        if (reason === "escape") refocus(opened.anchor);
      },
    });
    const opened: OpenDiscussion = { anchor: discussionAnchor(found.thread), spot, discussion: found, view: shown, handle, life: own, gone };
    current = opened;
    if (draft) {
      shown.restore(draft.text);
      drafts.delete(draft);
    }
    refreshMargin(view, passage && host.mode() !== "reading" ? { from: passage.contentFrom, to: passage.contentTo, fresh: false } : undefined);
    changed();
    void readSigner().then((signer) => {
      if (!own.closed) shown.signer(signature(signer.name, signer.mode), asksName(signer));
    });
  }

  /// La discussione aperta, riletta dal testo di adesso.
  const currentDiscussion = (view: EditorView): Discussion | null => {
    const shown = current;
    if (!shown) return null;
    const found = findSpot(shown.spot, view.state, forms());
    if (!found) {
      if (!shown.view.unsent()) closeCurrent();
      notify(t("comments.gone"), "info");
      return null;
    }
    return found;
  };

  /// Il nome che firma un messaggio: quello scritto nel campo che lo chiede,
  /// ricordato nelle Impostazioni, o quello che Fub conosce già. Vale per il
  /// primo messaggio e per le risposte.
  function author(name: string | null): string {
    const signer = lastSigner();
    if (name === null || cleanName(name) === "") return signer.name;
    saveName(name).catch((error: unknown) => {
      notify(t("comments.name.save_failed", { reason: errorText(error) }), "guasto");
    });
    return cleanName(name);
  }

  /// Accoda la risposta. `false` se non si può: il testo resta nel campo.
  function reply(text: string, name: string | null): boolean {
    return host.withView((view) => {
      const found = currentDiscussion(view);
      if (!found || text.trim() === "") return false;
      const signed = signature(author(name), lastSigner().mode);
      const date = stamp(new Date());
      const message = messageSource(signed, date, text, found.inCell);
      if (!write(view, { from: found.thread.to, insert: message }, "comment.reply")) return false;
      notify(replyWrittenNotice(signed, date, text, found.inCell), "info");
      return true;
    }) ?? false;
  }

  /// «Link»: copia il link al blocco del commento aperto; l'id del blocco,
  /// se manca, si scrive in un passo d'annullamento suo, come «Copia il
  /// link al blocco».
  function copyLink(): void {
    host.withView((view) => {
      const found = currentDiscussion(view);
      if (!found) return;
      const target = commentLink(view.state, discussionAnchor(found.thread), host.page?.() ?? null, host.docId?.() ?? null);
      if (!target) return;
      if (target.changes && !write(view, target.changes, "comment.link")) return;
      const { link, fragment: id } = target;
      writeClipboardText(link).then(
        () => notify(withCode((m) => t(target.changes ? "comments.link.copied_new" : "comments.link.copied", m), { link, id }), "info"),
        (error: unknown) => notify(t("comments.link.failed", { reason: errorText(error, "specie") }), "guasto"),
      );
    });
  }

  /// Risolve o elimina la discussione aperta, o quella in `anchor` (dal menu).
  function finish(kind: "resolve" | "delete", anchor: number | null = null): void {
    host.withView((view) => {
      const found = anchor === null ? currentDiscussion(view) : discussionAt(view.state, anchor, forms());
      if (!found) return;
      if (!writable()) {
        notify(t("comments.read_only"), "info");
        return;
      }
      const before = view.state.doc;
      const changes = kind === "resolve" ? resolveChanges(view.state, found, stamp(new Date())) : deleteChanges(found);
      closeCurrent();
      const done = write(view, changes, kind === "resolve" ? "comment.resolve" : "comment.delete");
      if (done) offerUndo(view, t(kind === "resolve" ? "comments.resolved" : "comments.deleted"), before, done);
      host.focus();
    });
  }

  function clearResolved(): void {
    host.withView((view) => {
      const before = view.state.doc;
      const changes = clearArchiveChanges(before);
      if (!changes) return;
      const done = write(view, changes, "comment.clear");
      if (done) offerUndo(view, t("comments.panel.cleared"), before, done);
      // Il pulsante se ne va coi risolti: il fuoco torna nel testo, come dopo
      // «Risolvi».
      host.focus();
    });
  }

  /// Il riquadro del primo messaggio.
  async function compose(place: Extract<CommentPlace, { kind: "passage" | "after" }>): Promise<void> {
    const turn = ++asked;
    const view0 = host.withView((view) => view);
    if (!view0) return;
    const tracker = track(view0);
    const signer = await readSigner();
    if (life.closed || turn !== asked) {
      trackers.delete(tracker);
      return;
    }
    if (host.mode() === "reading") {
      trackers.delete(tracker);
      return;
    }
    if (!writable()) {
      trackers.delete(tracker);
      notify(t("comments.read_only"), "info");
      return;
    }
    let opened = false;
    host.withView((view) => {
      const range = place.kind === "passage"
        ? { from: tracker.since.mapPos(place.from, 1), to: tracker.since.mapPos(place.to, -1), fresh: true }
        : null;
      if (range && range.from >= range.to) {
        notify(t("comments.gone"), "info");
        return;
      }
      const own = openLifetime();
      const doc = view.state.doc;
      const quote = range ? oneLine(doc.sliceString(range.from, range.to)) : "";
      const note = place.kind === "after"
        ? t(`comments.compose.after.${place.block}`)
        : place.clipped ? t("comments.compose.clipped") : null;
      const askName = asksName(signer);
      let sent = false;
      const content = composerView({
        quote,
        note,
        askName,
        me: signature(signer.name, signer.mode),
        send: (text, name) => {
          if (text.trim() === "" || !send(view, place, tracker, text, name)) return;
          sent = true;
          handle.close("manual");
        },
      }, own);
      const handle = openPopover({
        anchor: {
          getBoundingClientRect: () => {
            const at = place.kind === "passage" ? tracker.since.mapPos(place.from, 1) : tracker.since.mapPos(place.at, -1);
            const coords = view.coordsAtPos(Math.min(at, view.state.doc.length), 1) ?? view.coordsAtPos(Math.min(at, view.state.doc.length), -1);
            if (!coords) return view.contentDOM.getBoundingClientRect();
            return { left: coords.left, top: coords.top, width: 1, height: coords.bottom - coords.top };
          },
        },
        content: content.element,
        placement: "bottom",
        align: "start",
        label: t("comments.compose.label"),
        className: "cm-fub-comment-popover",
        lifetime: own,
        autoFocus: false,
        // Fuori dal campo Esc non lascia un messaggio scritto a metà.
        keepOnEscape: (focus) => {
          const form = content.isField(focus) ? null : heldIn(content.element);
          if (form) keepTyped(form);
          return form !== null;
        },
        onClose: (reason) => {
          own.close();
          trackers.delete(tracker);
          if (composing?.handle === handle) composing = null;
          if (!life.closed) host.withView((each) => each.dispatch({ effects: setLit.of(null) }));
          // Esc, il Tab oltre il bordo e la chiusura dal codice riportano il
          // fuoco nel testo. Se il fuoco è andato altrove (un clic, un altro
          // controllo, il fuoco tolto e dato al documento) resta dov'è:
          // riprenderlo strapperebbe il Tab a chi sta già navigando.
          if (!sent && reason !== "outside") host.focus();
        },
      });
      composing = { handle, life: own };
      opened = true;
      view.dispatch({ effects: setLit.of(range) });
      content.focus();
    });
    if (!opened) trackers.delete(tracker);
  }

  /// Scrive il primo messaggio. `false` se non si può: il riquadro resta aperto
  /// col testo.
  function send(
    view: EditorView,
    place: Extract<CommentPlace, { kind: "passage" | "after" }>,
    tracker: Tracker,
    text: string,
    name: string | null,
  ): boolean {
    const signer = lastSigner();
    const who = author(name);
    const since = tracker.since;
    const mapped: Extract<CommentPlace, { kind: "passage" | "after" }> = place.kind === "passage"
      ? { ...place, from: since.mapPos(place.from, 1), to: since.mapPos(place.to, -1) }
      : { ...place, at: since.mapPos(place.at, -1) };
    if (mapped.kind === "passage" && mapped.from >= mapped.to) {
      notify(t("comments.gone"), "info");
      return false;
    }
    const inCell = mapped.kind === "passage" && mapped.inCell;
    const signed = signature(who, signer.mode);
    const date = stamp(new Date());
    const message = messageSource(signed, date, text, inCell);
    const { changes, anchor } = newCommentChanges(view.state, mapped, message);
    // La rete di sicurezza: un commento che il parser non leggerebbe come
    // commento non si scrive (il testo resterebbe con segni a vista).
    if (!readsAsComment(view.state.update({ changes }).state, anchor, forms())) {
      notify(t("comments.not_here"), "info");
      return false;
    }
    const quote = mapped.kind === "passage" ? view.state.doc.sliceString(mapped.from, mapped.to) : null;
    if (!write(view, changes, "comment.add")) return false;
    notify(commentWrittenNotice(quote, signed, date, text, inCell), "info");
    return true;
  }

  function comment(): boolean {
    if (life.closed || host.mode() === "reading" || !commentsDeclared(forms())) return false;
    if (!writable()) {
      notify(t("comments.read_only"), "info");
      return true;
    }
    return host.withView((view) => {
      const place = placeComment(view.state, forms());
      if (place.kind === "none") notify(t("comments.not_here"), "info");
      else if (place.kind === "existing") open(discussionAnchor(place.discussion.thread));
      else if (leaveComposer()) {
        closeCurrent();
        void compose(place);
      }
      return true;
    }) ?? false;
  }

  const snapshot = (): CommentsSnapshot => host.withView((view) => ({
    open: allDiscussions(view.state, forms()),
    resolved: readArchive(view.state.doc),
    readOnly: !writable(),
    active: activeAnchor(),
  })) ?? { open: [], resolved: [], readOnly: true, active: null };

  /// Porta il commento in vista e apre la discussione.
  const reveal = (anchor: number) => {
    if (host.mode() === "reading") {
      const reading = host.reading();
      const spot = readingSpot(reading, anchor);
      // Di un blocco più alto della vista conta la fine, dove sta il commento.
      spot?.scrollIntoView({ block: spot.offsetHeight > reading.clientHeight ? "end" : "center" });
      open(anchor);
      return;
    }
    host.withView((view) => {
      view.dispatch({ effects: EditorView.scrollIntoView(Math.min(anchor, view.state.doc.length), { y: "center" }) });
      // Subito dopo la misura: aprire dà il fuoco al riquadro e accende il
      // passo, e mentre misura la vista rifiuta gli aggiornamenti. Il riquadro
      // resterebbe aperto senza una discussione, e la risposta non si scriverebbe.
      view.requestMeasure({ read: () => null, write: () => queueMicrotask(() => open(anchor)) });
    });
  };

  const controller: MarkdownComments = {
    extension: () => (host.mode() === "live_preview" ? live : writing),
    panels: {
      list: () => (commentsDeclared(forms()) ? [panel] : []),
      subscribe(listener) {
        listChanged.add(listener);
        return () => listChanged.delete(listener);
      },
      onShow: () => () => {},
    },
    canComment: () => !life.closed && host.mode() !== "reading" && writable() && commentsDeclared(forms()),
    comment,
    open,
    at: (pos) => (life.closed || !commentsDeclared(forms()) ? null : host.withView((view) => discussionAt(view.state, pos, forms())) ?? null),
    resolve: (anchor) => finish("resolve", anchor),
    snapshot,
    watch(listener) {
      watchers.add(listener);
      return () => watchers.delete(listener);
    },
    clearResolved,
    readingRendered() {
      readingLife?.close();
      readingLife = null;
      if (life.closed || !commentsDeclared(forms())) return () => {};
      const own = openLifetime();
      readingLife = own;
      host.withView((view) => {
        hideReadingArchive(host.reading(), view.state.doc);
        mountReadingMargin(host.reading(), allDiscussions(view.state, forms()), (anchor) => open(anchor), own);
      });
      changedSoon();
      return () => {
        own.close();
        if (readingLife === own) readingLife = null;
      };
    },
    formsChanged() {
      for (const listener of [...listChanged]) listener();
    },
    destroy() {
      if (panelTimer !== null) clearTimeout(panelTimer);
      panelTimer = null;
      composing?.handle.close("manual");
      closeCurrent();
      readingLife?.close();
      trackers.clear();
      watchers.clear();
      listChanged.clear();
      life.close();
    },
  };
  const panel = commentsPanel(controller, reveal);
  return controller;
}
