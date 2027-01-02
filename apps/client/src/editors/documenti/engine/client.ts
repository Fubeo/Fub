// Il client della finestra verso il worker del motore dei documenti (piano
// dell'editor Word, T17). Tiene una coda ordinata per documento, dice
// «sto preparando» quando il primo avvio del modulo tarda, e quando il worker
// cade (una trappola del WebAssembly, la memoria finita) lo segnala con un
// evento tipato e alla chiamata dopo ne fa partire uno nuovo: riaprire i
// documenti tocca alla sessione. Una risposta che arriva dopo lo smontaggio,
// o da un worker già sostituito, non tocca niente; dopo `dispose` non resta
// nessun ascoltatore.
//
// Gli id dei documenti sono del client, non del ponte: un worker nuovo
// ricomincia a contare i suoi handle da 1, e una chiamata rimasta in coda per
// un documento del worker caduto finirebbe su un altro documento. Qui quella
// chiamata risponde `trap` senza arrivare al worker.

import type {
  DocCaret,
  DocCheckedList,
  DocCommandState,
  DocDrawing,
  DocFontNeed,
  DocFound,
  DocObject,
  DocObjectsAsk,
  DocRect,
  DocOpenOptions,
  DocPageSize,
  DocPos,
  DocProofPara,
  DocProofRange,
  DocProofRect,
  DocSelection,
  DocStory,
  DocWorkerError,
  DocWorkerPort,
  DocWorkerReply,
  DocWorkerRequest,
  DocWorkerResult,
} from "./protocol";
import type { PageDisplay } from "./display";

export class DocWorkerCallError extends Error {
  override readonly name = "DocWorkerCallError";
  readonly code: DocWorkerError["code"];
  constructor(error: DocWorkerError) {
    super(error.message);
    this.code = error.code;
  }
}

/** Il comando è arrivato al suo turno e non c'era niente da fare: chi lo ha mandato non dice niente. */
export class DocCommandSkipped extends DocWorkerCallError {
  constructor(message: string) {
    super({ code: "disabled", message });
  }
}
export const skipped = (error: unknown): boolean => error instanceof DocCommandSkipped;

/**
 * Il comando non è partito perché il posto che aveva non c'è più: le celle
 * scelte (`cells`), o la casella, la nota o l'intestazione del cursore
 * (`story`). Lo dice già la superficie, una volta: chi lo ha mandato non
 * aggiunge il suo guasto.
 */
export type LostPlace = "cells" | "story";
export const placeLost = (error: unknown): LostPlace | null =>
  error instanceof DocWorkerCallError && (error.code === "cells" || error.code === "story") ? error.code : null;

/** Perché il worker è caduto: una trappola del modulo o un errore del worker stesso. */
export interface DocWorkerCrash {
  readonly reason: "trap" | "worker";
  readonly message: string;
}

export interface DocWorkerClientOptions {
  /** Dopo quanti millisecondi il primo avvio del modulo si dice (predefinito 150). */
  readonly preparingAfterMs?: number;
  readonly onPreparing?: (preparing: boolean) => void;
  readonly onCrash?: (crash: DocWorkerCrash) => void;
}

export interface DocCommandOutcome {
  readonly result: unknown;
  readonly pageCount: number;
  readonly dirtyPages: readonly number[];
  /** Le liste seguite che `dirtyPages` ha guardato; senza, le pagine non sono cambiate. */
  readonly checked?: readonly DocCheckedList[];
  readonly selection: DocSelection;
  readonly caret: DocCaret | null;
  /** I rettangoli che la selezione colora, in punti; vuoti per un cursore. */
  readonly rects: readonly DocRect[];
  /** Gli altri oggetti che restano scelti insieme a quello della selezione. */
  readonly also: readonly DocPos[];
  readonly revision: number;
  /** L'impronta delle misure delle pagine: cambia con loro. */
  readonly geometry: string;
  /** Da dove è partito, se un altro riquadro aveva spostato il posto di chi lo manda. */
  readonly from?: DocSelection;
}

/** Ciò che accompagna un comando sugli oggetti. */
export interface DocCommandExtra {
  /** Il riquadro che lo manda: il motore tiene per ognuno le celle scelte e i passi di annullamento dei tasti. */
  readonly pane?: string;
  /** Gli altri oggetti scelti nel riquadro insieme a quello della selezione. */
  readonly also?: readonly DocPos[];
  /** Nello stesso passo di annullamento del comando prima. */
  readonly join?: boolean;
  /** La pagina su cui il riquadro scrive nell'intestazione o nel piè di pagina. */
  readonly page?: number;
  /** Dopo il comando la selezione torna quella di prima. */
  readonly stay?: boolean;
}

/** Gli oggetti chiesti, e la revisione del documento in cui stanno così. */
export interface DocObjects {
  readonly objects: readonly (DocObject | null)[];
  readonly revision: number;
}

/** Il cursore e la selezione del documento, coi rettangoli che colora. */
export interface DocCaretState {
  readonly caret: DocCaret | null;
  readonly rects: readonly DocRect[];
  readonly selection: DocSelection;
}

export interface DocRelayout {
  readonly pageCount: number;
  readonly dirtyPages: readonly number[];
  readonly revision: number;
}

export interface DocProofText {
  readonly paras: readonly DocProofPara[];
  readonly revision: number;
}

export interface DocProofRects {
  readonly rects: readonly (readonly DocProofRect[])[];
  readonly revision: number;
}

export interface DocDisplayOptions {
  /** Solo questa fascia della pagina, in punti (`paint/bands.ts`). */
  readonly band?: readonly [number, number] | null;
  /** Predefinito sì. */
  readonly watch?: boolean;
}

export interface DocPageList {
  readonly page: number;
  readonly revision: number;
  readonly list: PageDisplay;
}

export interface DocWorkerClient {
  open(bytes: Uint8Array, options?: DocOpenOptions): Promise<{ readonly docId: number; readonly pageCount: number }>;
  /** Un carattere per tutti i documenti: quante facce ha aggiunto. */
  addFont(bytes: Uint8Array): Promise<number>;
  /** Un comando del motore, con la selezione del riquadro che lo manda (o `null`). */
  cmd(docId: number, selection: DocSelection | null, command: string, params?: unknown, extra?: DocCommandExtra): Promise<DocCommandOutcome>;
  /** Gli oggetti di una pagina, sotto un punto o a certe posizioni. */
  objects(docId: number, ask: DocObjectsAsk): Promise<DocObjects>;
  /** Mette un disegno di Fub alla selezione, o ne cambia uno; il suo posto è in `result.pos`. */
  setDrawing(docId: number, selection: DocSelection | null, drawing: DocDrawing): Promise<DocCommandOutcome>;
  /** La lista di una pagina; con `watch` a `false` i comandi dopo non dicono se è cambiata. */
  display(docId: number, page: number, options?: DocDisplayOptions): Promise<DocPageList>;
  pageSize(docId: number, page: number): Promise<DocPageSize>;
  /**
   * La posizione di un punto: nel testo che si vede lì (il corpo, una casella, una nota), o con `header`
   * nell'intestazione o nel piè di pagina. Con `story` la lettera più vicina di quella storia soltanto.
   */
  hit(docId: number, page: number, x: number, y: number, header?: boolean, story?: DocStory): Promise<DocPos | null>;
  /** La lettera del testo della pagina che si vede in quel punto; `null` se lì non ce n'è. */
  seen(docId: number, page: number, x: number, y: number): Promise<DocPos | null>;
  /** Il cursore e i rettangoli di una selezione (quella del documento con `null`); `page` e `pane` come nei comandi. */
  caret(docId: number, selection?: DocSelection | null, page?: number, pane?: string): Promise<DocCaretState>;
  /** Lo stato dei comandi `ids` alla selezione del riquadro (o a quella del documento, con `null`). */
  state(docId: number, selection: DocSelection | null, ids: readonly string[]): Promise<DocCommandState>;
  /** Il testo di una selezione, senza toccare gli appunti; `null` se è vuota o troppo lunga. */
  selectedText(docId: number, selection: DocSelection): Promise<string | null>;
  /** Quante parole ha una selezione, o tutto il documento con `null`; non tocca né la selezione né le celle scelte. */
  countWords(docId: number, selection: DocSelection | null): Promise<number>;
  /** I paragrafi del corpo sulla pagina, per il correttore, con la revisione che descrivono. */
  proofText(docId: number, page: number): Promise<DocProofText>;
  /** I rettangoli dei pezzi sulla pagina, uno elenco per pezzo (vuoto se il pezzo non c'è più). */
  proofRects(docId: number, page: number, ranges: readonly DocProofRange[]): Promise<DocProofRects>;
  /** Dove sta `text`, con i rettangoli dei risultati e il primo da `from` in poi. */
  find(docId: number, text: string, from: DocPos | null): Promise<DocFound>;
  serialize(docId: number): Promise<{ readonly bytes: Uint8Array; readonly elapsedMs: number }>;
  fontsNeeded(docId: number): Promise<readonly DocFontNeed[]>;
  /** Rifà l'impaginazione dopo `addFont`: le pagine, quelle cambiate e la revisione nuova. */
  relayout(docId: number): Promise<DocRelayout>;
  /**
   * I byte della faccia `faceId` di una lista data dal worker `generation`
   * (`generation()` quando la lista è arrivata). Le facce sono del worker che
   * le ha nominate: se è caduto, risponde `trap` senza chiederle al nuovo.
   */
  face(faceId: number, generation: number): Promise<Uint8Array>;
  /**
   * I byte dell'immagine `key` che una lista nomina (`DisplayImage.m`), anche
   * una inserita e non ancora salvata; `null` se il documento non l'ha.
   */
  media(docId: number, key: string): Promise<Uint8Array | null>;
  close(docId: number): Promise<void>;
  /** Quanti worker sono partiti: cresce a ogni riavvio dopo una caduta. */
  readonly generation: () => number;
  dispose(): void;
}

type ResultOf<T extends DocWorkerResult["type"]> = Extract<DocWorkerResult, { readonly type: T }>;

interface PendingCall {
  readonly resolve: (result: DocWorkerResult) => void;
  readonly reject: (error: Error) => void;
}

const outcomeOf = (r: ResultOf<"cmd">): DocCommandOutcome => ({
  result: r.result,
  pageCount: r.pageCount,
  dirtyPages: r.dirtyPages,
  ...(r.checked ? { checked: r.checked } : {}),
  selection: r.selection,
  caret: r.caret,
  rects: r.rects,
  also: r.also,
  revision: r.revision,
  geometry: r.geometry,
  ...(r.from ? { from: r.from } : {}),
});

const disposedError = (): DocWorkerCallError =>
  new DocWorkerCallError({ code: "closed", message: "the worker client is disposed" });

export function createDocWorkerClient(
  createPort: () => DocWorkerPort,
  options: DocWorkerClientOptions = {},
): DocWorkerClient {
  let port: DocWorkerPort | null = null;
  let offMessage: (() => void) | null = null;
  let offError: (() => void) | null = null;
  let disposed = false;
  let nextId = 1;
  let gen = 0;
  let nextDoc = 1;
  /** I documenti aperti: il worker che li tiene e il loro handle nel ponte. */
  const docs = new Map<number, { readonly gen: number; readonly handle: number }>();
  const pending = new Map<number, PendingCall>();
  const docQueues = new Map<number, Promise<unknown>>();
  const preparingAfterMs = options.preparingAfterMs ?? 150;

  const detachPort = (): void => {
    offMessage?.();
    offMessage = null;
    offError?.();
    offError = null;
    port?.terminate();
    port = null;
  };

  const failAllPending = (error: Error): void => {
    for (const [id, entry] of pending) {
      pending.delete(id);
      entry.reject(error);
    }
    docQueues.clear();
  };

  /** Il worker è caduto: le chiamate in volo falliscono e la prossima ne avvia uno nuovo. */
  const crash = (reason: DocWorkerCrash["reason"], message: string): void => {
    detachPort();
    failAllPending(new DocWorkerCallError({ code: "trap", message }));
    options.onCrash?.({ reason, message });
  };

  const ensurePort = (): DocWorkerPort => {
    if (port) return port;
    gen += 1;
    const p = createPort();
    port = p;
    offMessage = p.onMessage((reply: DocWorkerReply) => {
      if (disposed || port !== p) return;
      const entry = pending.get(reply.id);
      if (!entry) return;
      pending.delete(reply.id);
      if (reply.ok) {
        entry.resolve(reply.result);
        return;
      }
      if (reply.error.code === "trap") {
        // Il modulo non si usa più: lo dice la sua risposta, il worker resta su.
        entry.reject(new DocWorkerCallError(reply.error));
        crash("trap", reply.error.message);
        return;
      }
      entry.reject(new DocWorkerCallError(reply.error));
    });
    offError = p.onError((error: Error) => {
      if (disposed || port !== p) return;
      crash("worker", error.message);
    });
    return p;
  };

  const send = <T extends DocWorkerResult["type"]>(
    request: DocWorkerRequest,
    expected: T,
    transfer?: Transferable[],
  ): Promise<ResultOf<T>> => {
    if (disposed) return Promise.reject(disposedError());
    const coldStart = port === null;
    const p = ensurePort();
    const id = nextId++;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let shown = false;
    if (coldStart && options.onPreparing) {
      timer = setTimeout(() => {
        timer = null;
        if (disposed || !pending.has(id)) return;
        shown = true;
        options.onPreparing?.(true);
      }, preparingAfterMs);
    }
    const settle = (): void => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      if (shown) {
        shown = false;
        options.onPreparing?.(false);
      }
    };
    return new Promise<ResultOf<T>>((resolve, reject) => {
      pending.set(id, {
        resolve: (result) => {
          settle();
          if (result.type !== expected) {
            reject(new DocWorkerCallError({ code: "invalid_reply", message: `expected ${expected}, got ${result.type}` }));
            return;
          }
          resolve(result as ResultOf<T>);
        },
        reject: (error) => {
          settle();
          reject(error);
        },
      });
      p.post({ kind: "call", id, request }, transfer);
    });
  };

  /** L'handle del documento nel worker di adesso, o l'errore. */
  const handleOf = (docId: number): number => {
    const doc = docs.get(docId);
    if (!doc) throw new DocWorkerCallError({ code: "handle", message: `document ${docId} is not open` });
    if (doc.gen !== gen || port === null) {
      throw new DocWorkerCallError({ code: "trap", message: `document ${docId} was in a worker that stopped` });
    }
    return doc.handle;
  };

  /**
   * Le chiamate di un documento, una dopo l'altra nell'ordine in cui partono;
   * `work` riceve l'handle del ponte quando tocca a lei.
   */
  const enqueue = <T>(docId: number, work: (handle: number) => Promise<T>): Promise<T> => {
    const previous = docQueues.get(docId) ?? Promise.resolve();
    const run = (): Promise<T> => {
      if (disposed) return Promise.reject(disposedError());
      return work(handleOf(docId));
    };
    const next = previous.then(run, run);
    const tail = next.then(
      () => undefined,
      () => undefined,
    );
    docQueues.set(docId, tail);
    void tail.then(() => {
      if (docQueues.get(docId) === tail) docQueues.delete(docId);
    });
    return next;
  };

  return {
    async open(bytes, openOptions = {}) {
      const r = await send({ type: "open", bytes, options: openOptions }, "open");
      const docId = nextDoc++;
      docs.set(docId, { gen, handle: r.docId });
      return { docId, pageCount: r.pageCount };
    },
    async addFont(bytes) {
      return (await send({ type: "addFont", bytes }, "addFont")).faces;
    },
    cmd(docId, selection, command, params, extra = {}) {
      return enqueue(docId, async (handle) => outcomeOf(await send({ type: "cmd", docId: handle, selection, command, params, ...extra }, "cmd")));
    },
    objects(docId, ask) {
      return enqueue(docId, async (handle) => {
        const r = await send({ type: "objects", docId: handle, ask }, "objects");
        return { objects: r.objects, revision: r.revision };
      });
    },
    setDrawing(docId, selection, drawing) {
      return enqueue(docId, async (handle) => outcomeOf(await send({ type: "setDrawing", docId: handle, selection, drawing }, "cmd")));
    },
    display(docId, page, { band = null, watch = true } = {}) {
      return enqueue(docId, async (handle) => {
        const r = await send({ type: "display", docId: handle, page, ...(band ? { band } : {}), ...(watch ? {} : { watch }) }, "display");
        return { page: r.page, revision: r.revision, list: r.list };
      });
    },
    pageSize(docId, page) {
      return enqueue(docId, async (handle) => {
        const { type: _, ...size } = await send({ type: "pageSize", docId: handle, page }, "pageSize");
        return size;
      });
    },
    hit(docId, page, x, y, header = false, story) {
      return enqueue(docId, async (handle) => (await send({ type: "hit", docId: handle, page, x, y, ...(header ? { header } : {}), ...(story !== undefined ? { story } : {}) }, "hit")).pos);
    },
    seen(docId, page, x, y) {
      return enqueue(docId, async (handle) => (await send({ type: "hit", docId: handle, page, x, y, seen: true }, "hit")).pos);
    },
    caret(docId, selection = null, page, pane) {
      return enqueue(docId, async (handle) => {
        const r = await send({ type: "caret", docId: handle, selection, ...(page !== undefined ? { page } : {}), ...(pane !== undefined ? { pane } : {}) }, "caret");
        return { caret: r.caret, rects: r.rects, selection: r.selection };
      });
    },
    state(docId, selection, ids) {
      return enqueue(
        docId,
        async (handle) => (await send({ type: "state", docId: handle, selection, ids }, "state")).state,
      );
    },
    selectedText(docId, selection) {
      return enqueue(
        docId,
        async (handle) => (await send({ type: "selectedText", docId: handle, selection }, "selectedText")).text,
      );
    },
    countWords(docId, selection) {
      return enqueue(
        docId,
        async (handle) => (await send({ type: "countWords", docId: handle, selection }, "countWords")).words,
      );
    },
    proofText(docId, page) {
      return enqueue(docId, async (handle) => {
        const r = await send({ type: "proofText", docId: handle, page }, "proofText");
        return { paras: r.paras, revision: r.revision };
      });
    },
    proofRects(docId, page, ranges) {
      return enqueue(docId, async (handle) => {
        const r = await send({ type: "proofRects", docId: handle, page, ranges }, "proofRects");
        return { rects: r.rects, revision: r.revision };
      });
    },
    find(docId, text, from) {
      return enqueue(docId, async (handle) => {
        const r = await send({ type: "find", docId: handle, text, from }, "find");
        return { hits: r.hits, total: r.total, next: r.next, revision: r.revision };
      });
    },
    serialize(docId) {
      return enqueue(docId, async (handle) => {
        const r = await send({ type: "serialize", docId: handle }, "serialize");
        return { bytes: r.bytes, elapsedMs: r.elapsedMs };
      });
    },
    fontsNeeded(docId) {
      return enqueue(docId, async (handle) => (await send({ type: "fontsNeeded", docId: handle }, "fontsNeeded")).fonts);
    },
    relayout(docId) {
      return enqueue(docId, async (handle) => {
        const r = await send({ type: "relayout", docId: handle }, "relayout");
        return { pageCount: r.pageCount, dirtyPages: r.dirtyPages, revision: r.revision };
      });
    },
    async face(faceId, generation) {
      if (port === null || generation !== gen) {
        throw new DocWorkerCallError({ code: "trap", message: "the face belongs to a worker that stopped" });
      }
      return (await send({ type: "face", faceId }, "face")).bytes;
    },
    media(docId, key) {
      return enqueue(docId, async (handle) => {
        try {
          return (await send({ type: "media", docId: handle, key }, "media")).bytes;
        } catch (error) {
          if (error instanceof DocWorkerCallError && error.code === "request") return null;
          throw error;
        }
      });
    },
    close(docId) {
      return enqueue(docId, async (handle) => {
        try {
          await send({ type: "close", docId: handle }, "close");
        } finally {
          docs.delete(docId);
        }
      });
    },
    generation: () => gen,
    dispose() {
      if (disposed) return;
      disposed = true;
      docs.clear();
      detachPort();
      failAllPending(disposedError());
    },
  };
}
