// La parte «side» del documento nuovo (Piano 7 T29): i pannelli Revisioni,
// Commenti e Proprietà nell'ispettore della shell, con i dati del motore.
//
// I pannelli si rileggono quando il documento cambia (da questo riquadro o da
// un altro) o si riapre, al più ogni `REFRESH_MS`, e soltanto se qualcuno li
// guarda; una lettura vecchia non scrive sopra una nuova (`generation`). Le
// azioni passano dal documento del riquadro: accettare una revisione la
// seleziona e manda `review.accept`, che risolve ciò che la selezione copre.
import type { SurfacePanel } from "../../core/registry";
import { officePop, officePopNow, officePopOff } from "../../../kit/office-bar/popover";
import { notify } from "../../../ui/notify";
import type { Disposer, DxPartContext } from "../context";
import { asksDocName, cleanSignerName, docSignature, lastDocSigner, readDocSigner, saveDocName } from "./author";
import { fillCommentThread, renderDocCommentsPanel } from "./comments";
import { commentsOf, propertiesOf, readChanges, readComments, readInfo, revisionsOf, type EngineInfo, type SideComment, type SideRevision } from "./data";
import { renderDocPropertiesPanel } from "./properties";
import { renderRevisionsPanel } from "./revisions";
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
  readonly comments: readonly SideComment[];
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
  let stale = true;
  let generation = 0;
  let cancelTimer: (() => void) | null = null;
  let disposed = false;
  /** Il filo aperto adesso, se è di questo riquadro. */
  let openThread: { readonly id: string; readonly el: HTMLElement; key: string } | null = null;
  const shown = new Map<HTMLElement, SideKind>();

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
  const paint = (): void => {
    for (const [host, kind] of shown) draw(host, kind);
    if (openThread) refillThread();
  };

  const refresh = async (): Promise<void> => {
    const mine = ++generation;
    stale = false;
    try {
      const [changes, comments, info] = await Promise.all([
        ctx.doc.query("review.changes"),
        ctx.doc.query("review.comments"),
        ctx.doc.query("file.info"),
      ]);
      if (disposed || mine !== generation) return;
      data = { revisions: revisionsOf(readChanges(changes)), comments: commentsOf(readComments(comments)), info: readInfo(info) };
      paint();
    } catch {
      // Il documento non è ancora aperto, o il motore è ripartito: la
      // prossima apertura avvisa e si rilegge.
      if (mine === generation) stale = true;
    }
  };

  const schedule = (): void => {
    if (disposed) return;
    if (shown.size === 0 && !openThread) {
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
    schedule();
  });
  // In sola lettura i pulsanti spariscono; tornando scrivibile riappaiono.
  const stopState = ctx.state.subscribe((state, previous) => {
    if (state.readonly !== previous.readonly) paint();
  });

  // ── Le azioni ──────────────────────────────────────────────────────────
  const run = (command: string, params?: unknown): void => {
    ctx.doc.cmd(command, params).then(() => schedule(), failed);
  };

  const revision = (id: string): SideRevision | undefined => data?.revisions.find((item) => item.id === id);
  const thread = (id: string): SideComment | undefined => data?.comments.find((item) => item.id === id);

  const resolveRevision = (id: string, accept: boolean): void => {
    const found = revision(id);
    if (!found || readOnly()) return;
    ctx.pane.setSelection(found.span);
    run(accept ? "review.accept" : "review.reject");
  };

  const toggleDone = (id: string): void => {
    const found = thread(id);
    if (!found || readOnly()) return;
    run("review.resolveComment", { id: Number(id), value: !found.done });
  };

  const drop = (id: string): void => {
    if (readOnly()) return;
    if (openThread?.id === id) officePopOff();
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
      officePopOff();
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
  }

  /** La scheda del filo aperto si accende nell'elenco, senza ridisegnarlo. */
  const markActive = (): void => {
    for (const [host, kind] of shown) {
      if (kind !== "comments") continue;
      for (const card of host.querySelectorAll<HTMLElement>("[data-dx-cm]")) {
        if (card.dataset.dxCm === openThread?.id) card.setAttribute("aria-current", "true");
        else card.removeAttribute("aria-current");
      }
    }
  };

  const showThread = (id: string, card: HTMLElement): void => {
    const comment = thread(id);
    if (!comment) return;
    if (comment.anchor) ctx.pane.setSelection({ anchor: comment.anchor, focus: comment.anchor });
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
          markActive();
        },
      });
      openThread = el ? { id, el, key: threadKey(current) } : null;
      markActive();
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
        onToggleTrack: (next) => {
          if (readOnly()) return;
          // La prima revisione registrata porta il nome di chi scrive.
          void giveAuthor(null).then(() => ctx.doc.cmd("review.trackChanges", { value: next })).then(() => schedule(), failed);
        },
        onSelect: (id) => {
          const found = revision(id);
          if (found) ctx.pane.setSelection(found.span);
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
        items: data.comments,
        activeId: openThread?.id ?? null,
        readOnly: readOnly(),
        onSelect: (id) => {
          const card = [...host.querySelectorAll<HTMLElement>("[data-dx-cm]")].find((el) => el.dataset.dxCm === id);
          if (card) showThread(id, card);
        },
        onToggleDone: toggleDone,
        onDelete: drop,
      });
    } else if (data.info) {
      renderDocPropertiesPanel(host, propertiesOf(data.info, data.revisions.length, data.comments.length));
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

  // «Commento» nella barra: la shell apre la scheda dei commenti.
  const stopBus = ctx.bus.on("comment:new", () => ctx.shell.showPanel(DX_SIDE_PANELS.comments));

  return () => {
    disposed = true;
    cancelTimer?.();
    cancelTimer = null;
    if (openThread && officePopNow() === openThread.el) officePopOff();
    openThread = null;
    stopBus();
    stopDoc();
    stopState();
    for (const off of offered) off();
    shown.clear();
  };
}
