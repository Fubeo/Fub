// La parte «side» del documento nuovo (Piano 7 T29): i pannelli Revisioni,
// Commenti e Proprietà nell'ispettore della shell, con i dati del motore.
//
// I pannelli si rileggono quando il documento cambia (da questo riquadro o da
// un altro) o si riapre, al più ogni `REFRESH_MS`, e soltanto se qualcuno li
// guarda; i commenti sempre, fuori da Lettura, perché le loro bolle stanno nel
// margine (`bubbles.ts`). Una lettura vecchia non scrive sopra una nuova (`generation`). Le
// azioni passano dal documento del riquadro: accettare una revisione la
// seleziona e manda `review.accept`, che risolve ciò che la selezione copre.
import type { SurfacePanel } from "../../core/registry";
import { enter } from "../../../moto";
import { officePop, officePopNow, officePopOff } from "../../../kit/office-bar/popover";
import { openLifetime } from "../../../ui/lifetime";
import { notify } from "../../../ui/notify";
import type { Disposer, DxPartContext } from "../context";
import { comparePos } from "../engine/pos";
import type { DocPos } from "../engine/protocol";
import { revealCaret } from "../geometry";
import { asksDocName, cleanSignerName, docSignature, lastDocSigner, readDocSigner, saveDocName } from "./author";
import { mountBubbles } from "./bubbles";
import { fillCommentThread, fillNewComment, renderDocCommentsPanel } from "./comments";
import { commentsOf, propertiesOf, readChanges, readComments, readInfo, revisionsOf, type EngineInfo, type SideComment, type SideRevision } from "./data";
import { followCommentMargin } from "./margin-setting";
import { flash, glowing, veil } from "./glows";
import { renderDocPropertiesPanel } from "./properties";
import { fillTrackName, renderRevisionsPanel } from "./revisions";
import { docSideText } from "./strings";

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

interface SideData {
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

export function mount(ctx: DxPartContext, options: SideOptions = {}): Disposer {
  const later = options.later ?? realLater;
  let data: SideData | null = null;
  let comments: readonly SideComment[] = [];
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
    notify(docSideText("failed"), "guasto");
  };

  // ── Chi firma ──────────────────────────────────────────────────────────
  // Il motore firma revisioni, commenti e risposte col nome che gli si dà:
  // quello del profilo, dato all'apertura e prima di ogni risposta.
  const giveAuthor = async (typed: string | null): Promise<void> => {
    let signer = typed === null ? await readDocSigner() : lastDocSigner();
    const clean = typed === null ? "" : cleanSignerName(typed);
    if (clean !== "") {
      saveDocName(clean).catch(() => notify(docSideText("nameSaveFailed"), "guasto"));
      signer = lastDocSigner();
    }
    if (disposed) return;
    // Un documento protetto tiene il suo nome: il motore lo rifiuta, e firma con quello.
    await ctx.doc.query("file.setAuthor", { name: docSignature(signer, docSideText("anonymous")) }).catch(() => {});
  };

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

  const refresh = async (): Promise<void> => {
    const mine = ++generation;
    // Senza un pannello aperto servono solo i commenti, per le bolle: le schede rileggono quando si aprono.
    const all = shown.size > 0;
    stale = !all;
    try {
      const [notes, changes, info] = await Promise.all([
        ctx.doc.query("review.comments"),
        all ? ctx.doc.query("review.changes") : null,
        all ? ctx.doc.query("file.info") : null,
      ]);
      if (disposed || mine !== generation) return;
      comments = commentsOf(readComments(notes));
      if (all) data = { revisions: revisionsOf(readChanges(changes)), info: readInfo(info) };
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

  const resolveRevision = (id: string, accept: boolean): void => {
    const found = revision(id);
    if (!found || readOnly() || resolving) return;
    const go = (): void => {
      ctx.pane.setSelection(found.span);
      run(accept ? "review.accept" : "review.reject");
    };
    const gone = accept ? found.del : found.ins;
    if (!gone || !glowing()) return go();
    // Ciò che va via sbiadisce sotto un velo, poi il documento cambia. Se intanto cambia da sé, le
    // posizioni lette non valgono più: non si accetta niente alla cieca, l'elenco si rilegge.
    resolving = true;
    const asked = changes;
    void (async () => {
      let lift = (): void => {};
      try {
        lift = await veil(ctx, (await ctx.doc.caret(gone)).rects);
        if (disposed || asked !== changes) return;
        ctx.pane.setSelection(found.span);
        await ctx.doc.cmd(accept ? "review.accept" : "review.reject");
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
    ctx.pane.setSelection(found.span);
    back();
    void (async () => {
      const { caret } = await ctx.doc.caret();
      if (disposed) return;
      if (caret) revealCaret(ctx, caret);
      if (found.kind !== "rep" || !found.del || !glowing()) return;
      const { rects } = await ctx.doc.caret(found.del);
      if (!disposed) flash(ctx, rects);
    })().catch(() => {});
  };

  const toggleDone = (id: string): void => {
    const found = thread(id);
    if (!found || readOnly()) return;
    run("review.resolveComment", { id: Number(id), value: !found.done });
  };

  const drop = (id: string): void => {
    if (readOnly()) return;
    // Dal filo il fuoco torna al testo: la bolla a cui stava se ne va.
    if (openThread?.id === id) {
      officePopOff();
      back();
    }
    run("review.deleteComment", { id: Number(id) });
  };

  const reply = (id: string, text: string, name: string | null): void => {
    if (readOnly()) return;
    void giveAuthor(name)
      .then(() => ctx.doc.cmd("review.reply", { id: Number(id), text }))
      .then(() => schedule(), failed);
  };

  // ── Il filo di un commento ─────────────────────────────────────────────
  const threadOptions = (comment: SideComment) => ({
    comment,
    readOnly: readOnly(),
    askName: asksDocName(lastDocSigner()),
    onReply: reply,
    onToggleDone: (id: string) => {
      officePopOff(true);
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
      officePopOff();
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
    if (comment.anchor) ctx.pane.setSelection({ anchor: comment.anchor, focus: comment.anchor });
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
      const el = officePop(card, (into) => fillCommentThread(into, threadOptions(current)), {
        label: docSideText("commentOf", { name: current.author.trim() || docSideText("anonymous") }),
        focus: readOnly() ? false : "textarea",
        done: () => {
          if (openThread?.el === el) openThread = null;
          if (!disposed) light();
        },
      });
      openThread = el ? { id, el, key: threadKey(current), replies: current.replies.length } : null;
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
  /** Dove sta la selezione sullo schermo: il modulo nasce lì. */
  const selectionRect = (): DOMRect => {
    const { content } = ctx.layers;
    const caret = content.querySelector<HTMLElement>(".dx-caret");
    return ((caret && !caret.hidden ? caret : null) ?? content.querySelector(".dx-sels > *") ?? ctx.pane.scroller).getBoundingClientRect();
  };

  const send = (text: string, name: string | null): void => {
    officePopOff();
    back();
    void giveAuthor(name)
      .then(() => ctx.doc.cmd("review.newComment", { text }))
      .then((outcome) => {
        if (disposed) return;
        const id = (outcome.result as { readonly id?: unknown } | null)?.id;
        fresh = typeof id === "number" ? String(id) : null;
        // Il cursore dopo il testo commentato: scrivere subito non lo cancella.
        const sel = outcome.selection;
        const end = (comparePos(sel.anchor, sel.focus) ?? 0) > 0 ? sel.anchor : sel.focus;
        ctx.pane.setSelection({ anchor: end, focus: end });
        schedule();
      })
      .catch(failed);
  };

  // ── «Registra modifiche» ───────────────────────────────────────────────
  // Dal vassoio (`track:set`) e dall'interruttore del pannello. Il motore
  // firma ogni revisione col nome che ha: accendendo, se il vault firma e
  // Fub non conosce ancora il nome, lo chiede prima; chiudere il modulo
  // senza scegliere lascia le modifiche non registrate.
  const applyTracking = (next: boolean, typed: string | null): void => {
    void giveAuthor(typed)
      .then(() => ctx.doc.cmd("review.trackChanges", { value: next }))
      .then(() => {
        if (disposed) return;
        notify(docSideText(next ? "trackOn" : "trackOff"));
        schedule();
      }, failed);
  };
  const setTracking = (next: boolean, from?: HTMLElement): void => {
    if (readOnly() || ctx.state.get().mode === "lettura") return;
    if (!next) {
      applyTracking(false, null);
      return;
    }
    void readDocSigner().then((signer) => {
      if (disposed) return;
      if (!asksDocName(signer)) {
        applyTracking(true, null);
        return;
      }
      // Sotto il pulsante che l'ha chiesto; da una scorciatoia, dove si scrive.
      const anchor = from?.isConnected ? from : null;
      officePop(
        anchor ?? ctx.pane.scroller,
        (into) =>
          fillTrackName(into, {
            onGo: (name) => {
              officePopOff();
              back();
              applyTracking(true, name);
            },
            onSkip: () => {
              officePopOff();
              back();
              applyTracking(true, null);
            },
          }),
        { label: docSideText("trackName"), ...(anchor ? {} : { at: selectionRect() }), center: true, focus: "input", back, lifetime },
      );
    });
  };
  const stopTrack = ctx.bus.on("track:set", ({ on, from }) => setTracking(on, from));

  // «Commento» nella barra, o Ctrl Alt M.
  const stopBus = ctx.bus.on("comment:new", () => {
    const sel = ctx.pane.selection();
    if (readOnly() || ctx.state.get().mode === "lettura") return;
    if (!sel || comparePos(sel.anchor, sel.focus) === 0) {
      notify(docSideText("selectFirst"));
      return;
    }
    // Il nome si legge prima, come per il filo.
    void readDocSigner().then(() => {
      if (disposed) return;
      officePop(ctx.pane.scroller, (into) => fillNewComment(into, { askName: asksDocName(lastDocSigner()), onSend: send }), {
        label: docSideText("newComment"),
        at: selectionRect(),
        center: true,
        focus: "textarea",
        back,
        lifetime,
      });
    });
  });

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
