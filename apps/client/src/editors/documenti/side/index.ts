// La parte «side» del documento nuovo (Piano 7 T29): i pannelli Revisioni,
// Commenti e Proprietà nell'ispettore della shell, con i dati del motore.
//
// I pannelli si rileggono quando il documento cambia (da questo riquadro o da
// un altro) o si riapre, al più ogni `REFRESH_MS`, e soltanto se qualcuno li
// guarda; i commenti sempre, fuori da Lettura, perché le loro bolle stanno nel
// margine (`bubbles.ts`). Una lettura vecchia non scrive sopra una nuova (`generation`). Le
// azioni passano dal documento del riquadro: accettare una revisione la
// seleziona e manda `review.accept`, che risolve ciò che la selezione copre.
import { selectionRect } from "../selection-rect";
import type { SurfacePanel } from "../../core/registry";
import { enter } from "../../../moto";
import { officePop, officePopNow, officePopOff } from "../../../kit/office-bar/popover";
import { onLanguage } from "../../../i18n/strings";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";
import { declareField, declareKept, declareUnsent } from "../../../state/open-fields";
import { notify } from "../../../ui/notify";
import type { Disposer, DxPartContext } from "../context";
import { comparePos } from "../engine/pos";
import type { DocPos, DocSelection } from "../engine/protocol";
import { revealCaret } from "../geometry";
import { asksDocName, cleanSignerName, docSignature, lastDocSigner, readDocSigner, saveDocName, type DocSigner } from "./author";
import { mountBubbles } from "./bubbles";
import { fillCommentThread, fillNewComment, renderDocCommentsPanel } from "./comments";
import { commentsOf, propertiesOf, readChanges, readComments, readInfo, revisionsOf, sameRevision, type EngineInfo, type SideComment, type SideRevision } from "./data";
import { followCommentMargin } from "./margin-setting";
import { flash, glowing, veil } from "./glows";
import { renderDocPropertiesPanel } from "./properties";
import { fillTrackName, renderRevisionsPanel } from "./revisions";
import { docSideText } from "./strings";
import { placeLost, skipped, type DocCommandOutcome } from "../engine/client";
import { holdTyping } from "../input/hold";
import { OBJECT_LEN } from "../object-at";

/**
 * Gli id delle schede: quelli che la colonna dell'ispettore aspetta per il
 * gruppo dei documenti (`ui/margin/model.ts`, `x1` e `x2`), gli stessi
 * dell'editor di prima.
 */
export const DX_SIDE_PANELS = {
  revisions: "rich.side.revisions",
  comments: "rich.side.comments",
  properties: "rich.side.properties",
} as const;

type SideKind = keyof typeof DX_SIDE_PANELS;

/** Quanto aspettano i pannelli dopo un cambio, per rileggere una volta sola dopo una raffica. */
export const REFRESH_MS = 120;
/** Quanto si aspetta il nome di chi scrive dalle Impostazioni: oltre vale l'ultimo letto, e la fila riparte. */
export const SIGNER_WAIT_MS = 1000;

interface SideData {
  /** Quante volte il documento era cambiato quando si è chiesto. */
  readonly at: number;
  readonly revisions: readonly SideRevision[];
  readonly info: EngineInfo | null;
}

export interface SideOptions {
  /** Per le prove: il temporizzatore della rilettura. */
  readonly later?: (run: () => void, ms: number) => () => void;
}

const realLater = (run: () => void, ms: number): (() => void) => {
  const id = setTimeout(run, ms);
  return () => clearTimeout(id);
};

/**
 * Il cursore dopo il testo commentato, fuori dal commento. Il motore mette nel testo i due segni del commento,
 * lunghi come un oggetto, e la selezione che torna (`now`) è ancora quella di prima.
 */
function pastComment(now: DocSelection, made: boolean): DocSelection {
  const order = comparePos(now.anchor, now.focus) ?? 0;
  const [start, end] = order > 0 ? [now.focus, now.anchor] : [now.anchor, now.focus];
  const together = JSON.stringify([start.story, start.path]) === JSON.stringify([end.story, end.path]);
  // Senza una scelta il commento prende la parola del cursore, che resta lì dentro: conta solo il primo segno.
  const marks = made ? (together ? 1 : 0) + (order === 0 ? 0 : 1) : 0;
  const caret = { ...end, off: end.off + marks * OBJECT_LEN };
  return { anchor: caret, focus: caret };
}

export function mount(ctx: DxPartContext, options: SideOptions = {}): Disposer {
  const later = options.later ?? realLater;
  let data: SideData | null = null;
  let comments: readonly SideComment[] = [];
  /** Come `SideData.at`, per i commenti. */
  let commentsAt = -1;
  /** Il commento appena scritto: la sua bolla entra con la molla quando nasce. */
  let fresh: string | null = null;
  let stale = true;
  let generation = 0;
  let cancelTimer: (() => void) | null = null;
  let disposed = false;
  /** Il filo aperto adesso, se è di questo riquadro. */
  let openThread: { readonly id: string; readonly el: HTMLElement; key: string; replies: number } | null = null;
  const shown = new Map<HTMLElement, SideKind>();
  const lifetime = openLifetime();

  const readOnly = (): boolean => ctx.state.get().readonly;

  const failed = (error: unknown): void => {
    if (disposed) return;
    console.warn("documenti: un'azione dei pannelli non è riuscita", error);
    if (skipped(error)) notify(docSideText("moved"));
    else if (!placeLost(error)) notify(docSideText("failed"), "guasto");
  };

  // ── Chi firma ──────────────────────────────────────────────────────────
  // Il motore firma revisioni, commenti e risposte col nome che gli si dà:
  // quello del profilo, dato all'apertura e prima di ogni risposta.
  const signerSoon = (): Promise<DocSigner> => {
    let clock: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<DocSigner>((resolve) => {
      clock = setTimeout(() => resolve(lastDocSigner()), SIGNER_WAIT_MS);
    });
    return Promise.race([readDocSigner(), late]).finally(() => clearTimeout(clock));
  };
  const giveAuthor = async (typed: string | null): Promise<void> => {
    let signer = typed === null ? await signerSoon() : lastDocSigner();
    const clean = typed === null ? "" : cleanSignerName(typed);
    if (clean !== "") {
      saveDocName(clean).catch(() => notify(docSideText("nameSaveFailed"), "guasto"));
      signer = lastDocSigner();
    }
    if (disposed) return;
    // Un documento protetto tiene il suo nome: il motore lo rifiuta, e firma con quello.
    await ctx.doc.query("file.setAuthor", { name: docSignature(signer, docSideText("anonymous")) }).catch(() => {});
  };

  /** Un comando che porta la firma: prende subito il suo posto nella fila, e parte quando il motore ha il nome. */
  const signed = (command: string, params: unknown, name: string | null): Promise<DocCommandOutcome> =>
    ctx.doc.cmd(command, params, { onlyIf: giveAuthor(name).then(() => true) });

  // ── I dati ─────────────────────────────────────────────────────────────
  const bubbles = mountBubbles(ctx, (id, bubble) => showThread(id, bubble));
  /** Il cursore sta nel testo di un commento: il primo che lo tiene dentro. */
  const underCaret = (): string | null => {
    const pos = ctx.pane.selection()?.focus;
    if (!pos) return null;
    const within = (a: DocPos, b: DocPos): boolean => (comparePos(a, pos) ?? 1) <= 0 && (comparePos(pos, b) ?? 1) <= 0;
    return comments.find((comment) => comment.anchor && comment.end && within(comment.anchor, comment.end))?.id ?? null;
  };
  let lit: string | null = null;
  /** «Commenti a margine nei documenti»: spenta, i commenti stanno solo nel pannello. */
  let inMargin = true;
  /** Il commento acceso, nel margine e nell'elenco: quello del filo aperto, o quello sotto il cursore. */
  const light = (): void => {
    lit = openThread?.id ?? underCaret();
    bubbles.paint(inMargin ? comments : [], lit);
    markActive();
  };

  const stopMargin = followCommentMargin((on) => {
    if (on === inMargin) return;
    inMargin = on;
    light();
  });

  const paint = (): void => {
    light();
    if (fresh !== null && bubbles.at(fresh)) {
      bubbles.pop(fresh);
      fresh = null;
    }
    for (const [host, kind] of shown) draw(host, kind);
    if (openThread) refillThread();
  };

  lifetime.add(onLanguage(paint));

  const refresh = async (): Promise<void> => {
    const mine = ++generation;
    // Senza un pannello aperto servono solo i commenti, per le bolle: le schede rileggono quando si aprono.
    const all = shown.size > 0;
    stale = !all;
    const at = changes;
    try {
      const [notes, revised, info] = await Promise.all([
        ctx.doc.query("review.comments"),
        all ? ctx.doc.query("review.changes") : null,
        all ? ctx.doc.query("file.info") : null,
      ]);
      if (disposed || mine !== generation) return;
      comments = commentsOf(readComments(notes));
      commentsAt = at;
      if (all) data = { at, revisions: revisionsOf(readChanges(revised)), info: readInfo(info) };
      paint();
    } catch {
      // Il documento non è ancora aperto, o il motore è ripartito: la
      // prossima apertura avvisa e si rilegge.
      if (mine === generation) stale = true;
    }
  };

  const schedule = (): void => {
    if (disposed) return;
    if (shown.size === 0 && !openThread && ctx.state.get().mode === "lettura") {
      stale = true;
      return;
    }
    if (cancelTimer) return;
    cancelTimer = later(() => {
      cancelTimer = null;
      void refresh();
    }, REFRESH_MS);
  };

  const stopDoc = ctx.doc.subscribe((opened) => {
    // A ogni apertura il motore riceve il nome di chi scrive.
    if (opened) void giveAuthor(null);
    changes++;
    schedule();
  });
  // La carta impaginata di nuovo (la prima volta, un altro modo) sposta i commenti senza cambiare il documento.
  let tops = ctx.pane.view().tops;
  const stopPane = ctx.pane.subscribe(() => {
    light();
    if (ctx.pane.view().tops === tops) return;
    tops = ctx.pane.view().tops;
    schedule();
  });
  // In sola lettura i pulsanti spariscono; tornando scrivibile riappaiono.
  const stopState = ctx.state.subscribe((state, previous) => {
    if (state.readonly !== previous.readonly) paint();
    if (state.mode !== previous.mode) {
      light();
      schedule();
    }
  });

  /** Quante volte il documento è cambiato, per accorgersi di un cambio in mezzo a un velo. */
  let changes = 0;
  let resolving = false;

  // ── Le azioni ──────────────────────────────────────────────────────────
  const run = (command: string, params?: unknown): void => {
    ctx.doc.cmd(command, params).then(() => schedule(), failed);
  };

  const revision = (id: string): SideRevision | undefined => data?.revisions.find((item) => item.id === id);
  const thread = (id: string): SideComment | undefined => comments.find((item) => item.id === id);

  /** Le posizioni lette valgono ancora: niente in fila, e nessun cambio da quando si sono chieste. */
  const upToDate = (): boolean => !ctx.doc.busy() && data?.at === changes;
  /** Il tratto di una revisione al turno di chi chiede: riletta, se il documento può essere cambiato. */
  const spanOf = (found: SideRevision): (() => Promise<DocSelection | null>) => {
    const sure = upToDate();
    const before = data?.revisions ?? [];
    const at = changes;
    return async () => {
      if (sure && at === changes) return found.span;
      const now = revisionsOf(readChanges(await ctx.doc.query("review.changes")));
      return sameRevision(found, before, now)?.span ?? null;
    };
  };

  const resolveRevision = (id: string, accept: boolean): void => {
    const found = revision(id);
    if (!found || readOnly() || resolving) return;
    const command = accept ? "review.accept" : "review.reject";
    const go = (): void => {
      ctx.doc.cmd(command, undefined, { selection: spanOf(found) }).then(() => schedule(), failed);
    };
    const gone = accept ? found.del : found.ins;
    // Con delle lettere in fila non si vela: il velo starebbe dove il testo era.
    if (!gone || !glowing() || !upToDate()) return go();
    // Ciò che va via sbiadisce sotto un velo, poi il documento cambia. Se intanto cambia da sé, le
    // posizioni lette non valgono più: non si accetta niente alla cieca, l'elenco si rilegge.
    resolving = true;
    const asked = changes;
    void (async () => {
      let lift = (): void => {};
      try {
        lift = await veil(ctx, (await ctx.doc.caret(gone)).rects);
        if (disposed || asked !== changes) return;
        await ctx.doc.cmd(command, undefined, { selection: spanOf(found) });
        schedule();
      } catch (error) {
        failed(error);
      } finally {
        lift();
        resolving = false;
      }
    })();
  };

  /** Il fuoco torna al testo: si scrive subito. */
  const back = (): void => ctx.layers.ime.focus({ preventScroll: true });

  /** Un clic su una revisione porta al punto; una sostituzione fa lampeggiare ciò che tolse. */
  const goToRevision = (id: string): void => {
    const found = revision(id);
    if (!found) return;
    const sure = upToDate();
    const span = spanOf(found);
    let there = Promise.resolve(true);
    if (sure) ctx.pane.setSelection(found.span);
    else {
      there = ctx.pane.seek(async () => {
        const selection = await span();
        return selection && { selection };
      });
    }
    back();
    void (async () => {
      if (!(await there)) return;
      const { caret } = await ctx.doc.caret();
      if (disposed) return;
      if (caret) revealCaret(ctx, caret);
      if (found.kind !== "rep" || !found.del || !sure || !glowing()) return;
      const { rects } = await ctx.doc.caret(found.del);
      if (!disposed) flash(ctx, rects);
    })().catch(() => {});
  };

  /** Il campo del filo aperto di quel commento, se ha una risposta non inviata. */
  const halfReply = (id: string): HTMLTextAreaElement | null => {
    if (openThread?.id !== id || officePopNow() !== openThread.el) return null;
    const field = openThread.el.querySelector("textarea");
    return field && field.value.trim() !== "" ? field : null;
  };

  const toggleDone = (id: string): void => {
    const found = thread(id);
    if (!found || readOnly()) return;
    run("review.resolveComment", { id: Number(id), value: !found.done });
  };

  const drop = (id: string): void => {
    if (readOnly()) return;
    // Dal filo il fuoco torna al testo: la bolla a cui stava se ne va. Con una risposta a metà lo chiude
    // `refillThread`, quando il commento non c'è più davvero, e le parole passano a «Commento».
    if (openThread?.id === id && !halfReply(id)) {
      officePopOff();
      back();
    }
    run("review.deleteComment", { id: Number(id) });
  };

  // ── Le parole che il motore non ha preso ───────────────────────────────
  /**
   * Un commento o una risposta rifiutati, col loro campo ormai chiuso o vuoto: le parole restano qui, sotto
   * l'id del commento a cui rispondevano (`NEW` per un commento nuovo), finché un campo non le riprende.
   */
  const kept = new Map<string, string>();
  const NEW = "";
  const keep = (key: string, text: string): void => {
    const before = kept.get(key);
    kept.set(key, before === undefined ? text : `${before}\n${text}`);
  };
  /** Il commento a cui si rispondeva non c'è più: le parole aspettano «Commento», l'unico posto dove tornano. */
  const orphaned = (id: string, text: string): void => {
    const before = kept.get(id);
    kept.delete(id);
    const words = [before, text].filter((each) => each !== undefined && each.trim() !== "").join("\n");
    if (words === "") return;
    keep(NEW, words);
    notify(docSideText("replyOrphan"), "guasto");
  };
  const refused = (key: string, text: string, error: unknown): void => {
    console.warn("documenti: il commento non è entrato nel documento", error);
    // Chiuso il riquadro, un campo che le riprenda non c'è: le parole stanno nell'avviso.
    if (disposed) return void notify(docSideText("commentLost", { text }), "guasto", [], { sole: true });
    if (key !== NEW && !thread(key)) return orphaned(key, text);
    keep(key, text);
    if (key !== NEW && openThread?.id === key && officePopNow() === openThread.el) giveBack(openThread.el, key);
    notify(docSideText(key === NEW ? "commentKept" : "replyKept"), "guasto");
  };
  /** Le parole tenute tornano nel campo di `root`, se è vuoto: da lì in poi le protegge `declareComment`. */
  const giveBack = (root: HTMLElement, key: string): void => {
    const field = root.querySelector("textarea");
    const text = kept.get(key);
    if (!field || text === undefined || field.value.trim() !== "") return;
    field.value = text;
    field.setSelectionRange(text.length, text.length);
    kept.delete(key);
  };
  /** I commenti e le risposte partiti, di cui il motore non ha ancora detto niente. */
  const travelling = new Set<Promise<void>>();
  let lastSent: object | null = null;
  const follow = (sent: Promise<void>): void => {
    const done: Promise<void> = sent.finally(() => travelling.delete(done));
    travelling.add(done);
    lastSent = done;
  };
  // Chi chiude li aspetta: rifiutati, le parole tornano qui sotto, e la chiusura si ferma su quelle.
  lifetime.add(declareField({
    name: () => docSideText("panelComments"),
    holds: () => travelling.size > 0,
    text: () => null,
    mark: () => lastSent,
    commit: () => Promise.all(travelling).then(() => {}),
    explained: () => true,
    at: () => ctx.pane.scroller,
  }));
  lifetime.add(declareKept({
    name: () => {
      const comment = thread([...kept.keys()][0] ?? NEW);
      return comment ? commentName(comment) : docSideText("newComment");
    },
    holds: () => kept.size > 0,
    at: () => ctx.pane.scroller,
    reopen: () => {
      const key = [...kept.keys()][0]!;
      // Senza più il commento, o in sola lettura, un campo per la risposta non c'è: le parole si mostrano
      // in un commento nuovo, da inviare o da lasciare con Esc.
      if (!thread(key) || readOnly()) return void openNew(key);
      const card = [...shown.keys()].flatMap((host) => [...host.querySelectorAll<HTMLElement>("[data-dx-cm]")]).find((el) => el.dataset.dxCm === key);
      showThread(key, bubbles.at(key) ?? card ?? ctx.pane.scroller);
    },
  }));

  const reply = (id: string, text: string, name: string | null): void => {
    if (readOnly()) return keep(id, text);
    follow(signed("review.reply", { id: Number(id), text }, name).then(() => schedule(), (error: unknown) => refused(id, text, error)));
  };

  /**
   * Il testo di un riquadro dei commenti, a chi chiude Fub: non si invia da sé. Il
   * campo si cerca ogni volta, perché il filo si riscrive coi dati nuovi.
   */
  const declareComment = (root: HTMLElement, own: Lifetime, name: string): void => {
    const field = (): HTMLTextAreaElement | null => root.querySelector("textarea");
    own.add(declareUnsent({ name: () => name, field, holds: () => (field()?.value ?? "").trim() !== "", gesture: "send" }));
  };

  // ── Il filo di un commento ─────────────────────────────────────────────
  const commentName = (comment: SideComment): string => docSideText("commentOf", { name: comment.author.trim() || docSideText("anonymous") });
  const threadOptions = (comment: SideComment) => ({
    comment,
    readOnly: readOnly(),
    askName: asksDocName(lastDocSigner()),
    onReply: reply,
    onToggleDone: (id: string) => {
      // Una risposta a metà tiene aperto il filo: il fuoco va lì, perché il pulsante si riscrive.
      const half = halfReply(id);
      if (half) half.focus();
      else officePopOff(true);
      toggleDone(id);
    },
    onDelete: drop,
  });

  /** Il commento come lo disegna il filo: se non cambia, il filo resta com'è. */
  const threadKey = (comment: SideComment): string => JSON.stringify([comment.text, comment.done, comment.replies, readOnly()]);

  /**
   * Il filo si riscrive coi dati nuovi, senza perdere la risposta a metà né
   * il fuoco; se il commento non c'è più, si chiude.
   */
  function refillThread(): void {
    const open = openThread;
    if (!open) return;
    if (officePopNow() !== open.el) {
      openThread = null;
      return;
    }
    const comment = thread(open.id);
    if (!comment) {
      const half = open.el.querySelector("textarea")?.value ?? "";
      const focused = open.el.contains(document.activeElement);
      openThread = null;
      officePopOff();
      if (focused) back();
      orphaned(open.id, half);
      return;
    }
    const key = threadKey(comment);
    if (key === open.key) return;
    open.key = key;
    const field = (selector: string) => open.el.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector);
    const draft = field("textarea")?.value ?? "";
    const name = field('input[data-x="name"]')?.value ?? "";
    const active = document.activeElement;
    const focused = active instanceof HTMLElement && open.el.contains(active) ? (active.matches("textarea") ? "textarea" : active.matches("input") ? 'input[data-x="name"]' : null) : null;
    fillCommentThread(open.el, threadOptions(comment));
    const ta = field("textarea");
    if (ta) ta.value = draft;
    // In sola lettura il campo non c'è: la risposta a metà aspetta che torni.
    else if (draft.trim() !== "") keep(open.id, draft);
    giveBack(open.el, open.id);
    const nameField = field('input[data-x="name"]');
    if (nameField) nameField.value = name;
    if (focused) field(focused)?.focus();
    // La risposta arrivata entra dal basso.
    const says = open.el.querySelectorAll(".dx-say");
    if (comment.replies.length > open.replies) enter(says[says.length - 1]!, { from: { opacity: 0, y: 6 } });
    open.replies = comment.replies.length;
  }

  /** La scheda del commento acceso, senza ridisegnare l'elenco. */
  const markActive = (): void => {
    for (const [host, kind] of shown) {
      if (kind !== "comments") continue;
      for (const card of host.querySelectorAll<HTMLElement>("[data-dx-cm]")) {
        if (card.dataset.dxCm === lit) card.setAttribute("aria-current", "true");
        else card.removeAttribute("aria-current");
      }
    }
  };

  /** Dall'elenco: il cursore va al commento, e il filo si apre sulla sua bolla (in Lettura, senza bolle, sulla scheda). */
  const goToComment = (id: string, card: HTMLElement): void => {
    const comment = thread(id);
    if (!comment) return;
    if (comment.anchor && !ctx.doc.busy() && commentsAt === changes) ctx.pane.setSelection({ anchor: comment.anchor, focus: comment.anchor });
    else if (comment.anchor) {
      void ctx.pane.seek(async () => {
        const anchor = commentsOf(readComments(await ctx.doc.query("review.comments"))).find((one) => one.id === id)?.anchor;
        return anchor ? { selection: { anchor, focus: anchor } } : null;
      });
    }
    if (comment.at) revealCaret(ctx, comment.at);
    showThread(id, bubbles.at(id) ?? card);
  };

  const showThread = (id: string, card: HTMLElement): void => {
    if (!thread(id)) return;
    // Il nome si legge prima: il filo lo chiede soltanto se manca.
    void readDocSigner().then(() => {
      if (disposed || !card.isConnected) return;
      const current = thread(id);
      if (!current) return;
      const label = commentName(current);
      const el = officePop(card, (into, own) => {
        fillCommentThread(into, threadOptions(current));
        giveBack(into, id);
        declareComment(into, own, label);
      }, {
        label,
        focus: readOnly() ? false : "textarea",
        done: () => {
          if (openThread?.el === el) openThread = null;
          if (!disposed) light();
        },
      });
      // `null` anche quando resta aperto il filo di prima, col suo testo: è
      // ancora lui, e se invece si è chiuso l'ha già detto `done`.
      if (el) openThread = { id, el, key: threadKey(current), replies: current.replies.length };
      light();
    });
  };

  // ── I pannelli ─────────────────────────────────────────────────────────
  function draw(host: HTMLElement, kind: SideKind): void {
    if (!data) {
      host.textContent = "";
      host.setAttribute("aria-busy", "true");
      return;
    }
    host.removeAttribute("aria-busy");
    if (kind === "revisions") {
      renderRevisionsPanel(host, {
        tracking: data.info?.trackChanges ?? false,
        items: data.revisions,
        readOnly: readOnly(),
        onToggleTrack: (next, from) => setTracking(next, from),
        onSelect: (id) => {
          goToRevision(id);
        },
        onAccept: (id) => resolveRevision(id, true),
        onReject: (id) => resolveRevision(id, false),
        onAcceptAll: () => {
          if (!readOnly()) run("review.acceptAll");
        },
        onRejectAll: () => {
          if (!readOnly()) run("review.rejectAll");
        },
      });
    } else if (kind === "comments") {
      renderDocCommentsPanel(host, {
        items: comments,
        activeId: lit,
        readOnly: readOnly(),
        onSelect: (id) => {
          const card = [...host.querySelectorAll<HTMLElement>("[data-dx-cm]")].find((el) => el.dataset.dxCm === id);
          if (card) goToComment(id, card);
        },
        onToggleDone: toggleDone,
        onDelete: drop,
      });
    } else if (data.info) {
      renderDocPropertiesPanel(host, propertiesOf(data.info, data.revisions.length, comments.length));
    } else {
      host.textContent = "";
    }
  }

  const panel = (kind: SideKind, icon: string, title: () => string): SurfacePanel => ({
    id: DX_SIDE_PANELS[kind],
    icon,
    title,
    mount(host) {
      // Il corpo `.dx-side` porta la pelle dei pannelli (schede, interruttore):
      // l'ospite è della shell, come `.xl-side` nel foglio.
      const body = host.ownerDocument.createElement("div");
      body.className = "dx-side";
      host.append(body);
      shown.set(body, kind);
      draw(body, kind);
      if (stale) void refresh();
      return () => {
        shown.delete(body);
        body.remove();
      };
    },
  });

  const offered = [
    ctx.offer.panel(panel("revisions", "compare", () => docSideText("panelRevisions"))),
    ctx.offer.panel(panel("comments", "comment", () => docSideText("panelComments"))),
    ctx.offer.panel(panel("properties", "properties", () => docSideText("panelProperties"))),
  ];

  // ── Un commento nuovo ──────────────────────────────────────────────────
  const send = (key: string, text: string, name: string | null): void => {
    officePopOff();
    back();
    // Il modulo si apre anche in sola lettura, per mostrare le parole tenute a chi chiude.
    if (readOnly()) {
      keep(key, text);
      return void notify(docSideText("sentReadOnly"));
    }
    const sent = signed("review.newComment", { text }, name);
    follow(sent
      .then((outcome) => {
        if (disposed) return;
        const id = (outcome.result as { readonly id?: unknown } | null)?.id;
        fresh = typeof id === "number" ? String(id) : null;
        schedule();
      })
      .catch((error: unknown) => refused(key, text, error)));
    // Nella stessa fila, il cursore dopo il testo commentato: scrivere subito non lo cancella, nemmeno se
    // il commento non è riuscito.
    void ctx.pane.seek(async () => {
      const made = await sent.then(() => true, () => false);
      const now = ctx.pane.selection();
      return now ? { selection: pastComment(now, made) } : undefined;
    }, { relative: true });
  };

  // ── «Registra modifiche» ───────────────────────────────────────────────
  // Dal vassoio (`track:set`) e dall'interruttore del pannello. Il motore
  // firma ogni revisione col nome che ha: accendendo, se il vault firma e
  // Fub non conosce ancora il nome, lo chiede prima; chiudere il modulo
  // senza scegliere lascia le modifiche non registrate.
  /** Prende posto subito, perché ciò che si scrive dopo sia registrato; `ready` falso: non si accende. */
  const applyTracking = (next: boolean, ready: Promise<boolean>): void => {
    void ctx.doc.cmd("review.trackChanges", { value: next }, { onlyIf: ready }).then(
      () => {
        if (disposed) return;
        notify(docSideText(next ? "trackOn" : "trackOff"));
        schedule();
      },
      async (error: unknown) => {
        if (await ready) failed(error);
      },
    );
  };
  const named = (name: string | null): Promise<boolean> => giveAuthor(name).then(() => true);
  const setTracking = (next: boolean, from?: HTMLElement): void => {
    if (readOnly() || ctx.state.get().mode === "lettura") return;
    if (!next) {
      applyTracking(false, named(null));
      return;
    }
    const known = signerSoon().then((signer) => !asksDocName(signer) && named(null));
    applyTracking(true, known);
    void known.then((ready) => {
      if (ready || disposed) return;
      // Sotto il pulsante che l'ha chiesto; da una scorciatoia, dove si scrive.
      const anchor = from?.isConnected ? from : null;
      officePop(
        anchor ?? ctx.pane.scroller,
        (into) =>
          fillTrackName(into, {
            onGo: (name) => {
              officePopOff();
              back();
              applyTracking(true, named(name));
            },
            onSkip: () => {
              officePopOff();
              back();
              applyTracking(true, named(null));
            },
          }),
        { label: docSideText("trackName"), ...(anchor ? {} : { at: selectionRect(ctx) }), center: true, focus: "input", back, typed: true, lifetime },
      );
    });
  };
  const stopTrack = ctx.bus.on("track:set", ({ on, from }) => setTracking(on, from));

  /** Il modulo del commento nuovo, con le parole tenute sotto `key`. */
  const openNew = (key: string = NEW): HTMLElement | null =>
    officePop(ctx.pane.scroller, (into, own) => {
      fillNewComment(into, { askName: asksDocName(lastDocSigner()), onSend: (text, name) => send(key, text, name) });
      giveBack(into, key);
      declareComment(into, own, docSideText("newComment"));
    }, {
      label: docSideText("newComment"),
      at: selectionRect(ctx),
      center: true,
      focus: "textarea",
      back,
      lifetime,
    });

  // «Commento» nella barra, o Ctrl Alt M.
  let asked = false;
  const newComment = async (): Promise<void> => {
    const writable = (): boolean => !disposed && !readOnly() && ctx.state.get().mode !== "lettura";
    const nothing = (): boolean => {
      const sel = ctx.pane.selection();
      return !sel || comparePos(sel.anchor, sel.focus) === 0;
    };
    if (!writable() || asked) return;
    if (!ctx.doc.busy() && nothing()) return void notify(docSideText("selectFirst"));
    // Che cosa è scelto lo dicono i comandi già in fila, e chi firma si legge prima, come per il filo.
    // Ciò che si scrive intanto va nel modulo: qui sostituirebbe il testo da commentare.
    asked = true;
    const held = holdTyping(ctx.layers.ime);
    let form: HTMLElement | null = null;
    let empty = false;
    try {
      await Promise.all([signerSoon(), ctx.doc.busy() ? ctx.doc.state([]) : null]);
      if (!writable() || held.cancelled()) return;
      empty = nothing();
      if (empty) return void notify(docSideText("selectFirst"));
      form = openNew();
    } catch (error) {
      failed(error);
    } finally {
      asked = false;
      const text = held.end(form);
      // Niente da commentare: era testo, e non c'è una scelta che possa sostituire.
      if (empty && text) ctx.doc.cmd("text.insert", { text }).catch(failed);
    }
  };
  const stopBus = ctx.bus.on("comment:new", () => void newComment());

  return () => {
    disposed = true;
    cancelTimer?.();
    cancelTimer = null;
    if (openThread && officePopNow() === openThread.el) officePopOff();
    openThread = null;
    lifetime.close();
    stopMargin();
    bubbles.dispose();
    stopBus();
    stopTrack();
    stopPane();
    stopDoc();
    stopState();
    for (const off of offered) off();
    shown.clear();
  };
}
