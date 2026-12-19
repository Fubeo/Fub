// La miniatura di un documento (piano dell'editor Word, T23): la prima pagina,
// dipinta dal motore dei documenti sulla carta bianca, per la scheda a riposo
// di un `.docx`, `.odt`, `.rtf`, `.doc` o `.dot` (`cards/kinds/document.ts`),
// dietro la bandiera dell'editor nuovo (`flag.ts`).
//
// Dal prototipo `docxThumb` (`PLAN-ui/src/docx-view.js`): la pagina 1 in un
// `<img>` dentro `.dx-th`, sempre sulla carta del giorno; un documento che non
// si apre è `.dx-th[data-broken]` con l'avviso. La tela è più larga del
// prototipo (0,34 px per punto): la scheda è più larga della tessera dello
// scambiatore, e una pagina allargata sarebbe sfocata.
//
// Due parti:
// - `createDocThumbs`: la coda (le miniature si fanno solo per le schede che
//   si vedono, al più `concurrency` insieme), la memoria per (documento,
//   revisione) delle `keep` più recenti, e la miniatura nella scheda. Una
//   scheda smontata, o un file cambiato mentre la miniatura si fa (la scheda
//   chiude la `life` della resa vecchia), scarta il lavoro.
// - `createThumbRenderer`: un worker del motore condiviso dalle miniature,
//   che si chiude da solo dopo un po' che non serve. Apre il documento,
//   chiede la lista di disegno della pagina 1, la dipinge col pittore delle
//   pagine (`paint/paint.ts`) e chiude il documento. I caratteri sono i
//   gemelli metrici che Fub porta con sé, senza chiederne all'host: la
//   miniatura usa ciò che c'è e non aspetta un carattere che non arriva.
import { DocumentPackageFailure } from "../../host/contract-documents";
import { iconEl } from "../../ui/icons";
import type { Lifetime } from "../../ui/lifetime";
import { DX_ATTR } from "./attrs";
import { createDocWorkerClient, DocWorkerCallError, type DocWorkerClient } from "./engine/client";
import type { PageDisplay } from "./engine/display";
import type { DocWorkerPort } from "./engine/protocol";
import { createFontBroker, type FontBroker, type FontBrokerDeps } from "./fonts/broker";
import type { SystemFonts } from "./fonts/system";
import { createDocImages } from "./paint/images";
import { createInkPainter } from "./paint/ink";
import { paintPage } from "./paint/paint";
import type { Rendition } from "./paint/rendition";
import { dxText } from "./strings";

/** Quante miniature si fanno insieme, e quante se ne tengono in memoria. */
export const THUMB_CONCURRENCY = 2;
export const THUMBS_KEPT = 32;

/** Il documento letto dall'host, per la miniatura. */
export interface ThumbPackage {
  readonly bytes: Uint8Array;
  /** La revisione del file: la miniatura si tiene per (documento, revisione). */
  readonly revision: string;
  readonly lang: string | null;
}

/**
 * Dipinge la prima pagina di `bytes` e la dà come indirizzo di un'immagine;
 * `null` se il motore non apre il documento. `stale()` dice che la miniatura
 * non serve più: il lavoro si ferma con `ThumbAborted`.
 */
export type ThumbRender = (doc: ThumbPackage, stale: () => boolean) => Promise<string | null>;

/** Il lavoro di una miniatura che non serve più. */
export class ThumbAborted extends Error {
  override readonly name = "ThumbAborted";
  constructor() {
    super("documenti: la miniatura non serve più");
  }
}

/**
 * Il motore non c'è (il modulo non si scarica, o il worker è chiuso): la
 * scheda mostra il documento come senza l'editor nuovo.
 */
export class ThumbUnavailable extends Error {
  override readonly name = "ThumbUnavailable";
  constructor(readonly cause: DocWorkerCallError) {
    super(`documenti: il motore delle miniature non c'è (${cause.code})`);
  }
}

export interface DocThumbsDeps {
  /** Legge il documento; un `PluginError` (`not_found` per il file che manca) passa alla scheda. */
  readonly read: (path: string) => Promise<ThumbPackage>;
  readonly render: ThumbRender;
  readonly concurrency?: number;
  readonly keep?: number;
}

export interface DocThumbs {
  /**
   * Mette in `target` la miniatura di `path`, quando `visible` dice che la
   * scheda si vede (`false`: non si vedrà più). Chiusa `life`, il lavoro si
   * scarta e `target` resta com'è. Rifiuta con l'errore della lettura, o con
   * `ThumbUnavailable`.
   */
  show(path: string, target: HTMLElement, life: Lifetime, visible: Promise<boolean>): Promise<void>;
}

interface Waiting {
  readonly alone: boolean;
  readonly life: Lifetime;
  readonly start: (ok: boolean) => void;
}

export function createDocThumbs(deps: DocThumbsDeps): DocThumbs {
  const concurrency = Math.max(1, deps.concurrency ?? THUMB_CONCURRENCY);
  const keep = Math.max(1, deps.keep ?? THUMBS_KEPT);
  // In ordine d'uso: la prima è la più vecchia.
  const kept = new Map<string, string | null>();
  const waiting: Waiting[] = [];
  let running = 0;
  let exclusive = false;

  const pump = (): void => {
    while (waiting.length > 0 && !exclusive) {
      const next = waiting[0]!;
      if (next.alone ? running > 0 : running >= concurrency) return;
      waiting.shift();
      running += 1;
      if (next.alone) exclusive = true;
      next.start(true);
    }
  };

  // Un posto nella coda; `false` se la scheda è andata via prima.
  const acquire = (life: Lifetime, alone: boolean): Promise<boolean> =>
    new Promise((resolve) => {
      if (life.closed) return resolve(false);
      const entry: Waiting = { alone, life, start: resolve };
      waiting.push(entry);
      life.add(() => {
        const at = waiting.indexOf(entry);
        if (at === -1) return;
        waiting.splice(at, 1);
        resolve(false);
        pump();
      });
      pump();
    });

  const release = (alone: boolean): void => {
    running -= 1;
    if (alone) exclusive = false;
    pump();
  };

  const remember = (key: string, url: string | null): void => {
    kept.delete(key);
    kept.set(key, url);
    while (kept.size > keep) kept.delete(kept.keys().next().value!);
  };

  // La miniatura di `path`: l'indirizzo, `null` se il documento è rotto,
  // `undefined` se la scheda non la vuole più.
  const make = async (path: string, life: Lifetime): Promise<string | null | undefined> => {
    // Un guasto del worker fa cadere anche l'altra miniatura in corso: chi lo
    // trova riprova una volta da solo, e solo allora il documento è rotto.
    for (let alone = false; ; alone = true) {
      if (!(await acquire(life, alone))) return undefined;
      try {
        let doc: ThumbPackage;
        try {
          doc = await deps.read(path);
        } catch (error) {
          if (error instanceof DocumentPackageFailure && (error.detail.kind === "unreadable_package" || error.detail.kind === "too_large")) return null;
          throw error;
        }
        if (life.closed) return undefined;
        const key = `${path}\u0000${doc.revision}`;
        if (kept.has(key)) {
          const url = kept.get(key)!;
          remember(key, url);
          return url;
        }
        let url: string | null;
        try {
          url = await deps.render(doc, () => life.closed);
        } catch (error) {
          if (error instanceof ThumbAborted) return undefined;
          if (!(error instanceof DocWorkerCallError)) throw error;
          if (error.code === "load_failed" || error.code === "closed") throw new ThumbUnavailable(error);
          if (error.code === "trap" && !alone) continue;
          url = null;
        }
        remember(key, url);
        return life.closed ? undefined : url;
      } finally {
        release(alone);
      }
    }
  };

  return {
    async show(path, target, life, visible) {
      if (!(await visible) || life.closed) return;
      const url = await make(path, life);
      if (url === undefined || life.closed) return;
      target.replaceChildren(thumbElement(url));
    },
  };
}

/** `.dx-th` con la pagina, o rotta con l'avviso (`docxThumb` del prototipo). */
export function thumbElement(url: string | null): HTMLElement {
  const th = document.createElement("div");
  th.className = "dx-th";
  if (url === null) {
    th.setAttribute(`data-${DX_ATTR.broken}`, "");
    // L'avviso di 22 px del prototipo (`ic('warn', 22)`); il tema non ha una
    // misura per l'icona di `.dx-th`, e il tema non si tocca qui.
    const warning = iconEl("warning");
    if (warning) {
      warning.setAttribute("width", "22");
      warning.setAttribute("height", "22");
      th.append(warning);
    }
    return th;
  }
  const img = document.createElement("img");
  img.alt = "";
  img.decoding = "async";
  img.src = url;
  th.append(img);
  return th;
}

/** Una tela dove dipingere, e la sua immagine. */
export interface ThumbCanvas {
  readonly ctx: CanvasRenderingContext2D;
  url(): string;
}

export interface ThumbRendererDeps {
  /** Il worker del motore (`engine/load.ts`). */
  readonly port: () => DocWorkerPort;
  /** Di serie nessuno: la miniatura non chiede caratteri all'host. */
  readonly system?: SystemFonts;
  /** Per le prove: i gemelli metrici e il registro delle facce. */
  readonly fonts?: Pick<FontBrokerDeps, "twins" | "registry">;
  readonly rendition?: Rendition;
  readonly canvas?: (width: number, height: number) => ThumbCanvas;
  /** La larghezza della miniatura in px CSS; la tela la moltiplica per la densità (al più 2). */
  readonly widthPx?: number;
  /** Quanto si aspetta, al più, che caratteri e immagini arrivino. */
  readonly waitMs?: number;
  /** Quanto si aspetta il prossimo carattere o immagine: senza, la miniatura è fatta. */
  readonly quietMs?: number;
  /** Dopo quanto senza miniature il worker si chiude. */
  readonly idleMs?: number;
  readonly now?: () => Date;
}

/** Il pittore delle miniature, col suo worker. */
export interface ThumbRenderer {
  readonly render: ThumbRender;
  dispose(): void;
}

const PAPER = "#ffffff";

function defaultCanvas(width: number, height: number): ThumbCanvas {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (ctx === null) throw new Error("documenti: la tela della miniatura non ha il contesto 2D");
  return { ctx, url: () => canvas.toDataURL("image/png") };
}

export function createThumbRenderer(deps: ThumbRendererDeps): ThumbRenderer {
  const waitMs = deps.waitMs ?? 1500;
  const quietMs = deps.quietMs ?? 400;
  const idleMs = deps.idleMs ?? 30_000;
  const now = deps.now ?? (() => new Date());
  const makeCanvas = deps.canvas ?? defaultCanvas;
  const listeners = new Set<() => void>();
  let engine: { readonly client: DocWorkerClient; readonly broker: FontBroker } | null = null;
  let busy = 0;
  let idle: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;

  const close = (): void => {
    if (idle !== null) clearTimeout(idle);
    idle = null;
    if (engine === null) return;
    engine.broker.dispose();
    engine.client.dispose();
    engine = null;
  };

  const take = (): { readonly client: DocWorkerClient; readonly broker: FontBroker } => {
    if (idle !== null) clearTimeout(idle);
    idle = null;
    if (engine !== null) return engine;
    const client = createDocWorkerClient(deps.port);
    const broker = createFontBroker({
      client,
      onFaces: () => {
        for (const listener of [...listeners]) listener();
      },
      system: deps.system ?? (async () => []),
      ...deps.fonts,
    });
    engine = { client, broker };
    return engine;
  };

  const render: ThumbRender = async (doc, stale) => {
    if (disposed) throw new DocWorkerCallError({ code: "closed", message: "the thumbnail renderer is disposed" });
    const { client, broker } = take();
    busy += 1;
    let docId: number | null = null;
    let wake = (): void => {};
    const onFaces = (): void => wake();
    listeners.add(onFaces);
    const images = createDocImages({
      bytes: (key) => (docId === null ? Promise.resolve(null) : client.media(docId, key)),
      onReady: () => wake(),
      ...(deps.rendition ? { rendition: deps.rendition } : {}),
    });
    try {
      const at = now();
      const opened = await client.open(doc.bytes, {
        nowMs: at.getTime(),
        offsetSecs: -at.getTimezoneOffset() * 60,
        ...(doc.lang ? { lang: doc.lang } : {}),
      });
      docId = opened.docId;
      if (stale()) throw new ThumbAborted();
      await broker.fill(docId).catch(() => null);
      if (stale()) throw new ThumbAborted();
      const { list } = await client.display(docId, 0);
      return await paintThumb(list, {
        broker,
        images,
        canvas: makeCanvas,
        widthPx: deps.widthPx ?? 480,
        stale,
        waitMs,
        quietMs,
        sleep: (ms) =>
          new Promise<boolean>((resolve) => {
            const timer = setTimeout(() => resolve(false), ms);
            wake = () => {
              wake = () => {};
              clearTimeout(timer);
              resolve(true);
            };
          }),
      });
    } finally {
      listeners.delete(onFaces);
      images.dispose();
      if (docId !== null) void client.close(docId).catch(() => {});
      busy -= 1;
      if (busy === 0 && !disposed) idle = setTimeout(close, idleMs);
    }
  };

  return {
    render,
    dispose() {
      disposed = true;
      close();
    },
  };
}

interface PaintThumbDeps {
  readonly broker: Pick<FontBroker, "faceName">;
  readonly images: { get: ReturnType<typeof createDocImages>["get"] };
  readonly canvas: (width: number, height: number) => ThumbCanvas;
  readonly widthPx: number;
  readonly stale: () => boolean;
  readonly waitMs: number;
  readonly quietMs: number;
  /** Aspetta `ms`, o meno se arriva un carattere o un'immagine (`true`). */
  readonly sleep: (ms: number) => Promise<boolean>;
}

/**
 * Dipinge la pagina sulla carta bianca e ridipinge quando arrivano caratteri
 * o immagini che mancavano, finché non manca più niente, niente arriva per
 * `quietMs` o passano `waitMs`. Un carattere che non si carica resta quello
 * di riserva della tela.
 */
async function paintThumb(list: PageDisplay, deps: PaintThumbDeps): Promise<string> {
  const ratio = Math.min(2, Math.max(1, globalThis.devicePixelRatio || 1));
  const width = Math.max(1, Math.round(deps.widthPx * ratio));
  const scale = list.w > 0 ? width / list.w : 1;
  const height = Math.max(1, Math.round(list.h * scale));
  const canvas = deps.canvas(width, height);
  const { ctx } = canvas;
  const ink = createInkPainter();
  const imageNotShown = dxText("imageNotShown");
  const deadline = Date.now() + deps.waitMs;
  for (;;) {
    let missing = false;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, width, height);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    paintPage(ctx, list, {
      faceName: (item) => {
        const name = deps.broker.faceName(item);
        if (name === null) missing = true;
        return name;
      },
      image: (part) => {
        const state = deps.images.get(part);
        if (state.kind === "pending") missing = true;
        return state;
      },
      ink,
      imageNotShown,
    });
    const left = deadline - Date.now();
    if (!missing || left <= 0) break;
    const woken = await deps.sleep(Math.min(left, deps.quietMs));
    if (deps.stale()) throw new ThumbAborted();
    // Niente è arrivato in tutto il tempo: ciò che manca non arriva.
    if (!woken) break;
  }
  ink.clear();
  return canvas.url();
}
