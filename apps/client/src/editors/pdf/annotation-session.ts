// Sessione delle annotazioni di un PDF sulla `DocumentSessionCollection` della shell (T17).
// Collega `AnnotationStore` al file `<pdf>.fubann` condiviso fra più fogli (o con la lavagna):
// - una modifica arrivata da un altro foglio chiama `store.sync(text)` senza toccare l'annulla locale;
// - se il file `.fubann` non esiste ancora, al primo gesto lo crea con `createFile` (`pdf.annotate`
//   con azione `apply`, senza `applyIntent`), poi trattiene il documento e salva il gesto;
// - i gesti fatti intanto lo aspettano in fila, anche a scheda chiusa: per chi porta via la pagina
//   sono un campo aperto (`open-fields.ts`), e uno che non entra nel file si dice;
// - se il file se ne va (tolto, cestinato, rinominato) la pagina si svuota, e il gesto dopo
//   ne fa nascere uno nuovo: da sé non rinasce;
// - senza `annotationHost` (prove, shell senza sessioni) lo store resta in sola lettura (`writable() === false`).
import { isDocumentDeletedDuringRead, type DocumentSessionCollection } from "../../state/document-session";
import type { PdfFacts } from "../spatial/pdf/pages";
import { isErrorKind } from "../../host/errors";
import { notify } from "../../ui/notify";
import { t } from "../../i18n/strings";
import { heldReason } from "../../state/document-session-held";
import { declareField } from "../../state/open-fields";
import type { Teardown } from "../../ui/lifetime";
import {
  createAnnotationStore,
  type AnnotationStore,
  type PdfMark,
  type PdfMarkChange,
  type PdfMarkDraft,
} from "./annotations";

export type PdfAnnotationHost = Pick<
  DocumentSessionCollection,
  "retain" | "readForSurface" | "attachSurface" | "acceptSurfaceChange" | "flush" | "text" | "vaultFor"
>;

export interface AnnotationSessionOptions {
  readonly pdfId: string;
  readonly fubannId?: string;
  readonly host?: PdfAnnotationHost;
  readonly pageSize?: (page: number) => readonly [number, number];
  readonly pdfFacts?: () => PdfFacts | null;
  /// Crea il file `.fubann` nel vault del gesto (`api.invokeCommand("pdf.annotate", { pdf }, "apply", vault)` senza `applyIntent`).
  readonly createFile?: (pdfId: string, vault?: string) => Promise<void>;
  /// Testo iniziale già letto (se presente, evita una lettura prima di `open`).
  readonly initialSource?: string | null;
}

export interface PdfAnnotationSession {
  readonly fubannId: string;
  readonly store: AnnotationStore;
  /// Se il `.fubann` c'è: lo store da solo non lo dice, senza file ha un foglio vuoto.
  exists(): boolean;
  open(): Promise<void>;
  add(page: number, draft: PdfMarkDraft): Promise<PdfMark | null>;
  del(page: number, ids: ReadonlySet<string>): Promise<boolean>;
  /// Toglie i segni di più pagine in un passo d'annulla solo.
  erase(doomed: ReadonlyMap<number, ReadonlySet<string>>): Promise<boolean>;
  set(page: number, changes: readonly PdfMarkChange[]): Promise<boolean>;
  swap(page: number, ids: ReadonlySet<string>, drafts: readonly PdfMarkDraft[]): Promise<PdfMark[]>;
  retract(page: number, id: string): Promise<boolean>;
  /// Finisce un segno appena posato, nello stesso passo d'annulla.
  complete(page: number, id: string, patch: PdfMarkChange["patch"]): Promise<boolean>;
  undo(): Promise<boolean>;
  redo(): Promise<boolean>;
  /// Se `undo` e `redo` hanno qualcosa da fare, contando i gesti che aspettano
  /// il file. I pulsanti leggono questi, non quelli dello store.
  canUndo(): boolean;
  canRedo(): boolean;
  /// La fila dei gesti in attesa è cambiata; ciò che entra nel file lo dice lo store.
  onHistory(listener: () => void): () => void;
  flush(): Promise<void>;
  /// Nessun gesto nuovo. Quelli che aspettano il file ci finiscono lo stesso, e
  /// la sessione si stacca dopo di loro.
  dispose(): void;
}

const EMPTY_PLACEHOLDER = (pdfId: string): string => {
  // Come lo scrive il vault: un link percent-codificato, dentro un attributo XML.
  const name = encodeURI(pdfId.slice(pdfId.lastIndexOf("/") + 1)).replace(/[#?]/g, encodeURIComponent).replace(/&/g, "&amp;");
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" fub:annotates="${name}"></svg>\n`;
};

let surfaceSeq = 0;

export function createAnnotationSession(options: AnnotationSessionOptions): PdfAnnotationSession {
  const fubannId = options.fubannId ?? `${options.pdfId}.fubann`;
  const host = options.host;
  const surfaceId = `pdf-ann-${++surfaceSeq}`;
  let disposed = false;
  let hasFile = options.initialSource !== null && options.initialSource !== undefined;
  let releaseRetain: (() => void) | null = null;
  let detachSurface: (() => void) | null = null;
  /// La sottoscrizione in corso, che `detachSurface` scioglie.
  let link: object | null = null;
  /// Staccata dalla sessione del documento: dopo `dispose`, e dopo l'ultimo gesto.
  let ended = false;
  /// Il file che sta nascendo: `null` se è nato, altrimenti la ragione, già detta.
  let birth: Promise<string | null> | null = null;
  /// I gesti che lo aspettano, ciascuno con lo stesso esito.
  const waiting = new Set<Promise<string | null>>();
  let undeclare: Teardown | null = null;
  /// Perché la sessione del documento ha rifiutato l'ultima modifica.
  let refused: string | null = null;
  /// L'ultima modifica non aveva una sessione: il file è andato via, ha un altro
  /// nome, o lo si sta cestinando adesso.
  let gone = false;
  /// Il vault di questo PDF: in un altro, lo stesso percorso è un altro PDF.
  const home = host?.vaultFor(fubannId);
  /// I passi che `undo` e `redo` troveranno quando il file sarà nato. Chi
  /// aspetta parte sempre da pile vuote: il file non c'era.
  const ahead = { undo: 0, redo: 0 };
  const historyListeners = new Set<() => void>();

  const store = createAnnotationStore({
    source: options.initialSource ?? EMPTY_PLACEHOLDER(options.pdfId),
    fubannId,
    pdfId: options.pdfId,
    pageSize: options.pageSize,
    pdfFacts: options.pdfFacts,
    writable: Boolean(host),
    onCommit(commit) {
      if (!host || ended || !hasFile) return {};
      const result = host.acceptSurfaceChange(fubannId, surfaceId, {
        text: commit.text,
        operation: commit.operation,
      });
      if (result.kind === "accepted") return null;
      // Il segno non è nel documento: la pagina torna a ciò che c'è davvero.
      if (result.kind === "realigned") {
        refused = lose(t("pdf.ann.lost_file"));
        return { text: result.text };
      }
      gone = true;
      return {};
    },
  });

  /// Dice che dei segni non sono entrati nel file, e perché.
  function lose(reason: string): string {
    notify(t("pdf.ann.lost", { doc: options.pdfId.slice(options.pdfId.lastIndexOf("/") + 1), reason }), "guasto");
    return reason;
  }

  function attach(): void {
    if (!host || ended || detachSurface) return;
    releaseRetain ??= host.retain(fubannId);
    // Una sessione di prima, staccata tardi, non parla per quella di adesso.
    const mine = {};
    link = mine;
    detachSurface = host.attachSurface(fubannId, {
      id: surfaceId,
      fixedName: true,
      closed() {
        if (link === mine) unlink();
      },
      sync(update) {
        if (link !== mine) return;
        const text = typeof update === "string" ? update : "text" in update ? update.text : null;
        if (text === null) return;
        hasFile = true;
        store.sync(text);
      },
    });
  }

  function detach(): void {
    link = null;
    detachSurface?.();
    detachSurface = null;
  }

  /// Il file non c'è più, o non con questo nome: la pagina resta senza segni,
  /// come un PDF mai annotato, e il prossimo gesto ricomincia.
  function unlink(): void {
    detach();
    hasFile = false;
    store.restart(EMPTY_PLACEHOLDER(options.pdfId));
  }

  function historyChanged(): void {
    for (const listener of [...historyListeners]) listener();
  }

  function end(): void {
    ended = true;
    detach();
    releaseRetain?.();
    releaseRetain = null;
  }

  /// Il file c'è. Il testo è quello della sessione adesso: fra la lettura e qui
  /// un altro foglio può averci già scritto.
  function adopt(read: string): void {
    hasFile = true;
    attach();
    store.sync(host!.text(fubannId) ?? read);
  }

  async function open(): Promise<void> {
    if (!host || disposed || birth || host.vaultFor(fubannId) !== home) return;
    if (detachSurface) {
      if (host.text(fubannId) !== undefined) return;
      unlink();
    }
    releaseRetain ??= host.retain(fubannId);
    try {
      const read = await host.readForSurface(fubannId);
      if (disposed) return;
      if (read && typeof read.text === "string") adopt(read.text);
    } catch (error) {
      // Senza il file `.fubann` non c'è niente da dire: nascerà al primo gesto.
      // Un file che c'è e non si legge sì, o il PDF sembra mai annotato.
      if (!detachSurface) hasFile = false;
      if (disposed || host.vaultFor(fubannId) !== home || isErrorKind(error, "not_found") || isDocumentDeletedDuringRead(error)) return;
      notify(t("pdf.ann.unread", { doc: options.pdfId.slice(options.pdfId.lastIndexOf("/") + 1), reason: heldReason(error) }), "guasto");
    }
  }

  async function bear(from: PdfAnnotationHost): Promise<string | null> {
    const moved = (): boolean => from.vaultFor(fubannId) !== home;
    try {
      if (!options.createFile) return lose(t("pdf.ann.lost_file"));
      await options.createFile(options.pdfId, home);
      if (moved()) return lose(t("pdf.ann.lost_vault"));
      const read = await from.readForSurface(fubannId);
      if (moved()) return lose(t("pdf.ann.lost_vault"));
      adopt(read.text);
      if (store.writable()) return null;
      return lose(t(store.isLocked() ? "pdf.ann.lost_locked" : "pdf.ann.lost_file"));
    } catch (error) {
      // Cestinato mentre lo si rileggeva: l'errore è per chi programma.
      return lose(isDocumentDeletedDuringRead(error) ? t("pdf.ann.lost_gone") : heldReason(error));
    }
  }

  /// Per chi porta via la pagina i gesti in attesa sono un campo aperto: il
  /// documento in cui scrivono non c'è ancora, e una bozza non ce l'hanno.
  function declareWaiting(): Teardown {
    return declareField({
      name: () => options.pdfId.slice(options.pdfId.lastIndexOf("/") + 1),
      // Le scritture partite vanno avanti anche a scheda chiusa.
      at: () => null,
      holds: () => waiting.size > 0,
      text: () => null,
      mark: () => [...waiting].pop() ?? null,
      explained: () => true,
      async commit() {
        const reason = (await Promise.all(waiting)).find((outcome) => outcome !== null);
        if (reason) throw new Error(reason);
      },
    });
  }

  /// Mette un gesto in fila dietro la nascita del file; `step` è ciò che fa
  /// alle pile dell'annulla.
  async function queue<T>(born: Promise<string | null>, step: "add" | "undo" | "redo", run: () => T): Promise<T | null> {
    let made: T | null = null;
    const landing = born.then((reason) => {
      // Da qui le pile sono quelle dello store, e chi arriva non aspetta più:
      // i gesti in fila entrano tutti in questo giro, nell'ordine.
      birth = null;
      ahead.undo = 0;
      ahead.redo = 0;
      if (reason !== null) return reason;
      refused = null;
      made = run();
      return refused;
    }).catch((error: unknown) => lose(heldReason(error)));
    if (step === "add") {
      ahead.undo++;
      ahead.redo = 0;
    } else {
      const other = step === "undo" ? "redo" : "undo";
      if (ahead[step] > 0) {
        ahead[step]--;
        ahead[other]++;
      }
    }
    waiting.add(landing);
    undeclare ??= declareWaiting();
    historyChanged();
    await landing;
    waiting.delete(landing);
    if (waiting.size === 0) {
      undeclare?.();
      undeclare = null;
      if (disposed) end();
      historyChanged();
    }
    return made;
  }

  /// Un cambio di ciò che è già nel file: falso senza file, e se la sessione lo
  /// rifiuta, così chi ne tiene il testo non lo butta. Senza sessione la pagina
  /// resta com'è: un cestino riuscito la svuota da sé (`closed`), uno fallito
  /// ritrova i segni e i loro passi d'annulla.
  async function change(gesture: () => boolean, step: "add" | "undo" | "redo" = "add"): Promise<boolean> {
    if (ended) return false;
    const run = (): boolean => {
      gone = false;
      const done = gesture();
      if (gone) refused = lose(t("pdf.ann.lost_file"));
      return done;
    };
    if (birth && (hasFile || step !== "add")) return (await queue(birth, step, run)) ?? false;
    return hasFile && run();
  }

  /// Esegue un gesto che scrive segni nuovi, dopo la nascita del file se non c'è.
  /// `null`: non è entrato, e lo si è detto; `undefined`: non c'era niente da scrivere.
  async function write<T>(gesture: () => T | null | undefined): Promise<T | null> {
    if (!host || disposed) return null;
    const run = (): T | null | undefined => {
      refused = null;
      gone = false;
      const made = gesture();
      if (gone) return null;
      if (made === null) refused ??= lose(t("pdf.ann.lost_file"));
      return refused === null ? made : null;
    };
    let unlinked = false;
    if (hasFile && !birth) {
      attach();
      const made = run();
      if (!gone) return made ?? null;
      // Il file se n'è andato senza che lo si sapesse: il segno rinasce con lui.
      unlink();
      unlinked = true;
    }
    birth ??= bear(host);
    const made = await queue(birth, "add", () => {
      const made = run();
      if (gone) refused = lose(t("pdf.ann.lost_file"));
      return made;
    });
    // Non è rinato, ma forse non se n'era andato (un cestino che non riesce): la
    // lettura ne aspetta l'esito, e se il file c'è i segni tornano.
    if (unlinked && !hasFile) void open();
    return made ?? null;
  }

  return {
    fubannId,
    store,
    exists: () => hasFile,
    open,

    async add(page, draft) {
      // Bloccato: niente gesto, e soprattutto nessun `.fubann` creato. Ci si
      // arriva solo se il blocco cade a metà del segno: lo si dice.
      if (store.isLocked()) {
        lose(t("pdf.ann.lost_locked"));
        return null;
      }
      return write(() => {
        // Un foglietto ancora vuoto se ne va con la sua vista, come chiudendolo.
        if (disposed && draft.k === "note" && !draft.text?.trim()) return undefined;
        return store.add(page, draft);
      });
    },

    async del(page, ids) {
      return change(() => store.del(page, ids));
    },

    async erase(doomed) {
      return change(() => store.erase(doomed));
    },

    async set(page, changes) {
      return change(() => store.set(page, changes));
    },

    async swap(page, ids, drafts) {
      if (store.isLocked() || (!hasFile && drafts.length === 0)) return [];
      return (await write(() => store.swap(page, ids, drafts))) ?? [];
    },

    async retract(page, id) {
      return change(() => store.retract(page, id));
    },

    async complete(page, id, patch) {
      return change(() => store.complete(page, id, patch));
    },

    async undo() {
      return change(() => store.undo(), "undo");
    },

    async redo() {
      return change(() => store.redo(), "redo");
    },

    canUndo: () => (birth ? ahead.undo > 0 : store.canUndo()),
    canRedo: () => (birth ? ahead.redo > 0 : store.canRedo()),
    onHistory(listener) {
      historyListeners.add(listener);
      return () => historyListeners.delete(listener);
    },

    async flush() {
      if (!host || !hasFile || disposed) return;
      await host.flush(fubannId);
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      if (waiting.size === 0) end();
    },
  };
}
