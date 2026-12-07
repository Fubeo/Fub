// Client della finestra verso il worker del motore documenti (Piano 7 T17).
// Garantisce coda ordinata per documento, scarto delle risposte vecchie per
// sequenza, segnalazione e riavvio pulito su crash del worker e smontaggio
// senza ascoltatori residui.

import type {
  DocDisplayList,
  DocFontNeed,
  DocHitResult,
  DocCaretRect,
  DocOpenOptions,
  DocSelection,
  DocWorkerError,
  DocWorkerPort,
  DocWorkerReply,
  DocWorkerRequest,
  DocWorkerResult,
} from "./protocol";

export class DocWorkerCallError extends Error {
  readonly code: DocWorkerError["code"];
  constructor(error: DocWorkerError) {
    super(error.message);
    this.name = "DocWorkerCallError";
    this.code = error.code;
  }
}

export interface DocWorkerClientOptions {
  readonly preparingAfterMs?: number;
  readonly onPreparing?: (preparing: boolean) => void;
  readonly onCrash?: (error: Error) => void;
}

export interface DocWorkerClient {
  open(bytes: Uint8Array, options?: DocOpenOptions): Promise<{ readonly docId: number; readonly pageCount: number; readonly textLength: number }>;
  addFont(family: string, bold: boolean, italic: boolean, bytes: Uint8Array): Promise<boolean>;
  cmd(
    docId: number,
    paneId: string,
    selection: DocSelection,
    command: string,
    args?: unknown,
  ): Promise<{ readonly pageCount: number; readonly selection: DocSelection; readonly dirtyPages: readonly number[] }>;
  display(docId: number, page: number): Promise<DocDisplayList>;
  hit(docId: number, page: number, x: number, y: number): Promise<DocHitResult>;
  caret(docId: number, pos: number): Promise<DocCaretRect>;
  serialize(docId: number): Promise<{ readonly bytes: Uint8Array; readonly elapsedMs: number }>;
  fontsNeeded(docId: number): Promise<readonly DocFontNeed[]>;
  close(docId: number): Promise<boolean>;
  readonly generation: () => number;
  dispose(): void;
}

interface PendingCall {
  readonly resolve: (result: DocWorkerResult) => void;
  readonly reject: (error: Error) => void;
}

export function createDocWorkerClient(
  createPort: () => DocWorkerPort,
  options: DocWorkerClientOptions = {},
): DocWorkerClient {
  let port: DocWorkerPort | null = null;
  let offMessage: (() => void) | null = null;
  let offError: (() => void) | null = null;
  let disposed = false;
  let nextId = 1;
  let seq = 0;
  let gen = 0;
  const pending = new Map<number, PendingCall>();
  const docQueues = new Map<number, Promise<unknown>>();
  const preparingAfterMs = options.preparingAfterMs ?? 150;

  const detachPort = () => {
    offMessage?.();
    offMessage = null;
    offError?.();
    offError = null;
    port?.terminate();
    port = null;
  };

  const failAllPending = (error: Error) => {
    for (const [id, entry] of pending) {
      pending.delete(id);
      entry.reject(error);
    }
    docQueues.clear();
  };

  const ensurePort = (): DocWorkerPort => {
    if (disposed) {
      throw new DocWorkerCallError({ code: "closed", message: "worker client is disposed" });
    }
    if (port) return port;
    gen += 1;
    const p = createPort();
    port = p;
    offMessage = p.onMessage((reply: DocWorkerReply) => {
      if (disposed) return;
      const entry = pending.get(reply.id);
      if (!entry) return;
      pending.delete(reply.id);
      if (reply.ok) entry.resolve(reply.result);
      else entry.reject(new DocWorkerCallError(reply.error));
    });
    offError = p.onError((err: Error) => {
      if (disposed) return;
      detachPort();
      failAllPending(new DocWorkerCallError({ code: "wasm_trap", message: err.message }));
      options.onCrash?.(err);
    });
    return p;
  };

  const sendRaw = <T extends DocWorkerResult["type"]>(
    request: DocWorkerRequest,
    expectedType: T,
    transfer?: Transferable[],
  ): Promise<Extract<DocWorkerResult, { readonly type: T }>> => {
    if (disposed) {
      return Promise.reject(new DocWorkerCallError({ code: "closed", message: "worker client is disposed" }));
    }
    const isColdStart = port === null;
    const p = ensurePort();
    const id = nextId++;
    const callSeq = ++seq;
    let prepTimer: ReturnType<typeof setTimeout> | null = null;
    let prepShown = false;

    if (isColdStart && options.onPreparing) {
      prepTimer = setTimeout(() => {
        if (!disposed && pending.has(id)) {
          prepShown = true;
          options.onPreparing?.(true);
        }
      }, preparingAfterMs);
    }

    return new Promise((resolve, reject) => {
      const clearPrep = () => {
        if (prepTimer !== null) {
          clearTimeout(prepTimer);
          prepTimer = null;
        }
        if (prepShown) {
          prepShown = false;
          options.onPreparing?.(false);
        }
      };

      pending.set(id, {
        resolve: (result) => {
          clearPrep();
          if (result.type !== expectedType) {
            reject(new DocWorkerCallError({ code: "internal", message: `unexpected reply ${result.type}` }));
            return;
          }
          resolve(result as Extract<DocWorkerResult, { readonly type: T }>);
        },
        reject: (err) => {
          clearPrep();
          reject(err);
        },
      });
      p.post({ id, seq: callSeq, request }, transfer);
    });
  };

  const enqueueForDoc = <T>(docId: number, work: () => Promise<T>): Promise<T> => {
    const prev = docQueues.get(docId) ?? Promise.resolve();
    const next = prev.then(work);
    const tail = next.then(
      () => {
        if (docQueues.get(docId) === tail) docQueues.delete(docId);
      },
      () => {
        if (docQueues.get(docId) === tail) docQueues.delete(docId);
      },
    );
    docQueues.set(docId, tail);
    return next;
  };

  return {
    async open(bytes, openOpts = {}) {
      const r = await sendRaw({ type: "open", bytes, options: openOpts }, "open");
      return { docId: r.docId, pageCount: r.pageCount, textLength: r.textLength };
    },
    async addFont(family, bold, italic, bytes) {
      const r = await sendRaw({ type: "addFont", family, bold, italic, bytes }, "addFont");
      return r.accepted;
    },
    cmd(docId, paneId, selection, command, args) {
      return enqueueForDoc(docId, async () => {
        const r = await sendRaw({ type: "cmd", docId, paneId, selection, command, args }, "cmd");
        return { pageCount: r.pageCount, selection: r.selection, dirtyPages: r.dirtyPages };
      });
    },
    display(docId, page) {
      return enqueueForDoc(docId, async () => {
        const r = await sendRaw({ type: "display", docId, page }, "display");
        return r.list;
      });
    },
    hit(docId, page, x, y) {
      return enqueueForDoc(docId, async () => {
        const r = await sendRaw({ type: "hit", docId, page, x, y }, "hit");
        return r.hit;
      });
    },
    caret(docId, pos) {
      return enqueueForDoc(docId, async () => {
        const r = await sendRaw({ type: "caret", docId, pos }, "caret");
        return r.rect;
      });
    },
    serialize(docId) {
      return enqueueForDoc(docId, async () => {
        const r = await sendRaw({ type: "serialize", docId }, "serialize");
        return { bytes: r.bytes, elapsedMs: r.elapsedMs };
      });
    },
    fontsNeeded(docId) {
      return enqueueForDoc(docId, async () => {
        const r = await sendRaw({ type: "fontsNeeded", docId }, "fontsNeeded");
        return r.fonts;
      });
    },
    close(docId) {
      return enqueueForDoc(docId, async () => {
        const r = await sendRaw({ type: "close", docId }, "close");
        return r.closed;
      });
    },
    generation: () => gen,
    dispose() {
      if (disposed) return;
      disposed = true;
      detachPort();
      failAllPending(new DocWorkerCallError({ code: "closed", message: "worker client is disposed" }));
    },
  };
}
