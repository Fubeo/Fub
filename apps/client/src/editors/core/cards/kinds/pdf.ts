// La scheda PDF della lavagna (N6 T6): una pagina alla volta, intera nella
// scheda e al centro, con le sue proporzioni (A-20, T39), con «3 / 24» in
// basso e ‹ › ai lati. La proporzione della pagina va in `--page-ratio` del
// canvas, e la geometria la fa `structure.css` (la più grande che entra).
//
// Viva, la scheda apre un `PdfEngine` (pdf.js) e disegna la pagina corrente
// in un canvas fuori dal DOM; a resa finita la copia nel canvas che si vede e
// la mette nella cache delle immagini ferme (parte `page-N@larghezza`). Ferma,
// chiude il motore (un PDF chiuso non tiene il worker) e mostra l'immagine
// della pagina dalla cache, se c'è.
//
// Il canvas che si vede non è mai quello della cache: la cache chiude (porta
// a 0×0) chi esce, e la scheda resterebbe bianca. Le rese si disegnano fuori
// dal DOM, così una resa interrotta non lascia mai mezza pagina in vista, e
// vince l'ultima chiesta: ogni attesa guarda un contatore di generazione, e
// dopo `destroy` nessuna risposta tardiva tocca il DOM né la cache.
//
// La scheda legge e basta: sfogliare non cambia il file né il `.canvas`
// (D-5 del piano N6). La pagina mostrata la ricorda la tela su questo
// computer (T36): la scheda parte da `initialPage`, e dice ogni cambio con
// `pageChanged`.
//
// L'inchiostro sulla pagina (T19): `pageBox()` dice quale pagina si vede, la
// sua misura in punti PDF (come la dà pdf.js, con la rotazione) e dove sta
// nella scheda. Da ferma la misura viene dall'immagine in cache, che la
// porta con sé (`CardSnapshot.pageSize`); ogni volta che l'immagine in vista
// cambia pagina, o va via, la scheda lo dice con `pageShown`. La pagina
// intera al centro fa sì che il rettangolo misurato sia il riquadro del
// contenuto (`contentAspect`, la proporzione della pagina, T39): la stessa
// regola che un altro programma rifà con i soli dati del file.
//
// Il testo della pagina (T45): sulla pagina viva, appena il puntatore o il
// fuoco ci arrivano, la scheda chiede a pdf.js il testo della pagina in vista
// (`renderText`) e lo stende in uno strato trasparente sopra il canvas,
// `canvas-card-pdf-text`, che si sceglie e si copia dove chi ospita lo
// lascia fare (la nota, da attiva; sulla lavagna resta inerte). Lo strato è
// della pagina che si vede: cambiata la pagina, o fermata la scheda, va via.
// Un PDF protetto da una password lo dice col suo nome, senza aprirlo.

import { t } from "../../../../i18n/strings";
import { isPdfPasswordError, type PdfEngine, type PdfEngineLoader } from "../../../media/pdf-engine";
import { pdfPageFromFragment } from "../../../media/pdf-ids";
import type { CanvasNode } from "../../../canvas/model";
import {
  snapshotPart,
  type CardContext,
  type CardMode,
  type CardPageBox,
  type CardRenderer,
  type CardSize,
  type CardView,
  type Rect,
} from "../contract";

/// Ciò che la scheda PDF chiede a chi la monta.
export interface PdfCardPort {
  /// I byte del file; `null` se il file non c'è.
  read(path: string): Promise<Uint8Array | null>;
  /// Apre i byte in un motore pdf.js.
  load: PdfEngineLoader;
  /// Avvisa quando il file cambia; restituisce come smettere.
  watch(path: string, changed: () => void): () => void;
}

/// Quante volte la larghezza della scheda può essere la resa, al più, in
/// pixel del dispositivo: oltre, ingrandire la lavagna non aggiunge dettaglio.
export const PDF_CARD_MAX_SCALE = 2;

/// Che cosa mostra la scheda PDF, in `data-card-state` della radice (T93): la
/// tela lo legge per il gesto di Invio e del doppio clic. Come la nota, l'immagine
/// e il foglio: «placeholder» niente, «loading» carica, «content» la pagina,
/// «unreadable» non si mostra, «missing» il file manca.
type PdfCardState = "placeholder" | "loading" | "content" | "unreadable" | "missing";

export function pdfCardRenderer(port: PdfCardPort): CardRenderer {
  return {
    kinds: ["pdf"],
    mount: (node, host, mode, context) => mountPdfCard(node, host, mode, context, port),
  };
}

/// La pagina di partenza dal `subpath` (`#page=3`, da 1); `null` se non la dice.
export function pdfCardStartPage(subpath: string | null): number | null {
  return subpath === null ? null : pdfPageFromFragment(subpath);
}

/// La pagina da cui parte la scheda: quella ricordata (`initialPage`), se è
/// un intero da 1 in su, sennò quella del `subpath`, sennò la prima.
export function pdfCardFirstPage(context: Pick<CardContext, "subpath" | "initialPage">): number {
  const remembered = context.initialPage;
  if (typeof remembered === "number" && Number.isSafeInteger(remembered) && remembered >= 1) return remembered;
  return pdfCardStartPage(context.subpath) ?? 1;
}

function mountPdfCard(
  _node: CanvasNode,
  host: HTMLElement,
  initialMode: CardMode,
  context: CardContext,
  port: PdfCardPort,
): CardView {
  const { path, snapshots, lifetime } = context;

  const root = document.createElement("div");
  root.className = "canvas-card-pdf";
  root.dataset.cardKind = "pdf";
  root.dataset.cardState = "placeholder";
  const screen = document.createElement("canvas");
  screen.className = "canvas-card-pdf-page";
  screen.hidden = true;
  // Intera nella scheda, qualunque sia la densità della resa: la misura la
  // dà `structure.css` con la proporzione della pagina (`--page-ratio`).
  screen.setAttribute("role", "img");
  screen.setAttribute("aria-label", path.split("/").pop() || path);
  const message = document.createElement("p");
  message.className = "canvas-card-pdf-message";
  message.hidden = true;
  const previous = arrow("canvas-card-pdf-previous", "‹", t("canvas.card.previous_page"));
  const next = arrow("canvas-card-pdf-next", "›", t("canvas.card.next_page"));
  const status = document.createElement("span");
  status.className = "canvas-card-pdf-status";
  status.hidden = true;
  root.append(screen, message, previous, next, status);
  host.append(root);
  /// Lo strato del testo della pagina in vista (T45), quando c'è.
  let text: HTMLElement | null = null;
  /// La pagina che lo strato del testo mostra, o che si sta stendendo.
  let textPage: number | null = null;
  /// Cresce a ogni strato chiesto e a ogni strato tolto: risponde solo l'ultimo.
  let texting = 0;
  /// Il puntatore o il fuoco sono arrivati sulla scheda: il testo serve.
  let wantText = false;

  let mode: CardMode = initialMode;
  let destroyed = false;
  let engine: PdfEngine | null = null;
  /// Cresce a ogni apertura e a ogni chiusura del motore.
  let opening = 0;
  /// Cresce a ogni resa chiesta: risponde solo l'ultima.
  let drawing = 0;
  /// Le pagine del file, note dall'ultima apertura; `null` se mai aperto.
  let pageCount: number | null = null;
  let page = pdfCardFirstPage(context);
  /// La parte della cache che il canvas in vista mostra, o `null`.
  let shown: string | null = null;
  /// La pagina che il canvas in vista mostra e la sua misura in punti PDF;
  /// `null` se non si vede una pagina, o se la sua misura non si sa.
  let shownPage: number | null = null;
  let shownSize: CardSize | null = null;
  /// L'ultimo rettangolo della pagina misurato, con la pagina e la misura
  /// della scheda di allora: vale finché non cambiano, anche quando il
  /// corpo non si può misurare (nascosto da lontano).
  let measured: { readonly rect: Rect; readonly page: number; readonly width: number; readonly height: number } | null = null;

  previous.hidden = true;
  next.hidden = true;
  lifetime.listen(previous, "click", () => void go(page - 1));
  lifetime.listen(next, "click", () => void go(page + 1));
  // Il testo serve a chi lo sceglie: si stende quando il puntatore o il fuoco
  // arrivano, mai da solo su tutte le schede vive.
  const wanted = (): void => {
    wantText = true;
    showText();
  };
  lifetime.listen(root, "pointerenter", wanted);
  lifetime.listen(root, "focusin", wanted);
  // Smettere di ascoltare il file è di `destroy`, che la vita della scheda
  // chiama anche se la tela la chiude senza passare da `destroy`.
  const unwatch = port.watch(path, changed);
  lifetime.add(destroy);

  /// La larghezza della resa in pixel del dispositivo: la scheda per lo zoom
  /// e la densità dello schermo, al più due volte la scheda.
  function pixelWidth(): number {
    const width = context.size().width;
    const ratio = globalThis.devicePixelRatio || 1;
    const scale = Math.min(Math.max(context.zoom(), 0) * ratio, PDF_CARD_MAX_SCALE);
    return Math.max(1, Math.round(width * scale));
  }

  function partOf(n: number): string {
    return snapshotPart(`page-${n}`, pixelWidth());
  }

  function updateChrome(): void {
    const live = mode === "live" && engine !== null && pageCount !== null;
    const several = pageCount !== null && pageCount > 1;
    previous.hidden = !live || !several;
    next.hidden = !live || !several;
    previous.disabled = page <= 1;
    next.disabled = pageCount === null || page >= pageCount;
    if (pageCount === null) {
      status.hidden = true;
      status.textContent = "";
    } else {
      status.hidden = false;
      status.textContent = t("canvas.card.page", { page, pages: pageCount });
    }
  }

  function say(text: string | null): void {
    message.hidden = text === null;
    message.textContent = text ?? "";
  }

  /// Dice alla tela che cosa mostra la scheda (T93).
  function showing(state: PdfCardState): void {
    root.dataset.cardState = state;
  }

  /// Copia un'immagine della pagina `n`, di misura `size` in punti, nel
  /// canvas in vista.
  function present(source: ImageBitmap | HTMLCanvasElement, part: string, n: number, size: CardSize | null): void {
    screen.width = source.width;
    screen.height = source.height;
    screen.getContext("2d")?.drawImage(source, 0, 0);
    // La proporzione della pagina in punti, se si sa; sennò quella della resa.
    const ratio = size ? size.width / size.height : source.width / source.height;
    // Anche sulla radice: il velo di Notte della nota (`::after`, T45) sta
    // sulla pagina con la stessa misura.
    for (const element of [screen, root]) {
      if (Number.isFinite(ratio) && ratio > 0) element.style.setProperty("--page-ratio", String(ratio));
      else element.style.removeProperty("--page-ratio");
    }
    screen.hidden = false;
    shown = part;
    say(null);
    showing("content");
    seePage(n, size);
    showText();
  }

  function blank(): void {
    screen.width = 0;
    screen.height = 0;
    screen.hidden = true;
    shown = null;
    showing("placeholder");
    seePage(null, null);
  }

  /// Tiene la pagina in vista; se è cambiata, la tela ridisegna l'inchiostro
  /// di pagina della scheda.
  function seePage(n: number | null, size: CardSize | null): void {
    const same = n === shownPage && sameSize(size, shownSize);
    shownPage = n;
    shownSize = size;
    if (textPage !== null && textPage !== n) dropText();
    if (!same && !destroyed) context.pageShown?.();
  }

  /// Mostra la pagina dalla cache, se c'è a questa larghezza.
  function fromCache(n: number): boolean {
    const part = partOf(n);
    if (shown === part) return true;
    const cached = snapshots.get(path, part);
    if (!cached) return false;
    present(cached.bitmap, part, n, pointSize(cached.pageSize?.width, cached.pageSize?.height));
    return true;
  }

  /// Stende il testo della pagina in vista sopra il canvas (T45), se serve e
  /// se si può: la scheda viva, una pagina in vista con la sua misura, un
  /// motore che sa farlo. Uno strato chiesto per una pagina che nel frattempo
  /// è cambiata non entra.
  function showText(): void {
    const loaded = engine;
    const n = shownPage;
    if (!wantText || destroyed || mode !== "live" || loaded === null || !loaded.renderText || n === null || shownSize === null) return;
    if (textPage === n) {
      scaleText();
      return;
    }
    dropText();
    const ticket = ++texting;
    textPage = n;
    const layer = document.createElement("div");
    layer.className = "canvas-card-pdf-text";
    void loaded.renderText(n - 1, layer).then(() => {
      if (ticket !== texting || destroyed || engine !== loaded || shownPage !== n) return;
      text = layer;
      screen.after(layer);
      scaleText();
    }, () => {
      // Senza testo la pagina si guarda lo stesso.
      if (ticket === texting) textPage = null;
    });
  }

  /// La misura dello strato del testo: quella del canvas in vista, e i
  /// caratteri in proporzione (`--total-scale-factor`, pixel per punto).
  function scaleText(): void {
    if (!text || !shownSize) return;
    const ratio = shownSize.width / shownSize.height;
    text.style.setProperty("--page-ratio", String(ratio));
    const width = screen.clientWidth;
    if (width > 0) text.style.setProperty("--total-scale-factor", String(width / shownSize.width));
  }

  function dropText(): void {
    texting++;
    textPage = null;
    text?.remove();
    text = null;
  }

  /// La pagina che si vede e dove sta nella scheda (T19); `null` se non se
  /// ne vede una, o se la sua misura in punti non si sa.
  function pageBox(): CardPageBox | null {
    if (destroyed || screen.hidden || shownPage === null || shownSize === null) return null;
    const rect = pageRect(shownPage);
    return rect ? { page: shownPage, size: shownSize, rect } : null;
  }

  /// La proporzione della pagina che si vede (T39): la sua misura in punti, o
  /// quella dell'immagine se la misura non si sa; `null` se non si vede una
  /// pagina.
  function contentAspect(): number | null {
    if (destroyed || screen.hidden) return null;
    const ratio = shownSize ? shownSize.width / shownSize.height : screen.width / screen.height;
    return Number.isFinite(ratio) && ratio > 0 ? ratio : null;
  }

  /// Il rettangolo del canvas in vista, in unità della lavagna dall'angolo in
  /// alto a sinistra della scheda: misurato sullo schermo e diviso per la
  /// scala della scheda, così vale a ogni zoom e segue il corpo che scorre.
  /// Se adesso non si misura (il corpo nascosto da lontano), l'ultima misura
  /// della stessa pagina alla stessa misura della scheda; sennò `null`.
  function pageRect(n: number): Rect | null {
    const { width, height } = context.size();
    const card = host.closest<HTMLElement>(".canvas-node") ?? host;
    const outer = card.getBoundingClientRect();
    const inner = screen.getBoundingClientRect();
    if (outer.width > 0 && inner.width > 0 && inner.height > 0 && width > 0) {
      const k = width / outer.width;
      const rect: Rect = {
        // L'inchiostro sta dentro il bordo della scheda (`inset: 0`).
        x: (inner.left - outer.left) * k - card.clientLeft,
        y: (inner.top - outer.top) * k - card.clientTop,
        width: inner.width * k,
        height: inner.height * k,
      };
      measured = { rect, page: n, width, height };
      return rect;
    }
    if (measured && measured.page === n && measured.width === width && measured.height === height) return measured.rect;
    return null;
  }

  async function open(): Promise<void> {
    const ticket = ++opening;
    if (!fromCache(page)) {
      say(t("canvas.card.loading"));
      showing("loading");
    }
    let bytes: Uint8Array | null;
    try {
      bytes = await port.read(path);
    } catch {
      if (ticket === opening) unreadable();
      return;
    }
    if (ticket !== opening) return;
    if (bytes === null) {
      say(null);
      showing("missing");
      context.missing();
      return;
    }
    let loaded: PdfEngine;
    try {
      loaded = await port.load(bytes);
    } catch (error) {
      if (ticket === opening) unreadable(isPdfPasswordError(error));
      return;
    }
    if (ticket !== opening) {
      loaded.destroy();
      return;
    }
    engine = loaded;
    const count = Math.max(0, Math.floor(loaded.pageCount));
    if (count < 1) {
      closeEngine();
      unreadable();
      return;
    }
    const first = pageCount === null;
    pageCount = count;
    // Al primo avvio una pagina fuori dall'intervallo torna alla prima; dopo
    // (il file è cambiato) si resta il più vicino possibile.
    const wanted = page;
    page = first ? (page > count ? 1 : page) : Math.min(page, count);
    if (page !== wanted) context.pageChanged?.(page);
    updateChrome();
    await draw();
  }

  async function draw(): Promise<void> {
    const loaded = engine;
    if (loaded === null || mode !== "live") return;
    const ticket = ++drawing;
    const n = page;
    if (fromCache(n)) {
      // L'immagine c'era già; il motore adesso c'è, e col motore il testo.
      showText();
      return;
    }
    const part = partOf(n);
    try {
      const [width, height] = await loaded.pageSize(n - 1);
      if (ticket !== drawing || engine !== loaded) return;
      const size = pointSize(width, height);
      const frame = document.createElement("canvas");
      const scale = width > 0 ? pixelWidth() / width : 1;
      await loaded.renderPage(n - 1, frame, scale);
      if (ticket !== drawing || engine !== loaded) return;
      // Prima in vista, poi in cache: un'immagine troppo grande per la
      // cache vi entra chiusa, e non deve sparire dalla scheda.
      present(frame, part, n, size);
      snapshots.put(path, part, { bitmap: frame, bytes: frame.width * frame.height * 4, ...(size ? { pageSize: size } : {}) });
    } catch {
      if (ticket === drawing && engine === loaded) unreadable();
    }
  }

  /// Il file non si mostra: rotto, o protetto da una password (`locked`).
  function unreadable(locked = false): void {
    blank();
    const name = path.split("/").pop() || path;
    say(t(locked ? "canvas.card.pdf_locked" : "canvas.card.unreadable", { name }));
    showing("unreadable");
  }

  async function go(n: number): Promise<void> {
    if (mode !== "live" || engine === null || pageCount === null) return;
    const target = Math.min(Math.max(1, n), pageCount);
    if (target === page) return;
    page = target;
    context.pageChanged?.(page);
    updateChrome();
    await draw();
  }

  function closeEngine(): void {
    opening++;
    drawing++;
    dropText();
    const loaded = engine;
    engine = null;
    loaded?.destroy();
  }

  function changed(): void {
    if (destroyed) return;
    snapshots.forget(path);
    if (mode === "live") {
      closeEngine();
      blank();
      void open();
    } else {
      blank();
    }
  }

  function freeze(): void {
    closeEngine();
    // Resta l'immagine della pagina dalla cache; se non c'è e il canvas in
    // vista ha un'altra pagina (una resa interrotta), meglio niente.
    if (!fromCache(page)) blank();
    say(null);
    updateChrome();
  }

  function setMode(wanted: CardMode): void {
    if (destroyed || wanted === mode) return;
    mode = wanted;
    if (mode === "live") void open();
    else freeze();
  }

  function key(event: KeyboardEvent): boolean {
    if (destroyed || mode !== "live" || engine === null || pageCount === null) return false;
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
    switch (event.key) {
      case "PageUp":
      case "ArrowLeft":
        void go(page - 1);
        return true;
      case "PageDown":
      case "ArrowRight":
        void go(page + 1);
        return true;
      case "Home":
        void go(1);
        return true;
      case "End":
        void go(pageCount);
        return true;
      default:
        return false;
    }
  }

  function resize(): void {
    if (destroyed) return;
    if (mode === "live") void draw();
    else fromCache(page);
    scaleText();
  }

  function destroy(): void {
    if (destroyed) return;
    destroyed = true;
    closeEngine();
    unwatch();
    root.remove();
  }

  updateChrome();
  if (mode === "live") void open();
  else fromCache(page);

  return {
    setMode,
    resize,
    key,
    page: () => page,
    pageBox,
    contentAspect,
    destroy,
  };
}

/// Una misura in punti: due numeri finiti maggiori di zero; `null` altrimenti.
function pointSize(width: number | undefined, height: number | undefined): CardSize | null {
  if (typeof width !== "number" || typeof height !== "number") return null;
  return Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0 ? { width, height } : null;
}

function sameSize(a: CardSize | null, b: CardSize | null): boolean {
  return a === b || (a !== null && b !== null && a.width === b.width && a.height === b.height);
}

/// Le pagine di un PDF per «Spargi le pagine» (T72), con la stessa porta della
/// scheda: si apre il file per ogni chiamata e si chiude subito dopo.
export interface PdfPagesReader {
  /// Quante pagine ha il PDF `path` (almeno una); `null` se il file manca o non si apre.
  count(path: string): Promise<number | null>;
  /// La misura in punti (come la legge pdf.js) delle pagine `pages` (da 1), nello
  /// stesso ordine; `null` per una pagina che non si legge.
  sizes(path: string, pages: readonly number[]): Promise<readonly (PdfPageSize | null)[]>;
}

/// La misura di una pagina in punti.
export interface PdfPageSize {
  readonly width: number;
  readonly height: number;
}

export function pdfPagesReader(port: PdfCardPort): PdfPagesReader {
  return {
    count: async (path) => (await withPdf(port, path, async (engine) => {
      const count = Math.floor(engine.pageCount);
      return count >= 1 ? count : null;
    })) ?? null,
    sizes: async (path, pages) => {
      const sizes = await withPdf(port, path, async (engine) => {
        const found: (PdfPageSize | null)[] = [];
        for (const page of pages) found.push(await pageSizeOf(engine, page));
        return found;
      });
      return sizes ?? pages.map(() => null);
    },
  };
}

/// Apre il PDF `path` con la porta, chiama `use` e chiude il motore. `null` se il
/// file manca, non si apre o `use` fallisce: chi chiama non riceve mai un errore.
async function withPdf<T>(
  port: PdfCardPort,
  path: string,
  use: (engine: PdfEngine) => Promise<T>,
): Promise<T | null> {
  let bytes: Uint8Array | null;
  try {
    bytes = await port.read(path);
  } catch {
    return null;
  }
  if (bytes === null) return null;
  let engine: PdfEngine;
  try {
    engine = await port.load(bytes);
  } catch {
    return null;
  }
  try {
    return await use(engine);
  } catch {
    return null;
  } finally {
    engine.destroy();
  }
}

/// La misura della pagina `page` (da 1); `null` se pdf.js non la dà o non è una misura.
async function pageSizeOf(engine: PdfEngine, page: number): Promise<PdfPageSize | null> {
  try {
    const [width, height] = await engine.pageSize(page - 1);
    return Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0 ? { width, height } : null;
  } catch {
    return null;
  }
}

function arrow(className: string, glyph: string, label: string): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = className;
  button.textContent = glyph;
  button.setAttribute("aria-label", label);
  button.title = label;
  return button;
}
