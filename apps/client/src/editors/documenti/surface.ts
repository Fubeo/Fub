// La superficie del documento nuovo (piano dell'editor Word, T21), dietro la
// bandiera di sviluppo (`flag.ts`): monta `.dx` nel riquadro, apre il worker
// del motore, legge il pacchetto, apre il documento, chiede i caratteri al
// broker, impagina, dipinge le pagine vicine allo schermo e monta le parti.
// Smontata, chiude tutto: worker, caratteri, immagini, tele, ascolti.
//
// Viene da `dxLay`, `dxPaintVis` e `docxMount` del prototipo
// (`PLAN-ui/src/docx-view.js`). Le differenze, con la ragione:
// - la carta non ha una tela sola ma le tessere del pittore (`paint/tiles.ts`,
//   T20): una pagina grande resta nel tetto di memoria della tela;
// - niente barra: è della parte `bar` (T27); lo zoom per ora segue la
//   larghezza del riquadro, come il prototipo quando nessuno lo sceglie;
// - Scrittura impagina come Pagina, e la carta resta chiara anche col tema
//   scuro: la colonna della Scrittura e la carta adattata (che vuole i colori
//   del file portati sul tema, nel pittore) arrivano con la parte `views` (T28);
// - i margini della guida (`--mt`…) restano a zero: il motore non li dà
//   ancora nella lista, e la guida si vede solo quando la carta cambia (T28).
import type { EditorSurface, SurfaceMountContext, SurfaceStatusItem } from "../core/registry";
import { requireMode } from "../core/surface-modes";
import { RICH_FAMILY, RICH_PROFILE } from "../core/component-surfaces";
import { RICH_MODES, RICH_PAGE_MODE, RICH_READING_MODE, RICH_WRITING_MODE } from "../rich/surface";
import type { DocumentPackagePort, PackageMeta } from "../../host/contract-documents";
import { t } from "../../i18n/strings";
import { shownLook, type Look } from "../../theme/content-look";
import { createDocWorkerClient, type DocPageList, type DocWorkerClient } from "./engine/client";
import type { DocSelection, DocWorkerPort } from "./engine/protocol";
import { createFontBroker, type FontBroker, type FontBrokerDeps } from "./fonts/broker";
import type { SystemFonts } from "./fonts/system";
import { createDocImages, type DocImages } from "./paint/images";
import { createInkPainter } from "./paint/ink";
import type { Rendition } from "./paint/rendition";
import { createPainter, type Painter } from "./paint/tiles";
import {
  createPartContext,
  type DocumentHandle,
  type DxMode,
  type DxPart,
  type PaneState,
  type PartContextHandle,
} from "./context";
import { dxText } from "./strings";

/** I pixel CSS di un punto a zoom 1. */
export const DX_PX = 96 / 72;
/** Lo spazio fra una pagina e l'altra, in punti. */
export const DX_GAP = 14;
/** Lo zoom più piccolo e più grande. */
export const DX_Z = { min: 0.25, max: 3 } as const;
/** Lo zoom che la carta non supera quando segue la larghezza del riquadro. */
const FIT_MAX = 1.25;
/** Il margine orizzontale del palco (`.dx-scroll`, 20 + 20 px). */
const SIDE_PX = 40;

/** Lo zoom che fa stare la pagina larga `pagePt` in un riquadro largo `width` px. */
export function fitZoom(width: number, pagePt: number): number {
  if (!(pagePt > 0)) return 1;
  const fit = Math.min((width - SIDE_PX) / (pagePt * DX_PX), FIT_MAX);
  return Math.min(DX_Z.max, Math.max(DX_Z.min, Number.isFinite(fit) ? fit : 1));
}

/** Le pagine una sotto l'altra: dove comincia ognuna, la larghezza e l'altezza del palco, in punti. */
export function layPages(sizes: readonly { readonly w: number; readonly h: number }[]): {
  readonly tops: readonly number[];
  readonly pw: number;
  readonly sh: number;
} {
  const tops: number[] = [];
  let y = 0;
  let pw = 0;
  for (const size of sizes) {
    tops.push(y);
    y += size.h + DX_GAP;
    pw = Math.max(pw, size.w);
  }
  return { tops, pw, sh: Math.max(0, y - DX_GAP) };
}

/**
 * Le pagine da dipingere (da un'altezza sopra lo schermo a due sotto) e
 * quelle da lasciare (oltre quattro sopra o cinque sotto): fra le due, una
 * pagina dipinta resta com'è. Misure in px dal palco.
 */
export function pagesNear(
  tops: readonly number[],
  heights: readonly number[],
  u: number,
  v0: number,
  vh: number,
): { readonly paint: readonly number[]; readonly release: readonly number[] } {
  const paint: number[] = [];
  const release: number[] = [];
  tops.forEach((top, i) => {
    const a = top * u;
    const b = a + (heights[i] ?? 0) * u;
    if (b > v0 - vh && a < v0 + 2 * vh) paint.push(i);
    else if (b < v0 - 4 * vh || a > v0 + 5 * vh) release.push(i);
  });
  return { paint, release };
}

/** La pagina che si sta leggendo: quella che tiene il punto a due quinti dell'altezza. */
export function pageAt(tops: readonly number[], y: number): number {
  let at = 0;
  while (at < tops.length - 1 && tops[at + 1]! <= y) at++;
  return at;
}

const MODE_OF: Readonly<Record<string, DxMode>> = {
  [RICH_PAGE_MODE]: "pagina",
  [RICH_WRITING_MODE]: "scrittura",
  [RICH_READING_MODE]: "lettura",
};

/** La chiave di apertura per l'host: lettere, cifre, `-` e `_`, al più 64. */
export function openKey(paneId: string): string {
  return `dx-${paneId.replace(/[^A-Za-z0-9_-]/g, "_")}`.slice(0, 64);
}

export interface DocumentiSurfaceDeps {
  /** Il worker del motore (`engine/load.ts`). */
  readonly port: () => DocWorkerPort;
  readonly packages: Pick<DocumentPackagePort, "readPackage">;
  /** La shell ha chiuso la chiave di apertura. */
  readonly closed?: (open: string) => void;
  readonly system?: SystemFonts;
  /** Per le prove: i gemelli metrici e il registro delle facce. */
  readonly fonts?: Pick<FontBrokerDeps, "twins" | "registry">;
  readonly rendition?: Rendition;
  readonly requestMode?: (mode: string) => void;
  readonly requestLook?: (look: Look) => void;
  readonly showPanel?: (id: string) => void;
  /** Le parti da montare (predefinito: nessuna). */
  readonly parts?: readonly DxPart[];
  readonly dev?: boolean;
  /** Per le prove: il contesto delle tessere, il tracciato dell'inchiostro, il fotogramma, l'osservatore delle misure. */
  readonly paintContext?: (canvas: HTMLCanvasElement) => CanvasRenderingContext2D | null;
  readonly inkPath?: (d: string) => Path2D;
  readonly frame?: (run: () => void) => () => void;
  readonly observeSize?: (el: HTMLElement, changed: () => void) => () => void;
  readonly now?: () => Date;
}

const nextFrame = (run: () => void): (() => void) => {
  const id = requestAnimationFrame(run);
  return () => cancelAnimationFrame(id);
};

const observeSize = (el: HTMLElement, changed: () => void): (() => void) => {
  if (typeof ResizeObserver === "undefined") return () => {};
  const observer = new ResizeObserver(changed);
  observer.observe(el);
  return () => observer.disconnect();
};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, attrs: Record<string, string> = {}): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
  return node;
}

/** Il nome che si legge: l'ultima parte del percorso. */
function nameOf(documentId: string): string {
  return documentId.split("/").pop() || documentId;
}

/** Un testo con `{name}` in grassetto, come «Apro <b>Lettera.docx</b>…». */
function withName(target: HTMLElement, template: (name: string) => string, name: string): void {
  const marker = "\u0000";
  const [before = "", after = ""] = template(marker).split(marker);
  const bold = document.createElement("b");
  bold.textContent = name;
  target.replaceChildren(before, bold, after);
}

interface PaperRec {
  readonly el: HTMLElement;
  list: DocPageList | null;
}

export function mountDocumentiSurface(profile: string, context: SurfaceMountContext, deps: DocumentiSurfaceDeps): EditorSurface {
  if (profile !== RICH_PROFILE) throw new Error(`documenti surface profile ${profile} is not registered`);
  const parent = context.parent;
  const name = nameOf(context.documentId);
  const frame = deps.frame ?? nextFrame;
  const life = new AbortController();
  const listen = { signal: life.signal };

  // Il guscio del prototipo, senza la barra (`ownBar`: la sua parte è T27).
  const root = el("div", "dx", { "data-mode": "pagina", "data-ink": "light", "data-paper": "white", "data-loading": "" });
  const bands = el("div", "dx-bands");
  bands.hidden = true;
  const body = el("div", "dx-body");
  const scroll = el("div", "dx-scroll", { tabindex: "-1" });
  const stage = el("div", "dx-stage", { "data-cur": "text" });
  const papers = el("div", "dx-papers", { "aria-hidden": "true" });
  const over = el("div", "dx-over", { "aria-hidden": "true" });
  const caret = el("i", "dx-r dx-caret");
  caret.hidden = true;
  const pre = el("span", "dx-r dx-pre");
  pre.hidden = true;
  over.append(el("div", "dx-sels"), el("div", "dx-hits"), caret, pre, el("div", "dx-hfz"));
  const marks = el("div", "dx-marks");
  const ime = el("textarea", "dx-ime", {
    rows: "1",
    "aria-label": name,
    "aria-roledescription": dxText("document"),
    "aria-multiline": "true",
    autocomplete: "off",
    autocapitalize: "off",
    autocorrect: "off",
    spellcheck: "false",
  });
  stage.append(papers, over, marks, ime);
  scroll.append(stage);
  const inkLive = el("canvas", "dx-inkl ink-live", { "aria-hidden": "true" });
  const flow = el("div", "dx-flow sr-only", { role: "document", "aria-label": dxText("flow", { name }) });
  const load = el("div", "dx-load", { "aria-live": "polite", "aria-busy": "true" });
  const loadPage = el("div", "dx-load-pg");
  for (let i = 0; i < 6; i++) loadPage.append(document.createElement("i"));
  const loadText = document.createElement("span");
  withName(loadText, (n) => dxText("opening", { name: n }), name);
  load.append(loadPage, loadText);
  body.append(scroll, inkLive, flow, load);
  root.append(bands, body);
  parent.replaceChildren(root);

  // Il motore, i caratteri, le immagini e il pittore, per questo riquadro.
  // La sessione condivisa fra due riquadri dello stesso documento arriva con
  // il buffer del pacchetto (T21b).
  let docId: number | null = null;
  let revision = 0;
  let edits = 0;
  let selection: DocSelection | null = null;
  let closed = false;
  let mode: DxMode = "pagina";
  let sizes: { w: number; h: number }[] = [];
  let tops: readonly number[] = [];
  let zoom = 1;
  let at = 0;
  let words: number | null = null;
  const recs: PaperRec[] = [];
  const pending = new Set<number>();
  const statusListeners = new Set<() => void>();
  const paneListeners = new Set<() => void>();
  const changed = (): void => {
    for (const listener of statusListeners) listener();
  };

  let stopFrame: (() => void) | null = null;
  const schedule = (): void => {
    if (closed || stopFrame) return;
    let ran = false;
    const stop = frame(() => {
      ran = true;
      stopFrame = null;
      paintNear();
      readAt();
    });
    // Un fotogramma che corre subito (le prove) non resta in attesa.
    if (!ran) stopFrame = stop;
  };

  const client: DocWorkerClient = createDocWorkerClient(deps.port, {
    onCrash: (crash) => console.warn(`documenti: il motore è caduto (${crash.reason}): ${crash.message}`),
  });
  const images: DocImages = createDocImages({
    bytes: (key) => (docId === null ? Promise.resolve(null) : client.media(docId, key)),
    onReady: () => {
      painter.invalidate();
      schedule();
    },
    ...(deps.rendition ? { rendition: deps.rendition } : {}),
  });
  const broker: FontBroker = createFontBroker({
    client,
    onFaces: () => {
      painter.invalidate();
      schedule();
    },
    ...(deps.system ? { system: deps.system } : {}),
    ...deps.fonts,
  });
  const painter: Painter = createPainter({
    env: {
      faceName: (item) => broker.faceName(item),
      image: (part) => images.get(part),
      ink: createInkPainter(deps.inkPath ? { path: deps.inkPath } : {}),
      imageNotShown: dxText("imageNotShown"),
    },
    onRestored: schedule,
    ...(deps.paintContext ? { context: deps.paintContext } : {}),
  });

  const lay = (): void => {
    const laid = layPages(sizes);
    tops = laid.tops;
    if (scroll.clientWidth > 0) zoom = fitZoom(scroll.clientWidth, laid.pw);
    const u = zoom * DX_PX;
    stage.style.setProperty("--u", `${u}px`);
    stage.style.setProperty("--pw", `${laid.pw}`);
    stage.style.setProperty("--sh", `${laid.sh}`);
    for (const side of ["--mt", "--mb", "--ml", "--mr"]) stage.style.setProperty(side, "0");
    for (let i = 0; i < sizes.length; i++) {
      let rec = recs[i];
      if (!rec) {
        const paper = el("div", "dx-paper");
        paper.append(el("i", "dx-guide"));
        papers.append(paper);
        rec = recs[i] = { el: paper, list: null };
      }
      rec.el.style.setProperty("--t", `${tops[i]}`);
      rec.el.style.setProperty("--h", `${sizes[i]!.h}`);
    }
    for (const rec of recs.splice(sizes.length)) {
      painter.release(rec.el);
      rec.el.remove();
    }
    paintNear();
    readAt();
    changed();
  };

  const fetchList = (page: number): void => {
    if (docId === null || pending.has(page)) return;
    pending.add(page);
    const id = docId;
    void client.display(id, page).then(
      (list) => {
        pending.delete(page);
        if (closed || docId !== id) return;
        const rec = recs[page];
        if (!rec) return;
        rec.list = list;
        schedule();
      },
      (error: unknown) => {
        pending.delete(page);
        if (!closed) console.warn(`documenti: la pagina ${page + 1} non si dipinge`, error);
      },
    );
  };

  function paintNear(): void {
    if (closed || docId === null || recs.length === 0) return;
    const u = zoom * DX_PX;
    const v0 = scroll.scrollTop - stage.offsetTop;
    const vh = scroll.clientHeight || 800;
    const near = pagesNear(tops, sizes.map((size) => size.h), u, v0, vh);
    const dpr = Math.max(1, globalThis.devicePixelRatio || 1);
    const left = scroll.scrollLeft - stage.offsetLeft;
    for (const i of near.paint) {
      const rec = recs[i]!;
      if (!rec.list) {
        fetchList(i);
        continue;
      }
      const top = tops[i]! * u;
      painter.paint(rec.el, rec.list.list, {
        pxPerPt: u,
        dpr,
        visible: { left, top: v0 - vh / 2 - top, right: left + (scroll.clientWidth || sizes[i]!.w * u), bottom: v0 + 1.5 * vh - top },
      });
    }
    for (const i of near.release) {
      const rec = recs[i]!;
      if (rec.list === null) continue;
      painter.release(rec.el);
      rec.list = null;
    }
  }

  function readAt(): void {
    if (tops.length === 0) return;
    const u = zoom * DX_PX;
    const now = pageAt(tops, (scroll.scrollTop - stage.offsetTop + scroll.clientHeight * 0.4) / u);
    if (now === at) return;
    at = now;
    changed();
  }

  /** Le misure delle pagine dal motore, dopo l'apertura o una nuova impaginazione. */
  const measure = async (id: number, count: number): Promise<void> => {
    const measured = await Promise.all(Array.from({ length: count }, (_, page) => client.pageSize(id, page)));
    if (closed) return;
    sizes = measured.map((size) => ({ w: size.widthPt, h: size.heightPt }));
  };

  const fail = (error: unknown): void => {
    if (closed) return;
    console.warn(`documenti: ${name} non si apre`, error);
    load.setAttribute("aria-busy", "false");
    withName(loadText, (n) => dxText("failed", { name: n }), name);
  };

  const open = async (): Promise<void> => {
    const key = openKey(context.paneId);
    const read = await deps.packages.readPackage(context.documentId, key);
    if (closed) {
      // La lettura ha aperto la chiave dopo che lo smontaggio l'aveva chiusa.
      deps.closed?.(key);
      return;
    }
    applyMeta(read.meta);
    const now = (deps.now ?? (() => new Date()))();
    const opened = await client.open(read.bytes, {
      nowMs: now.getTime(),
      offsetSecs: -now.getTimezoneOffset() * 60,
      ...(read.meta.lang ? { lang: read.meta.lang } : {}),
    });
    if (closed) {
      void client.close(opened.docId).catch(() => {});
      return;
    }
    docId = opened.docId;
    // I caratteri che il documento chiede: se ne è arrivato qualcuno, il
    // motore ha già rifatto l'impaginazione una volta.
    const relaid = await broker.fill(opened.docId);
    if (closed) return;
    if (relaid) revision = relaid.revision;
    await measure(opened.docId, relaid?.pageCount ?? opened.pageCount);
    if (closed) return;
    root.removeAttribute("data-loading");
    load.setAttribute("aria-busy", "false");
    lay();
    void countWords(opened.docId);
  };

  const countWords = async (id: number): Promise<void> => {
    try {
      const outcome = await client.cmd(id, null, "review.wordCount");
      const counted = (outcome.result as { words?: unknown } | null)?.words;
      if (closed || typeof counted !== "number") return;
      words = counted;
      changed();
    } catch (error) {
      if (!closed) console.warn("documenti: le parole non si contano", error);
    }
  };

  let readonlyReason: PackageMeta["readonly"] = null;
  function applyMeta(meta: PackageMeta): void {
    root.dataset.fmt = meta.format;
    readonlyReason = meta.readonly;
  }

  // Il documento visto da questo riquadro: ogni comando porta la sua selezione (ADR 0252).
  const whenOpen = (): number => {
    if (docId === null) throw new Error("documenti: il documento non è ancora aperto");
    return docId;
  };
  const after = <T extends { readonly revision: number; readonly selection?: DocSelection }>(outcome: T): T => {
    if (outcome.revision > revision) {
      revision = outcome.revision;
      edits++;
    }
    if (outcome.selection) selection = outcome.selection;
    return outcome;
  };
  const doc: DocumentHandle = {
    cmd: async (command, params) => after(await client.cmd(whenOpen(), selection, command, params)),
    display: (page) => client.display(whenOpen(), page),
    hit: (page, x, y) => client.hit(whenOpen(), page, x, y),
    caret: () => client.caret(whenOpen()),
    undo: async (step) => after(await client.cmd(whenOpen(), selection, step < 0 ? "edit.undo" : "edit.redo")),
    pageCount: () => sizes.length,
  };
  const pane: PaneState = {
    selection: () => selection,
    setSelection(next) {
      selection = next;
      for (const listener of paneListeners) listener();
    },
    scroller: scroll,
    focused: () => root.contains(document.activeElement),
    subscribe(listener) {
      paneListeners.add(listener);
      return () => paneListeners.delete(listener);
    },
  };

  const parts: PartContextHandle = createPartContext({
    doc,
    pane,
    painter,
    layers: { content: over, marks, chrome: body },
    shell: {
      requestMode: (id) => deps.requestMode?.(id),
      requestLook: (look) => deps.requestLook?.(look),
      showPanel: (id) => deps.showPanel?.(id),
    },
    initial: {
      mode,
      look: shownLook(parent),
      readonly: false,
      tab: null,
      hf: false,
      tool: null,
      dock: null,
      zoom,
      ink: "light",
      selectedObject: null,
    },
    ...(deps.dev !== undefined ? { dev: deps.dev } : {}),
  });
  for (const failure of parts.mountParts(deps.parts ?? [])) {
    console.error(`documenti: la parte «${failure.part}» non si è montata`, failure.error);
  }
  const stopOffers = parts.offers.subscribe(changed);

  // Lo scorrimento e le misure del riquadro: si dipinge al prossimo fotogramma.
  scroll.addEventListener("scroll", schedule, { ...listen, passive: true });
  const stopSize = (deps.observeSize ?? observeSize)(scroll, () => {
    if (sizes.length > 0) lay();
  });
  // I gesti vanno alle parti: il puntatore per priorità, la tastiera a strati.
  stage.addEventListener("pointerdown", (event) => {
    if (parts.context.pointer.dispatch(event)) event.preventDefault();
  }, listen);
  root.addEventListener("keydown", (event) => {
    if (!event.defaultPrevented && parts.context.keys.dispatch(event)) event.preventDefault();
  }, listen);
  // L'aspetto lo sceglie la shell, sulla classe del riquadro.
  const looks = new MutationObserver(() => parts.context.state.set({ look: shownLook(parent) }));
  looks.observe(parent, { attributes: true, attributeFilter: ["class"] });

  void open().catch(fail);

  const statusItems = (): readonly SurfaceStatusItem[] => {
    if (sizes.length === 0) return parts.offers.status();
    const numbers = new Intl.NumberFormat(document.documentElement.lang || undefined);
    const items: SurfaceStatusItem[] = [
      { id: "page", text: t("rich.status.page", { at: numbers.format(at + 1), total: numbers.format(sizes.length) }) },
    ];
    if (words !== null) {
      items.push({ id: "words", text: t("rich.status.words", { count: numbers.format(words) }), hint: t("rich.status.words.hint") });
    }
    return [...items, ...parts.offers.status()];
  };

  return {
    family: RICH_FAMILY,
    profile,
    surfaceId: context.paneId,
    modes: RICH_MODES,
    setMode(next) {
      requireMode(RICH_MODES, next);
      mode = MODE_OF[next] ?? "pagina";
      root.dataset.mode = mode;
      parts.context.state.set({ mode });
      changed();
    },
    ownBar: true,
    focus() {
      scroll.focus({ preventScroll: true });
    },
    history(step) {
      // Nel modo Lettura e in sola lettura non si annulla niente; senza
      // modifiche, niente da annullare.
      if (docId === null || readonlyReason !== null || mode === "lettura" || (step === "undo" && edits === 0)) return false;
      void doc.undo(step === "undo" ? -1 : 1).then(() => {
        painter.invalidate();
        for (const rec of recs) rec.list = null;
        schedule();
      }, (error: unknown) => console.warn("documenti: l'annullamento non è riuscito", error));
      return true;
    },
    status: {
      counts: true,
      items: statusItems,
      subscribe(listener) {
        statusListeners.add(listener);
        return () => statusListeners.delete(listener);
      },
    },
    contextMenu: (point) => parts.offers.menu(point),
    destroy() {
      if (closed) return;
      closed = true;
      stopFrame?.();
      stopFrame = null;
      stopSize();
      looks.disconnect();
      stopOffers();
      life.abort();
      parts.close();
      statusListeners.clear();
      paneListeners.clear();
      if (docId !== null) void client.close(docId).catch(() => {});
      client.dispose();
      broker.dispose();
      images.dispose();
      painter.dispose();
      deps.closed?.(openKey(context.paneId));
      root.remove();
    },
  };
}
