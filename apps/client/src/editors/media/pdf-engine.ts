// Adattatore pdf.js (motore PDF): caricamento locale con worker e controllo
// versione, resa pagine/tessere/aree/miniature, sommario, ricerca e strato testo.
// La vista sta in `editors/pdf/`.

import { night } from "../pdf/night";
import { openPdfRenderWorker, PDF_RENDER_WORKER_MAX_BYTES, PdfRenderUnavailable, type PdfRenderWorker, type RenderWorkerLike } from "./pdf-render-client";
import { pdfOwnerDocument } from "./pdf-fonts";

/// Required local pdf.js version. Composition installs/bundles the dependency
/// and worker; this module never fetches a CDN or fabricates a loader.
export const PDFJS_VERSION = "6.3.289";

export interface PdfSearchHit {
  readonly page: number;
  readonly snippet: string;
}

/** Un rettangolo di una pagina, in punti dall'angolo in alto a sinistra. */
export interface PdfArea {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Una voce del sommario del PDF: il titolo, la pagina (da 1) e le figlie. */
export interface PdfOutlineItem {
  readonly title: string;
  /** `null` se la destinazione non porta a una pagina di questo PDF. */
  readonly page: number | null;
  readonly items: readonly PdfOutlineItem[];
}

/** Una voce del sommario come si mostra in fila: titolo, pagina e profondità. */
export interface PdfOutlineRow {
  readonly title: string;
  readonly page: number;
  readonly depth: number;
}

/** Quante voci del sommario si mostrano al più. */
export const PDF_OUTLINE_LIMIT = 500;

/**
 * Il sommario in fila, nell'ordine di lettura: le voci senza pagina restano
 * fuori, le loro figlie no.
 */
export function outlineRows(items: readonly PdfOutlineItem[], depth = 0, out: PdfOutlineRow[] = []): PdfOutlineRow[] {
  for (const item of items) {
    if (out.length >= PDF_OUTLINE_LIMIT) break;
    if (item.page !== null) out.push({ title: item.title.trim() || "—", page: item.page, depth });
    outlineRows(item.items, depth + 1, out);
  }
  return out;
}

/**
 * Riduce la famiglia che pdf.js dà a un testo (`"sans-serif"`, `"monospace"`,
 * il nome del font…) alla chiave che lo strato di testo sa misurare:
 * `m` monospaziato, `s` senza grazie, `r` con grazie. Senza questa riduzione
 * la misura cadeva sempre sul serif e la selezione non combaciava col testo.
 */
export function pdfFontKey(family: string): "m" | "s" | "r" {
  const f = family.toLowerCase();
  if (/mono|courier|consol|menlo/.test(f)) return "m";
  if (/sans|arial|helvet|verdana|tahoma|calibri|segoe/.test(f)) return "s";
  return "r";
}

/** Una voce del testo di una pagina PDF, in punti dall'angolo in alto a sinistra. */
export interface PdfEngineTextItem {
  readonly s: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly f: string;
  readonly eol: boolean;
  readonly a: number;
}

/** Richiesta di una tessera di pagina in pixel del dispositivo. */
export interface PdfEngineTileRequest {
  readonly index: number;
  readonly scale: number;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly night?: {
    readonly paper: readonly [number, number, number];
    readonly ink: readonly [number, number, number];
  };
}

export interface PdfEngine {
  readonly pageCount: number;
  /** Il sommario, vuoto se il PDF non ne ha. Facoltativo: un motore senza non ne offre. */
  outline?(): Promise<PdfOutlineItem[]>;
  /** Gli elementi di testo della pagina `index` (da 0), in punti dall'angolo in alto a sinistra. */
  pageText?(index: number): Promise<PdfEngineTextItem[]>;
  /** Una tessera della pagina `index` (da 0) in pixel del dispositivo alla scala data. */
  renderTile?(req: PdfEngineTileRequest): { promise: Promise<ImageBitmap | null>; cancel(): void };
  search(needle: string, limit?: number): Promise<PdfSearchHit[]>;
  renderPage(index: number, canvas: HTMLCanvasElement, scale?: number): Promise<void>;
  /**
   * La pagina `index` (da 0) a `scale` pixel per punto, come immagine da
   * mettere in un canvas `bitmaprenderer`: la disegna un worker, fuori dal
   * thread principale (#525), e finché il worker non c'è il thread principale.
   * `null` se una richiesta successiva l'ha superata. Le richieste di questo
   * metodo si superano fra loro, non quelle di `renderPage`. Facoltativa: un
   * motore senza (o una WebView senza `OffscreenCanvas`) disegna con
   * `renderPage`.
   */
  renderBitmap?(index: number, scale: number): Promise<ImageBitmap | null>;
  /**
   * Una miniatura della pagina `index` (da 0), larga `width` pixel CSS. Non
   * interrompe la resa della pagina. Facoltativa: senza, niente miniature.
   */
  renderThumbnail?(index: number, canvas: HTMLCanvasElement, width: number): Promise<void>;
  /** La misura della pagina `index` (da 0) in punti, girata come la si legge. */
  pageSize(index: number): Promise<readonly [number, number]>;
  /**
   * Disegna in `canvas` il rettangolo `area` della pagina `index`, a `scale`
   * pixel per punto: la parte che si vede di una pagina ingrandita. `false`
   * se una resa successiva l'ha interrotta, e allora il canvas è a metà.
   */
  renderArea(index: number, canvas: HTMLCanvasElement, scale: number, area: PdfArea): Promise<boolean>;
  /**
   * Il testo della pagina `index` (da 0) in `container`, come lo dispone
   * pdf.js: pezzi trasparenti sopra la pagina, che si scelgono e si copiano
   * (la scheda PDF nella nota, T45). Le posizioni sono in percento della
   * pagina; la misura dei caratteri la dà `--total-scale-factor` (pixel CSS
   * per punto PDF), che scrive chi ospita lo strato, come la sua misura.
   * Facoltativo: senza, il testo non si sceglie.
   */
  renderText?(index: number, container: HTMLElement): Promise<void>;
  destroy(): void;
}

/** Il nome dell'errore di pdf.js per un PDF che chiede una password. */
const PDF_PASSWORD_ERROR = "PasswordException";

/** Se `error` dice che il PDF è protetto da una password (pdf.js non lo apre senza). */
export function isPdfPasswordError(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { name?: unknown }).name === PDF_PASSWORD_ERROR;
}

/** Lo strato del testo di pdf.js (`TextLayer`), stretto a ciò che serve. */
export interface PdfJsTextLayer {
  render(): Promise<unknown>;
  cancel(): void;
}

export type PdfEngineLoader = (bytes: Uint8Array) => Promise<PdfEngine>;

/** Narrow pdf.js API. Composition injects a lazy import and its bundled worker URL. */
export interface PdfJsModule {
  version: string;
  GlobalWorkerOptions: { workerSrc: string };
  getDocument(source: { data: Uint8Array; ownerDocument?: Document }): {
    promise: Promise<{
      numPages: number;
      getPage(page: number): Promise<{
        getViewport(options: { scale: number; offsetX?: number; offsetY?: number }): { width: number; height: number };
        getTextContent(): Promise<{ items: Array<{ str?: string }> }>;
        render(options: { canvas: HTMLCanvasElement; canvasContext: CanvasRenderingContext2D; viewport: { width: number; height: number } }): {
          promise: Promise<void>;
          cancel(): void;
        };
      }>;
      // Il documento non ha `destroy` in pdf.js 6: lo chiude il task (`getDocument`),
      // e `destroy` del motore passa da lì (T91, rotta 6).
      getOutline?(): Promise<PdfJsOutline[] | null>;
      getDestination?(id: string): Promise<unknown[] | null>;
      getPageIndex?(ref: unknown): Promise<number>;
      /** Una copia dei byte del PDF (pdf.js li prende quando apre). */
      getData?(): Promise<Uint8Array>;
    }>;
    destroy(): Promise<void>;
  };
  /** Lo strato del testo; senza, il motore non offre `renderText`. */
  TextLayer?: new (options: { textContentSource: unknown; container: HTMLElement; viewport: unknown }) => PdfJsTextLayer;
}

/** Una voce del sommario come la dà pdf.js. */
interface PdfJsOutline {
  title?: string;
  dest?: unknown;
  items?: PdfJsOutline[];
}

/**
 * Un motore pdf.js. Con `makeRenderWorker` (il worker di
 * `pdf-render-worker.ts`) offre anche `renderBitmap`, se la WebView sa
 * disegnare fuori dallo schermo.
 */
export function makePdfJsLoader(
  importModule: () => Promise<PdfJsModule>,
  workerUrl: string,
  makeRenderWorker?: () => RenderWorkerLike,
): PdfEngineLoader {
  // Il caricatore è uno per l'app: una WebView che non sa disegnare nel
  // worker (niente OffscreenCanvas 2d o font nei worker) lo dice una volta, e
  // i PDF dopo non aprono un worker solo per sentirselo ridire.
  const support = { unsupported: false };
  return async (bytes) => {
    if (!workerUrl) throw new Error("PDF worker must be bundled locally");
    const worker = new URL(workerUrl, location.href);
    if (worker.origin !== location.origin || !["http:", "https:", "tauri:"].includes(worker.protocol)) {
      throw new Error("PDF worker must be bundled on the local app origin");
    }
    const pdfjs = await importModule();
    if (pdfjs.version !== PDFJS_VERSION) {
      throw new Error(`pdf.js ${pdfjs.version} does not match required ${PDFJS_VERSION}`);
    }
    pdfjs.GlobalWorkerOptions.workerSrc = worker.href;
    // Letta prima di `getDocument`, che dà i byte al worker di pdf.js.
    const size = bytes.byteLength;
    const loading = pdfjs.getDocument({ data: bytes, ownerDocument: pdfOwnerDocument(globalThis.document) });
    let document: Awaited<typeof loading.promise>;
    try {
      document = await loading.promise;
    } catch (error) {
      await loading.destroy();
      throw error;
    }
    let destroyed = false;
    let activeRender: { cancel(): void } | null = null;
    let renderGeneration = 0;
    const thumbnails = new Set<{ cancel(): void }>();
    const texts = new Set<PdfJsTextLayer>();
    // Si chiede se c'è prima di leggerlo: un modulo che non lo esporta (un
    // pdf.js ridotto, il modulo finto di un test) lascia la pagina senza
    // testo da scegliere, e la legge senza errori.
    const TextLayer = "TextLayer" in pdfjs ? pdfjs.TextLayer : undefined;
    // Le pagine in immagine: dal worker quando ha aperto il PDF, intanto (o
    // se non può) dal thread principale, in un canvas staccato.
    // Oltre `PDF_RENDER_WORKER_MAX_BYTES` il worker costerebbe troppa memoria:
    // le pagine si disegnano qui, come senza worker.
    const bitmaps = makeRenderWorker && !support.unsupported && size <= PDF_RENDER_WORKER_MAX_BYTES && typeof OffscreenCanvas === "function" && typeof createImageBitmap === "function" && document.getData
      ? bitmapRenderer(makeRenderWorker, document as PdfJsDocument & { getData(): Promise<Uint8Array> }, worker.href, () => destroyed, support)
      : null;
    // La pagina di una destinazione: per nome o già scritta, il cui primo
    // elemento è il riferimento alla pagina. Una che non si risolve non porta
    // da nessuna parte, e la voce resta senza pagina.
    const pageOf = async (dest: unknown): Promise<number | null> => {
      try {
        const explicit = typeof dest === "string" ? await document.getDestination?.(dest) : dest;
        if (!Array.isArray(explicit) || explicit.length === 0 || !document.getPageIndex) return null;
        const target = explicit[0];
        const index = typeof target === "number" ? target : await document.getPageIndex(target);
        return Number.isInteger(index) && index >= 0 && index < document.numPages ? index + 1 : null;
      } catch {
        return null;
      }
    };
    const outlineOf = async (items: readonly PdfJsOutline[], budget: { left: number }): Promise<PdfOutlineItem[]> => {
      const out: PdfOutlineItem[] = [];
      for (const item of items) {
        if (destroyed || budget.left <= 0) break;
        budget.left--;
        out.push({
          title: typeof item.title === "string" ? item.title : "",
          page: await pageOf(item.dest),
          items: await outlineOf(Array.isArray(item.items) ? item.items : [], budget),
        });
      }
      return out;
    };
    return {
      pageCount: document.numPages,
      async outline() {
        if (destroyed || !document.getOutline) return [];
        const items = await document.getOutline();
        return Array.isArray(items) ? outlineOf(items, { left: PDF_OUTLINE_LIMIT }) : [];
      },
      async search(needle, limit = 20) {
        if (destroyed || !needle.trim()) return [];
        const hits: PdfSearchHit[] = [];
        for (let index = 0; index < document.numPages && hits.length < limit; index++) {
          const page = await document.getPage(index + 1);
          const content = await page.getTextContent();
          const text = content.items.map((item) => item.str ?? "").join(" ");
          const found = text.toLowerCase().indexOf(needle.toLowerCase());
          if (found >= 0) hits.push({
            page: index + 1,
            snippet: text.slice(Math.max(0, found - 40), found + needle.length + 40),
          });
        }
        return hits;
      },
      async renderPage(index, canvas, scale = 1) {
        if (destroyed || index < 0 || index >= document.numPages) throw new Error("PDF page is unavailable");
        const generation = ++renderGeneration;
        activeRender?.cancel();
        const page = await document.getPage(index + 1);
        if (destroyed || generation !== renderGeneration) return;
        const viewport = page.getViewport({ scale });
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        canvas.style.width = `${viewport.width / scale}px`;
        canvas.style.height = `${viewport.height / scale}px`;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("PDF canvas is unavailable");
        const task = page.render({ canvas, canvasContext: context, viewport });
        activeRender = task;
        try {
          await task.promise;
        } catch (error) {
          if (!destroyed && generation === renderGeneration) throw error;
        } finally {
          if (activeRender === task) activeRender = null;
        }
      },
      async renderThumbnail(index, canvas, width) {
        if (destroyed || index < 0 || index >= document.numPages) throw new Error("PDF page is unavailable");
        const page = await document.getPage(index + 1);
        if (destroyed) return;
        const ratio = globalThis.devicePixelRatio || 1;
        const natural = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: natural.width > 0 ? (width / natural.width) * ratio : ratio });
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        canvas.style.width = `${width}px`;
        canvas.style.height = `${viewport.height / ratio}px`;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("PDF canvas is unavailable");
        const task = page.render({ canvas, canvasContext: context, viewport });
        thumbnails.add(task);
        try {
          await task.promise;
        } catch (error) {
          if (!destroyed) throw error;
        } finally {
          thumbnails.delete(task);
        }
      },
      async pageSize(index) {
        if (destroyed || index < 0 || index >= document.numPages) throw new Error("PDF page is unavailable");
        const viewport = (await document.getPage(index + 1)).getViewport({ scale: 1 });
        return [viewport.width, viewport.height] as const;
      },
      async renderArea(index, canvas, scale, area) {
        if (destroyed || index < 0 || index >= document.numPages) throw new Error("PDF page is unavailable");
        const generation = ++renderGeneration;
        activeRender?.cancel();
        const page = await document.getPage(index + 1);
        if (destroyed || generation !== renderGeneration) return false;
        // Lo spostamento porta l'angolo dell'area nell'origine del canvas.
        const viewport = page.getViewport({ scale, offsetX: -area.x * scale, offsetY: -area.y * scale });
        canvas.width = Math.max(1, Math.ceil(area.width * scale));
        canvas.height = Math.max(1, Math.ceil(area.height * scale));
        const context = canvas.getContext("2d");
        if (!context) throw new Error("PDF canvas is unavailable");
        const task = page.render({ canvas, canvasContext: context, viewport });
        activeRender = task;
        try {
          await task.promise;
          return !destroyed && generation === renderGeneration;
        } catch (error) {
          if (!destroyed && generation === renderGeneration) throw error;
          return false;
        } finally {
          if (activeRender === task) activeRender = null;
        }
      },
      async pageText(index) {
        if (destroyed || index < 0 || index >= document.numPages) throw new Error("PDF page is unavailable");
        const page = await document.getPage(index + 1);
        if (destroyed) throw new Error("PDF page is unavailable");
        const vp = page.getViewport({ scale: 1 });
        const content = await page.getTextContent();
        if (destroyed) throw new Error("PDF page is unavailable");
        const vt = (vp as unknown as { transform?: readonly number[] }).transform ?? [1, 0, 0, -1, 0, vp.height];
        const styles = (content as unknown as { styles?: Record<string, { fontFamily?: string }> }).styles ?? {};
        const out: PdfEngineTextItem[] = [];
        for (const raw of content.items as unknown as {
          str?: string;
          transform?: readonly number[];
          width?: number;
          height?: number;
          fontName?: string;
          hasEOL?: boolean;
        }[]) {
          if (typeof raw.str !== "string" || !Array.isArray(raw.transform) || raw.transform.length < 6) continue;
          const t = raw.transform;
          // Composizione della matrice della vista con quella dell'elemento di testo.
          const a = vt[0]! * t[0]! + vt[2]! * t[1]!;
          const b = vt[1]! * t[0]! + vt[3]! * t[1]!;
          const c = vt[0]! * t[2]! + vt[2]! * t[3]!;
          const d = vt[1]! * t[2]! + vt[3]! * t[3]!;
          const tx = vt[0]! * t[4]! + vt[2]! * t[5]! + vt[4]!;
          const ty = vt[1]! * t[4]! + vt[3]! * t[5]! + vt[5]!;
          const h = Math.hypot(c, d) || Math.abs(raw.height ?? 0) || Math.hypot(a, b);
          out.push({
            s: raw.str,
            x: tx,
            y: ty - h,
            w: Math.max(0, raw.width ?? 0),
            h,
            f: pdfFontKey(styles[raw.fontName ?? ""]?.fontFamily ?? raw.fontName ?? ""),
            eol: Boolean(raw.hasEOL),
            a: Math.atan2(b, a),
          });
        }
        return out;
      },
      renderTile(req) {
        if (destroyed || req.index < 0 || req.index >= document.numPages) {
          return { promise: Promise.reject(new Error("PDF page is unavailable")), cancel() {} };
        }
        let cancelled = false;
        let cancelCurrent: (() => void) | null = null;
        const renderMainThread = async (): Promise<ImageBitmap | null> => {
          if (cancelled || destroyed) return null;
          const page = await document.getPage(req.index + 1);
          if (cancelled || destroyed) return null;
          const viewport = page.getViewport({ scale: req.scale, offsetX: -req.x, offsetY: -req.y });
          const canvas = window.document.createElement("canvas");
          canvas.width = Math.max(1, Math.ceil(req.w));
          canvas.height = Math.max(1, Math.ceil(req.h));
          const context = canvas.getContext("2d");
          if (!context) throw new Error("PDF canvas is unavailable");
          context.fillStyle = "#fff";
          context.fillRect(0, 0, canvas.width, canvas.height);
          const task = page.render({ canvas, canvasContext: context, viewport });
          cancelCurrent = () => task.cancel();
          try {
            await task.promise;
          } catch (error) {
            if (cancelled || destroyed) return null;
            throw error;
          }
          if (cancelled || destroyed) return null;
          if (req.night && typeof context.getImageData === "function") {
            night(context, canvas.width, canvas.height, req.night.paper, req.night.ink);
          }
          return await createImageBitmap(canvas);
        };
        const promise = (async (): Promise<ImageBitmap | null> => {
          if (bitmaps?.renderTile) {
            const handle = bitmaps.renderTile(req);
            cancelCurrent = () => handle.cancel();
            try {
              return await handle.promise;
            } catch (error) {
              if (error instanceof PdfRenderUnavailable) {
                return await renderMainThread();
              }
              throw error;
            }
          }
          return await renderMainThread();
        })();
        return {
          promise,
          cancel() {
            cancelled = true;
            cancelCurrent?.();
          },
        };
      },
      ...(bitmaps ? {
        renderBitmap(index: number, scale: number) {
          if (destroyed || index < 0 || index >= document.numPages) return Promise.reject(new Error("PDF page is unavailable"));
          return bitmaps.render(index, scale);
        },
      } : {}),
      ...(TextLayer ? {
        async renderText(index: number, container: HTMLElement) {
          if (destroyed || index < 0 || index >= document.numPages) throw new Error("PDF page is unavailable");
          const page = await document.getPage(index + 1);
          if (destroyed) throw new Error("PDF page is unavailable");
          const textContentSource = await page.getTextContent();
          if (destroyed) throw new Error("PDF page is unavailable");
          // La scala 1 basta: pdf.js misura i pezzi in proporzione, e la
          // misura vera la dà `--total-scale-factor` di chi ospita.
          const layer = new TextLayer({ textContentSource, container, viewport: page.getViewport({ scale: 1 }) });
          // pdf.js scrive la misura dello strato con le variabili del suo
          // visore (`--scale-round-x`): qui la misura è di chi lo ospita.
          container.style.removeProperty("width");
          container.style.removeProperty("height");
          texts.add(layer);
          try {
            await layer.render();
          } catch (error) {
            if (!destroyed) throw error;
          } finally {
            texts.delete(layer);
          }
        },
      } : {}),
      destroy() {
        if (destroyed) return;
        destroyed = true;
        renderGeneration++;
        activeRender?.cancel();
        for (const task of thumbnails) task.cancel();
        for (const layer of texts) layer.cancel();
        bitmaps?.destroy();
        // Il task di caricamento chiude il documento e il suo worker (pdf.js 6:
        // `PDFDocumentProxy` non ha `destroy`). T91, rotta 6.
        void loading.destroy();
      },
    };
  };
}

type PdfJsDocument = Awaited<ReturnType<PdfJsModule["getDocument"]>["promise"]>;

/**
 * Le pagine di `document` in immagine. Il worker si apre alla prima pagina
 * chiesta, e intanto le pagine si disegnano qui; una pagina che il worker non
 * disegna si disegna qui, e un worker che non sa disegnare, che non apre il
 * PDF o che cade non si usa più.
 */
function bitmapRenderer(
  makeWorker: () => RenderWorkerLike,
  document: PdfJsDocument & { getData(): Promise<Uint8Array> },
  workerSrc: string,
  closed: () => boolean,
  support: { unsupported: boolean },
) {
  let state: "idle" | "opening" | "ready" | "off" = "idle";
  let renderer: PdfRenderWorker | null = null;
  /// Chiuso il documento, l'apertura del worker rifiuta subito e lo chiude.
  const closing = new AbortController();
  let generation = 0;
  let running: { cancel(): void } | null = null;
  let scratch: HTMLCanvasElement | null = null;

  async function start(): Promise<void> {
    state = "opening";
    try {
      // Il PDF di un altro documento ha già scoperto che il worker non sa
      // disegnare: questo non ci prova.
      if (support.unsupported) throw new PdfRenderUnavailable("unsupported");
      const bytes = await document.getData();
      if (closed()) return;
      // `bytes` è la copia di pdf.js, solo per il worker: passa a lui intera
      // (`transfer`), e qui non ne resta niente.
      const opened = await openPdfRenderWorker(makeWorker(), { bytes, workerSrc, version: PDFJS_VERSION }, { signal: closing.signal });
      if (closed()) {
        opened.destroy();
        return;
      }
      renderer = opened;
      state = "ready";
    } catch (error) {
      // Niente worker: le pagine restano al thread principale, come prima.
      if (error instanceof PdfRenderUnavailable && error.reason === "unsupported") support.unsupported = true;
      state = "off";
    }
  }

  async function here(index: number, scale: number, mine: number): Promise<ImageBitmap | null> {
    const page = await document.getPage(index + 1);
    if (closed() || mine !== generation) return null;
    const viewport = page.getViewport({ scale });
    scratch ??= globalThis.document.createElement("canvas");
    scratch.width = Math.max(1, Math.ceil(viewport.width));
    scratch.height = Math.max(1, Math.ceil(viewport.height));
    const context = scratch.getContext("2d");
    if (!context) throw new Error("PDF canvas is unavailable");
    const task = page.render({ canvas: scratch, canvasContext: context, viewport });
    running = task;
    try {
      await task.promise;
    } catch (error) {
      if (!closed() && mine === generation) throw error;
      return null;
    } finally {
      if (running === task) running = null;
    }
    if (closed() || mine !== generation) return null;
    return fresh(await createImageBitmap(scratch), mine);
  }

  /// La pagina, se è ancora quella chiesta per ultima a documento aperto;
  /// altrimenti si chiude e non c'è.
  function fresh(bitmap: ImageBitmap | null, mine: number): ImageBitmap | null {
    if (bitmap && (closed() || mine !== generation)) {
      bitmap.close();
      return null;
    }
    return bitmap;
  }

  return {
    async render(index: number, scale: number): Promise<ImageBitmap | null> {
      const mine = ++generation;
      running?.cancel();
      if (state === "idle") void start();
      if (state === "ready" && renderer) {
        try {
          return fresh(await renderer.render(index, scale), mine);
        } catch (error) {
          // Il worker è caduto, bloccato oltre il tempo (e allora non si usa
          // più) o non sa disegnare questa pagina: la si disegna qui.
          if (error instanceof PdfRenderUnavailable) {
            renderer = null;
            state = "off";
          }
          if (closed() || mine !== generation) return null;
        }
      }
      return here(index, scale, mine);
    },
    renderTile(req: PdfEngineTileRequest): { promise: Promise<ImageBitmap | null>; cancel(): void } {
      if (state === "idle") void start();
      if (state === "ready" && renderer?.renderTile) {
        const active = renderer.renderTile(req);
        return {
          promise: active.promise.catch((error) => {
            if (error instanceof PdfRenderUnavailable) {
              renderer = null;
              state = "off";
            }
            throw error;
          }),
          cancel: () => active.cancel(),
        };
      }
      return {
        promise: Promise.reject(new PdfRenderUnavailable("failed", "worker not ready")),
        cancel() {},
      };
    },
    destroy(): void {
      generation++;
      running?.cancel();
      renderer?.destroy();
      renderer = null;
      closing.abort();
      state = "off";
    },
  };
}
