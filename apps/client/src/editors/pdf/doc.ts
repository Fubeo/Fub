// Sessione condivisa di un documento PDF: una coda con priorità, al più due tessere
// in volo, testo in memoria (ultime 64 pagine) e chiusura contata
// (portata da `PLAN-ui/src/pdf-doc.js`, T2).
import type { PdfEngine, PdfOutlineItem } from "../media/pdf-engine";

/// Quanti pixel CSS fa un punto tipografico al 100%.
export const PDF_PT = 96 / 72;

/// Lato massimo ammesso per una singola tessera in pixel del dispositivo.
export const PDF_TILE_MAX_PX = 4096;

/// Numero massimo di pagine di testo tenute in memoria per documento.
const TEXT_CACHE_LIMIT = 64;

/// Numero massimo di tessere in volo contemporaneamente per documento.
/// Il worker PDF (`pdf-render-serve.ts`) serve un render alla volta e salta il
/// precedente se arriva una seconda richiesta concorrente: tenendo la concorrenza
/// a 1 ogni tessera parte in ordine di priorità senza mai annullare le sorelle.
const MAX_IN_FLIGHT = 1;
/// Quante misure di pagina si chiedono insieme all'apertura.
const SIZE_BATCH = 32;

export type PdfDocState = "loading" | "ready" | "failed" | "password";
export type PdfDocEvent = "state" | "sizes" | "outline";
export type PdfTilePriority = 0 | 1 | 2;

export interface PdfTextItem {
  readonly s: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly f: string;
  readonly eol: boolean;
  readonly a: number;
}

export interface PdfTileNight {
  readonly paper: readonly [number, number, number];
  readonly ink: readonly [number, number, number];
}

export interface PdfTileRequest {
  readonly index: number;
  readonly scale: number;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly night?: PdfTileNight;
  /// Segno crescente (es. cambio zoom): una risposta arrivata dopo un segno più nuovo si butta.
  readonly tag?: number;
}

export interface PdfTileHandle {
  readonly promise: Promise<ImageBitmap | null>;
  cancel(): void;
}

export class PdfTileError extends Error {
  override readonly name = "PdfTileError";
  constructor(
    readonly code: "too_large" | "render_failed" | "unsupported" | "closed",
    message: string,
  ) {
    super(message);
  }
}

export interface PdfDoc {
  readonly key: string;
  readonly state: PdfDocState;
  /// Il motivo com'è detto dal lettore dei PDF, in inglese: serve a chi cerca il guasto, non si mostra.
  readonly error: string;
  /// Il file non è un PDF intero: riprovare non serve.
  readonly damaged?: boolean;
  readonly pageCount: number;
  readonly pages: readonly (readonly [number, number])[];
  readonly maxW: number;
  outline(): Promise<readonly PdfOutlineItem[]>;
  text(index: number): Promise<readonly PdfTextItem[]>;
  tile(req: PdfTileRequest, priority?: PdfTilePriority): PdfTileHandle;
  subscribe(listener: (event: PdfDocEvent) => void): () => void;
  release(): void;
}

interface QueuedTile {
  readonly id: number;
  readonly req: PdfTileRequest;
  readonly priority: PdfTilePriority;
  dead: boolean;
  cancelFlight: (() => void) | null;
  resolve(bitmap: ImageBitmap | null): void;
  reject(error: Error): void;
}

interface Session {
  readonly key: string;
  refs: number;
  closed: boolean;
  state: PdfDocState;
  error: string;
  damaged: boolean;
  engine: PdfEngine | null;
  pages: [number, number][];
  maxW: number;
  outlinePromise: Promise<readonly PdfOutlineItem[]> | null;
  textCache: Map<number, Promise<readonly PdfTextItem[]>>;
  subs: Set<(event: PdfDocEvent) => void>;
  seq: number;
  latestTagByPage: Map<number, number>;
  queue: QueuedTile[];
  flying: Set<QueuedTile>;
}

const SESSIONS = new Map<string, Session>();

function isPasswordError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const name = (error as { name?: unknown }).name;
  const msg = (error as { message?: unknown }).message;
  if (name === "PasswordException") return true;
  return typeof msg === "string" && /password/i.test(msg);
}

/// Il lettore dei PDF ha trovato un file che non è un PDF, o lo è a metà.
function isDamagedError(error: unknown): boolean {
  return error instanceof Error && error.name === "InvalidPDFException";
}

function closeBitmap(bitmap: ImageBitmap | null | undefined): void {
  try {
    bitmap?.close();
  } catch {
    // già chiusa o ambiente senza close
  }
}

function emit(s: Session, event: PdfDocEvent): void {
  for (const fn of [...s.subs]) fn(event);
}

function isStaleTag(s: Session, req: PdfTileRequest): boolean {
  if (req.tag === undefined) return false;
  const latest = s.latestTagByPage.get(req.index);
  return latest !== undefined && req.tag < latest;
}

async function renderViaEngine(
  engine: PdfEngine,
  req: PdfTileRequest,
  onCancel: (fn: () => void) => void,
): Promise<ImageBitmap | null> {
  if (typeof engine.renderTile === "function") {
    const handle = engine.renderTile({
      index: req.index,
      scale: req.scale,
      x: req.x,
      y: req.y,
      w: req.w,
      h: req.h,
      night: req.night,
    });
    onCancel(() => handle.cancel());
    return await handle.promise;
  }
  if (typeof engine.renderBitmap === "function") {
    const full = await engine.renderBitmap(req.index, req.scale);
    if (!full) return null;
    if (typeof createImageBitmap !== "function") {
      return full;
    }
    try {
      const sx = Math.max(0, Math.min(full.width, Math.round(req.x)));
      const sy = Math.max(0, Math.min(full.height, Math.round(req.y)));
      const sw = Math.max(1, Math.min(full.width - sx, Math.round(req.w)));
      const sh = Math.max(1, Math.min(full.height - sy, Math.round(req.h)));
      return await createImageBitmap(full, sx, sy, sw, sh);
    } finally {
      closeBitmap(full);
    }
  }
  throw new PdfTileError("unsupported", "Il motore PDF non supporta la resa a tessere.");
}

function pump(s: Session): void {
  if (s.closed || !s.engine || s.state !== "ready") return;
  while (s.flying.size < MAX_IN_FLIGHT && s.queue.length > 0) {
    // Scegli la prima richiesta con priorità minima (0 < 1 < 2), in ordine FIFO a parità.
    let bestIdx = 0;
    for (let i = 1; i < s.queue.length; i++) {
      if (s.queue[i]!.priority < s.queue[bestIdx]!.priority) bestIdx = i;
    }
    const item = s.queue.splice(bestIdx, 1)[0]!;
    if (item.dead || isStaleTag(s, item.req)) {
      item.resolve(null);
      continue;
    }

    s.flying.add(item);
    const engine = s.engine;
    void renderViaEngine(engine, item.req, (fn) => {
      item.cancelFlight = fn;
      if (item.dead) fn();
    }).then(
      (bitmap) => {
        s.flying.delete(item);
        if (s.closed || item.dead || isStaleTag(s, item.req)) {
          closeBitmap(bitmap);
          item.resolve(null);
        } else {
          item.resolve(bitmap);
        }
        pump(s);
      },
      (err) => {
        s.flying.delete(item);
        if (s.closed || item.dead || isStaleTag(s, item.req)) {
          item.resolve(null);
        } else if (err instanceof PdfTileError) {
          item.reject(err);
        } else {
          item.reject(
            new PdfTileError(
              "render_failed",
              err instanceof Error ? err.message : String(err),
            ),
          );
        }
        pump(s);
      },
    );
  }
}

function destroySession(s: Session): void {
  if (s.closed) return;
  s.closed = true;
  // Una sessione fallita e già sostituita da «Riprova» non toglie la nuova.
  if (SESSIONS.get(s.key) === s) SESSIONS.delete(s.key);
  for (const item of s.queue) {
    item.dead = true;
    item.resolve(null);
  }
  s.queue.length = 0;
  for (const item of s.flying) {
    item.dead = true;
    item.cancelFlight?.();
  }
  s.flying.clear();
  s.textCache.clear();
  s.subs.clear();
  const engine = s.engine;
  s.engine = null;
  engine?.destroy();
}

function startSession(s: Session, open: () => Promise<PdfEngine>): void {
  void open().then(
    async (engine) => {
      if (s.closed) {
        engine.destroy();
        return;
      }
      s.engine = engine;
      const sizes: [number, number][] = [];
      let maxW = 0;
      try {
        // Le misure arrivano a gruppi: ognuna è un giro col worker di pdf.js,
        // e una alla volta un PDF di qualche centinaio di pagine apriva lento.
        for (let from = 0; from < engine.pageCount; from += SIZE_BATCH) {
          const to = Math.min(engine.pageCount, from + SIZE_BATCH);
          const batch = await Promise.all(Array.from({ length: to - from }, (_, k) => engine.pageSize(from + k)));
          if (s.closed) return;
          for (const [w, h] of batch) {
            sizes.push([w, h]);
            if (w > maxW) maxW = w;
          }
        }
      } catch (err) {
        if (s.closed) return;
        s.state = isPasswordError(err) ? "password" : "failed";
        s.error = err instanceof Error ? err.message : String(err);
        s.damaged = isDamagedError(err);
        emit(s, "state");
        return;
      }
      s.pages = sizes;
      s.maxW = maxW;
      s.state = "ready";
      emit(s, "state");
      emit(s, "sizes");
      pump(s);
    },
    (err) => {
      if (s.closed) return;
      s.state = isPasswordError(err) ? "password" : "failed";
      s.error = err instanceof Error ? err.message : String(err);
      s.damaged = isDamagedError(err);
      for (const item of s.queue) {
        item.dead = true;
        item.reject(new PdfTileError("render_failed", s.error));
      }
      s.queue.length = 0;
      emit(s, "state");
    },
  );
}

/// Il file è cambiato sul disco: chi lo apre da adesso lo rilegge. Chi tiene
/// ancora la sessione di prima la vede com'era finché non la libera.
export function forgetPdfDoc(key: string): void {
  SESSIONS.delete(key);
}

export function openPdfDoc(key: string, open: () => Promise<PdfEngine>): PdfDoc {
  let s = SESSIONS.get(key);
  // Una sessione fallita non si riusa: chi la riapre («Riprova») vuole un
  // nuovo tentativo. Chi la tiene ancora la libera quando passa alla nuova.
  if (s?.state === "failed") {
    SESSIONS.delete(key);
    s = undefined;
  }
  if (!s) {
    s = {
      key,
      refs: 0,
      closed: false,
      state: "loading",
      error: "",
      damaged: false,
      engine: null,
      pages: [],
      maxW: 0,
      outlinePromise: null,
      textCache: new Map(),
      subs: new Set(),
      seq: 0,
      latestTagByPage: new Map(),
      queue: [],
      flying: new Set(),
    };
    SESSIONS.set(key, s);
    startSession(s, open);
  }
  s.refs += 1;
  let released = false;
  const session = s;

  return {
    get key() {
      return session.key;
    },
    get state() {
      return session.state;
    },
    get error() {
      return session.error;
    },
    get damaged() {
      return session.damaged;
    },
    get pageCount() {
      return session.pages.length;
    },
    get pages() {
      return session.pages;
    },
    get maxW() {
      return session.maxW;
    },

    outline(): Promise<readonly PdfOutlineItem[]> {
      if (session.closed || !session.engine?.outline) return Promise.resolve([]);
      if (!session.outlinePromise) {
        session.outlinePromise = session.engine.outline().then(
          (items) => {
            if (!session.closed) emit(session, "outline");
            return items;
          },
          () => [],
        );
      }
      return session.outlinePromise;
    },

    text(index: number): Promise<readonly PdfTextItem[]> {
      if (session.closed || !session.engine?.pageText) return Promise.resolve([]);
      const hit = session.textCache.get(index);
      if (hit) {
        // LRU: sposta in fondo.
        session.textCache.delete(index);
        session.textCache.set(index, hit);
        return hit;
      }
      const p = session.engine.pageText(index).catch(() => []);
      session.textCache.set(index, p);
      if (session.textCache.size > TEXT_CACHE_LIMIT) {
        const oldest = session.textCache.keys().next().value;
        if (oldest !== undefined) session.textCache.delete(oldest);
      }
      return p;
    },

    tile(req: PdfTileRequest, priority: PdfTilePriority = 0): PdfTileHandle {
      if (session.closed) {
        return {
          promise: Promise.reject(new PdfTileError("closed", "Documento PDF chiuso.")),
          cancel() {},
        };
      }
      if (req.w <= 0 || req.h <= 0 || req.w > PDF_TILE_MAX_PX || req.h > PDF_TILE_MAX_PX) {
        return {
          promise: Promise.reject(
            new PdfTileError(
              "too_large",
              `Tessera fuori misura (${req.w}×${req.h}, massimo ${PDF_TILE_MAX_PX}×${PDF_TILE_MAX_PX}).`,
            ),
          ),
          cancel() {},
        };
      }
      if (req.tag !== undefined) {
        const prev = session.latestTagByPage.get(req.index);
        if (prev === undefined || req.tag > prev) {
          session.latestTagByPage.set(req.index, req.tag);
        }
      }

      let item!: QueuedTile;
      const promise = new Promise<ImageBitmap | null>((resolve, reject) => {
        item = {
          id: ++session.seq,
          req,
          priority,
          dead: false,
          cancelFlight: null,
          resolve,
          reject,
        };
        session.queue.push(item);
        pump(session);
      });

      return {
        promise,
        cancel() {
          if (item.dead) return;
          item.dead = true;
          const qi = session.queue.indexOf(item);
          if (qi >= 0) {
            session.queue.splice(qi, 1);
            item.resolve(null);
          } else {
            item.cancelFlight?.();
          }
        },
      };
    },

    subscribe(listener: (event: PdfDocEvent) => void): () => void {
      session.subs.add(listener);
      return () => {
        session.subs.delete(listener);
      };
    },

    release(): void {
      if (released) return;
      released = true;
      session.refs -= 1;
      if (session.refs <= 0) destroySession(session);
    },
  };
}
