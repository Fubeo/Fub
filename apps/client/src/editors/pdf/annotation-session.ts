// Sessione delle annotazioni di un PDF sulla `DocumentSessionCollection` della shell (T17).
// Collega `AnnotationStore` al file `<pdf>.fubann` condiviso fra più fogli (o con la lavagna):
// - una modifica arrivata da un altro foglio chiama `store.sync(text)` senza toccare l'annulla locale;
// - se il file `.fubann` non esiste ancora, al primo gesto lo crea con `createFile` (`pdf.annotate`
//   con azione `apply`, senza `applyIntent`), poi trattiene il documento e salva il gesto;
// - senza `annotationHost` (prove, shell senza sessioni) lo store resta in sola lettura (`writable() === false`).
import type { DocumentSessionCollection } from "../../state/document-session";
import type { PdfFacts } from "../spatial/pdf/pages";
import { notify } from "../../ui/notify";
import { errorText } from "../../host/errors";
import {
  createAnnotationStore,
  type AnnotationStore,
  type PdfMark,
  type PdfMarkChange,
  type PdfMarkDraft,
} from "./annotations";

export type PdfAnnotationHost = Pick<
  DocumentSessionCollection,
  "retain" | "readForSurface" | "attachSurface" | "acceptSurfaceChange" | "flush"
>;

export interface AnnotationSessionOptions {
  readonly pdfId: string;
  readonly fubannId?: string;
  readonly host?: PdfAnnotationHost;
  readonly pageSize?: (page: number) => readonly [number, number];
  readonly pdfFacts?: PdfFacts;
  /// Crea il file `.fubann` (es. `api.invokeCommand("pdf.annotate", { pdf }, "apply")` senza `applyIntent`).
  readonly createFile?: (pdfId: string) => Promise<void>;
  /// Testo iniziale già letto (se presente, evita una lettura prima di `open`).
  readonly initialSource?: string | null;
}

export interface PdfAnnotationSession {
  readonly fubannId: string;
  readonly store: AnnotationStore;
  open(): Promise<void>;
  add(page: number, draft: PdfMarkDraft): Promise<PdfMark | null>;
  del(page: number, ids: ReadonlySet<string>): Promise<boolean>;
  set(page: number, changes: readonly PdfMarkChange[]): Promise<boolean>;
  swap(page: number, ids: ReadonlySet<string>, drafts: readonly PdfMarkDraft[]): Promise<PdfMark[]>;
  retract(page: number, id: string): Promise<boolean>;
  /// Finisce un segno appena posato, nello stesso passo d'annulla.
  complete(page: number, id: string, patch: PdfMarkChange["patch"]): Promise<boolean>;
  undo(): Promise<boolean>;
  redo(): Promise<boolean>;
  flush(): Promise<void>;
  dispose(): void;
}

const EMPTY_PLACEHOLDER = (pdfId: string): string => {
  const name = pdfId.slice(pdfId.lastIndexOf("/") + 1);
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" fub:annotates="${encodeURI(name)}"></svg>\n`;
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
  let ensuring: Promise<boolean> | null = null;

  const store = createAnnotationStore({
    source: options.initialSource ?? EMPTY_PLACEHOLDER(options.pdfId),
    fubannId,
    pdfId: options.pdfId,
    pageSize: options.pageSize,
    pdfFacts: options.pdfFacts,
    writable: Boolean(host),
    onCommit(commit) {
      if (!host || disposed || !hasFile) return;
      host.acceptSurfaceChange(fubannId, surfaceId, {
        text: commit.text,
        operation: commit.operation,
      });
    },
  });

  function attach(): void {
    if (!host || disposed || detachSurface) return;
    releaseRetain ??= host.retain(fubannId);
    detachSurface = host.attachSurface(fubannId, {
      id: surfaceId,
      sync(update) {
        if (disposed) return;
        const text = typeof update === "string" ? update : "text" in update ? update.text : null;
        if (text === null) return;
        hasFile = true;
        store.sync(text);
      },
    });
  }

  async function open(): Promise<void> {
    if (!host || disposed) return;
    releaseRetain ??= host.retain(fubannId);
    try {
      const read = await host.readForSurface(fubannId);
      if (disposed) return;
      if (read && typeof read.text === "string") {
        hasFile = true;
        store.sync(read.text);
        attach();
      }
    } catch {
      // Il file `.fubann` non esiste ancora: nascerà al primo gesto.
      hasFile = false;
    }
  }

  async function ensureFile(): Promise<boolean> {
    if (!host || disposed) return false;
    if (hasFile) {
      attach();
      return true;
    }
    if (ensuring) return ensuring;
    ensuring = (async () => {
      if (!options.createFile) return false;
      try {
        await options.createFile(options.pdfId);
        if (disposed) return false;
        releaseRetain ??= host.retain(fubannId);
        const read = await host.readForSurface(fubannId);
        if (disposed) return false;
        if (read && typeof read.text === "string") {
          hasFile = true;
          store.sync(read.text);
          attach();
          return true;
        }
        return false;
      } catch (error) {
        notify(errorText(error), "guasto");
        return false;
      } finally {
        ensuring = null;
      }
    })();
    return ensuring;
  }

  return {
    fubannId,
    store,
    open,

    async add(page, draft) {
      // Bloccato: niente gesto, e soprattutto nessun `.fubann` creato.
      if (store.isLocked() || !(await ensureFile())) return null;
      return store.add(page, draft);
    },

    async del(page, ids) {
      if (!hasFile) return false;
      return store.del(page, ids);
    },

    async set(page, changes) {
      if (!hasFile) return false;
      return store.set(page, changes);
    },

    async swap(page, ids, drafts) {
      if (store.isLocked() || !(await ensureFile())) return [];
      return store.swap(page, ids, drafts);
    },

    async retract(page, id) {
      if (!hasFile) return false;
      return store.retract(page, id);
    },

    async complete(page, id, patch) {
      if (!hasFile) return false;
      return store.complete(page, id, patch);
    },

    async undo() {
      if (!hasFile) return false;
      return store.undo();
    },

    async redo() {
      if (!hasFile) return false;
      return store.redo();
    },

    async flush() {
      if (!host || !hasFile || disposed) return;
      await host.flush(fubannId);
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      detachSurface?.();
      detachSurface = null;
      releaseRetain?.();
      releaseRetain = null;
    },
  };
}
