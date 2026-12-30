// La superficie dei documenti (piano dell'editor Word, T21), nel riquadro e
// nella scheda di una nota (`context.compact`): monta `.dx`, prende in
// prestito la sessione del pacchetto del documento (`state/document-session-
// package.ts`: il motore condiviso, il salvataggio, le bozze; T21b),
// impagina, dipinge le pagine vicine allo schermo e monta le parti. Ogni
// riquadro ha la sua selezione, il suo scorrimento e il suo pittore; i
// comandi vanno al motore di tutti, con la selezione di chi li manda (ADR
// 0252). Smontata, chiude ciò che è suo (tele, ascolti) e rende il prestito:
// l'ultimo riquadro salva e chiude il motore.
//
// Viene da `dxLay`, `dxPaintVis` e `docxMount` del prototipo
// (`PLAN-ui/src/docx-view.js`). Le differenze, con la ragione:
// - la carta non ha una tela sola ma le tessere del pittore (`paint/tiles.ts`,
//   T20): una pagina grande resta nel tetto di memoria della tela;
// - niente barra: è della parte `bar` (T27);
// - lo zoom, i modi e la notte li decide la parte `views` (T28) nello stato
//   condiviso; qui si scrivono sul guscio (`--u`, `data-ink`, `data-paper`);
// - i margini della guida (`--mt`…) stanno su ogni pagina, non sulla carta
//   sola: le sezioni di un documento possono averne di diversi.
import type { EditorSurface, SurfaceMountContext, SurfacePanels, SurfaceStatusItem } from "../core/registry";
import { requireMode } from "../core/surface-modes";
import { RICH_FAMILY, RICH_PROFILE } from "../core/component-surfaces";
import { RICH_MODES, RICH_PAGE_MODE, RICH_READING_MODE, RICH_WRITING_MODE } from "./modes";
import type { PackageMeta } from "../../host/contract-documents";
import type { PackageLease, PackageSessionEvent } from "../../state/document-session-package";
import { onLanguage, t } from "../../i18n/strings";
import { shownLook, type Look } from "../../theme/content-look";
import { placeLost, DocCommandSkipped, DocWorkerCallError, type DocCaretState, type DocCommandOutcome, type DocPageList, type LostPlace } from "./engine/client";
import type { DocPageSize, DocPos, DocSelection } from "./engine/protocol";
import type { DocChange, DocEngine } from "./engine/shared";
import { unplaced } from "./engine/typed";
import { DX_GAP, DX_PX } from "./attrs";
import { revealCaret } from "./geometry";
import { animate } from "../../moto/animate";
import { notify } from "../../ui/notify";
import { createInkPainter } from "./paint/ink";
import { bandFor, covers, type Band } from "./paint/bands";
import { createPainter, type Painter } from "./paint/tiles";
import {
  createPartContext,
  type DocumentHandle,
  type DxCommandExtra,
  type DxFile,
  type DxFileStatus,
  type DxMode,
  type DxPart,
  type DxTurn,
  type PaneState,
  type PartContextHandle,
} from "./context";
import { isCollapsed, sameSelection } from "./input/selection";
import { writeNamed } from "./named";
import { dxText } from "./strings";
import { paperOf } from "./views/night";
import { createHolding, createSelectedText, stepZone } from "./surface-shell";
import { CARD_SIDES, fitBox, writingColumn } from "./views/fit";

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

const NOTICE_KEY = { recovered: "recovered", crashed: "crashed", "draft-kept": "draftKept" } as const;

export interface DocumentiSurfaceDeps {
  /** Le sessioni del pacchetto: il prestito del documento di questo riquadro. */
  readonly sessions: { acquire(documentId: string): PackageLease<DocEngine> };
  readonly requestMode?: (mode: string) => void;
  readonly requestLook?: (look: Look) => void;
  readonly showPanel?: (id: string) => void;
  /** Il testo scelto qui è cambiato: la shell rilegge `selectedText`. */
  readonly onSelectionChange?: () => void;
  /** Le parti da montare (predefinito: nessuna). */
  readonly parts?: readonly DxPart[];
  readonly dev?: boolean;
  /** Per le prove: il contesto delle tessere, il tracciato dell'inchiostro e dei contorni, il fotogramma, l'osservatore delle misure. */
  readonly paintContext?: (canvas: HTMLCanvasElement) => CanvasRenderingContext2D | null;
  readonly paintPath?: (d: string) => Path2D;
  readonly frame?: (run: () => void) => () => void;
  readonly observeSize?: (el: HTMLElement, changed: () => void) => () => void;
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

interface PaperRec {
  readonly el: HTMLElement;
  list: DocPageList | null;
  /** La versione della pagina: la stessa per le fasce che se ne chiedono finché non cambia. */
  stamp: object;
}

/** I comandi che non cambiano il documento e mettono la selezione in un punto scelto da chi li dà. */
const CHOOSES = /^(caret|select)\.|^table\.select|^insert\.(edit(Header|Footer)|closeHeader)$|^review\.(next|previous)/;
/** Quelli che leggono e basta. Come per i primi, il motore li esegue anche con le celle scelte perse. */
const READS = /^view\.|^edit\.copy(Format)?$|^(draw\.lasso|equation\.get|review\.wordCount|styles\.list)$/;
/** Quelli che la mettono in un punto nuovo, qualunque fosse prima (`caret.set` che allarga no). */
const PLACES = /^(caret\.set|select\.all|insert\.(edit(Header|Footer)|closeHeader))$/;
/** Quelli che partono da dov'è il cursore e restano nella sua storia: se ne esce, la storia non c'è più. */
const MOVES = /^(caret\.(?!set$)|select\.(all|word|sentence|line|paragraph|extend|collapse|dragUnit)$)/;
/** Annulla e Ripeti non guardano la selezione. */
const UNDOES = /^edit\.(undo|redo)$/;

/** Se la selezione è fuori dal corpo: una casella, una nota, un'intestazione. */
const inPart = (sel: DocSelection | null): sel is DocSelection => sel !== null && sel.focus.story !== "body";
const storyKey = (sel: DocSelection): string => JSON.stringify(sel.focus.story);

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
  /** Che cosa dice la scatola d'attesa: l'apertura, o che non è riuscita. */
  let loadSays: "opening" | "failed" = "opening";
  const sayLoad = (key: "opening" | "failed", of: string): void => {
    loadSays = key;
    writeNamed(loadText, (n) => dxText(key, { name: n! }), of);
  };
  sayLoad("opening", name);
  load.append(loadPage, loadText);
  body.append(scroll, inkLive, flow, load);
  root.append(bands, body);
  if (context.compact) {
    root.dataset.compact = "";
    root.dataset.mode = "scrittura";
  }
  parent.replaceChildren(root);

  // Il motore del documento, di tutti i riquadri che lo mostrano; il pittore
  // e la selezione, di questo.
  const lease = deps.sessions.acquire(context.documentId);
  const engine = lease.engine;
  const viewer = engine.viewer();
  let selection: DocSelection | null = null;
  /** Gli altri oggetti scelti nel riquadro insieme a quello della selezione. */
  let also: readonly DocPos[] = [];
  let closed = false;
  // La scheda di una nota è una colonna: si scrive, senza pagine.
  const compact = context.compact === true;
  let mode: DxMode = compact ? "scrittura" : "pagina";
  let sizes: { w: number; h: number; page: DocPageSize }[] = [];
  /** L'impronta delle misure che `sizes` tiene; `null` finché un comando non la dice. */
  let geometry: string | null = null;
  /** La pagina dell'intestazione o del piè di pagina in cui si scrive: la stessa parte sta su molte. */
  let headerPage: number | undefined;
  let tops: readonly number[] = [];
  let at = 0;
  let words: number | null = null;
  /** Le parole del testo scelto, contate quando la scelta sta ferma. */
  let chosenWords: number | null = null;
  /** La selezione che `chosenWords` conta: di un'altra non si dice. */
  let chosenOf: DocSelection | null = null;
  /** Quante volte il documento si è aperto: un conto chiesto a quello di prima non vale più. */
  let opens = 0;
  let chosenTimer: ReturnType<typeof setTimeout> | undefined;
  const recs: PaperRec[] = [];
  const pending = new Set<number>();
  const statusListeners = new Set<() => void>();
  const paneListeners = new Set<() => void>();
  /** Il cursore dell'ultima risposta del motore per questo riquadro. */
  let caretState: DocCaretState | null = null;
  const paneChanged = (): void => {
    for (const listener of [...paneListeners]) listener();
  };
  // Chi segue il documento (i pannelli): aperto, riaperto o cambiato.
  const docListeners = new Set<(opened: boolean) => void>();
  const docChanged = (opened: boolean): void => {
    for (const listener of [...docListeners]) listener(opened);
  };
  // Il file: si apre, è aperto, non si apre.
  let status: DxFileStatus = "opening";
  let failure: unknown = null;
  /** Le misure ci sono, la prima pagina si sta dipingendo: poi il documento si scopre. */
  let revealing = false;
  const fileListeners = new Set<() => void>();
  const fileChanged = (): void => {
    for (const listener of [...fileListeners]) listener();
  };
  // La shell porta in vista una scheda che una parte chiede (`showPanel`).
  const reveals = new Set<(id: string) => void>();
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

  const painter: Painter = createPainter({
    env: {
      faceName: (item) => engine.broker.faceName(item),
      image: (part) => engine.images.get(part),
      ink: createInkPainter(deps.paintPath ? { path: deps.paintPath } : {}),
      ...(deps.paintPath ? { path: deps.paintPath } : {}),
      imageNotShown: dxText("imageNotShown"),
    },
    onRestored: schedule,
    onStale: schedule,
    ...(deps.paintContext ? { context: deps.paintContext } : {}),
  });
  /** La pagina è cambiata: la lista è da richiedere, e i tasselli restano finché non arriva. */
  const outdate = (rec: PaperRec): void => {
    rec.list = null;
    rec.stamp = {};
  };
  /** Tutto da ridipingere: caratteri o immagini nuovi, un altro riquadro che ha scritto, il documento riaperto. */
  const repaint = (): void => {
    painter.invalidate();
    for (const rec of recs) outdate(rec);
    schedule();
  };
  // Caratteri e immagini arrivano al motore: le tessere già dipinte li aspettavano.
  const stopEngine = engine.subscribe(() => {
    painter.invalidate();
    schedule();
  });

  /** I px CSS di un punto: la scala della carta la decide la parte `views`, nello stato. */
  const unit = (): number => parts.context.state.get().zoom * DX_PX;
  const applyUnit = (): void => stage.style.setProperty("--u", `${unit()}px`);

  /** Le carte che stanno sbiadendo, per numero di pagina. */
  const leaving = new Map<number, (typeof recs)[number]>();
  /** Una pagina di troppo sbiadisce in 160 ms, poi lascia la sua memoria; senza moto se ne va subito. */
  const leave = (page: number, rec: (typeof recs)[number], fade: boolean): void => {
    const paper = rec.el;
    // Alla chiusura ci pensano `painter.dispose` e `root.remove`.
    const gone = (): void => {
      // La pagina è tornata prima della fine (`lay`): la sua carta resta.
      if (closed || (fade && leaving.get(page) !== rec)) return;
      leaving.delete(page);
      painter.release(paper);
      paper.remove();
    };
    if (!fade) return gone();
    leaving.set(page, rec);
    void animate(paper, { to: { opacity: 0 }, duration: 160, whenReduced: "none" }).finished.then(gone);
  };

  const lay = (): void => {
    const laid = layPages(sizes);
    // La carta nuova arriva dal basso, quella di troppo sbiadisce (`dxLay` del prototipo): una
    // pagina che si riempie, un orientamento o un formato che ne cambiano il numero. Non quando il
    // documento si apre, e non in Scrittura, dove la pagina è una sola e lunga quanto
    // il testo. Coi movimenti ridotti niente (`whenReduced`).
    const was = recs.length;
    const moving = was > 0 && status === "open" && mode !== "scrittura";
    tops = laid.tops;
    applyUnit();
    stage.style.setProperty("--pw", `${laid.pw}`);
    stage.style.setProperty("--sh", `${laid.sh}`);
    // I segni sul margine (`.dx-marks`) non stanno dentro una pagina: il loro è quello della prima.
    stage.style.setProperty("--mr", `${sizes[0]?.page.margins[1] ?? 0}`);
    for (let i = 0; i < sizes.length; i++) {
      let rec = recs[i];
      const back = rec ? undefined : leaving.get(i);
      if (back) {
        // La pagina torna mentre la sua carta sbiadisce: riprende quella, dall'opacità che ha.
        leaving.delete(i);
        rec = recs[i] = { ...back, list: null };
        animate(rec.el, { duration: 160, whenReduced: "none" });
      } else if (!rec) {
        const paper = el("div", "dx-paper");
        paper.append(el("i", "dx-guide"));
        papers.append(paper);
        rec = recs[i] = { el: paper, list: null, stamp: {} };
        if (moving) animate(paper, { from: { opacity: 0, y: 18, scale: 0.985 }, spring: "soft", whenReduced: "none" });
      }
      rec.el.style.setProperty("--t", `${tops[i]}`);
      rec.el.style.setProperty("--h", `${sizes[i]!.h}`);
      const [top, right, bottom, left] = sizes[i]!.page.margins;
      rec.el.style.setProperty("--mt", `${top}`);
      rec.el.style.setProperty("--mr", `${right}`);
      rec.el.style.setProperty("--mb", `${bottom}`);
      rec.el.style.setProperty("--ml", `${left}`);
    }
    recs.splice(sizes.length).forEach((rec, n) => leave(sizes.length + n, rec, moving));
    // Prima le parti, che riadattano lo zoom alle pagine nuove; poi la carta.
    paneChanged();
    paintNear();
    readAt();
    changed();
  };

  const fetchList = (page: number, band: Band | null): void => {
    const id = engine.docId;
    if (id === null || pending.has(page)) return;
    pending.add(page);
    void engine.client.display(id, page, { band }).then(
      (list) => {
        pending.delete(page);
        if (closed || engine.docId !== id) return;
        const rec = recs[page];
        if (!rec) return;
        rec.list = list;
        schedule();
      },
      (error: unknown) => {
        pending.delete(page);
        if (closed) return;
        console.warn(`documenti: la pagina ${page + 1} non si dipinge`, error);
        // Una pagina che non si dipinge non tiene coperto il resto del documento.
        if (engine.docId === id) reveal();
      },
    );
  };

  function paintNear(): void {
    if (closed || engine.docId === null || recs.length === 0) return;
    const u = unit();
    const v0 = scroll.scrollTop - stage.offsetTop;
    const vh = scroll.clientHeight || 800;
    const near = pagesNear(tops, sizes.map((size) => size.h), u, v0, vh);
    const dpr = Math.max(1, globalThis.devicePixelRatio || 1);
    const left = scroll.scrollLeft - stage.offsetLeft;
    let painted = false;
    for (const i of near.paint) {
      const rec = recs[i]!;
      const { w, h } = sizes[i]!;
      const top = tops[i]! * u;
      const view = {
        pxPerPt: u,
        dpr,
        visible: { left, top: v0 - vh / 2 - top, right: left + (scroll.clientWidth || w * u), bottom: v0 + 1.5 * vh - top },
      };
      const { need, ask } = bandFor(h, painter.span(w, h, view), vh / u);
      if (!rec.list || !covers(rec.list.list, need)) fetchList(i, ask);
      if (!rec.list) continue;
      painter.paint(rec.el, rec.list.list, view, rec.stamp);
      painted = true;
    }
    for (const i of near.release) {
      const rec = recs[i]!;
      if (rec.list === null) continue;
      painter.release(rec.el);
      outdate(rec);
    }
    if (painted) reveal();
  }

  function readAt(): void {
    if (tops.length === 0) return;
    const u = unit();
    const now = pageAt(tops, (scroll.scrollTop - stage.offsetTop + scroll.clientHeight * 0.4) / u);
    if (now === at) return;
    at = now;
    changed();
  }

  /** Le misure delle pagine dal motore, dopo l'apertura o una nuova impaginazione. `false` se nel frattempo è cambiato. */
  const measure = async (): Promise<boolean> => {
    await engine.dressed();
    const id = engine.docId;
    if (id === null) return false;
    const measured = await Promise.all(Array.from({ length: engine.pageCount }, (_, page) => engine.client.pageSize(id, page)));
    if (closed || engine.docId !== id) return false;
    sizes = measured.map((page) => ({ w: page.widthPt, h: page.heightPt, page }));
    geometry = null;
    return true;
  };

  /** Di nuovo in caricamento: un file che non si apriva si riprova. */
  const opening = (): void => {
    status = "opening";
    failure = null;
    revealing = false;
    root.setAttribute("data-loading", "");
    load.setAttribute("aria-busy", "true");
    sayLoad("opening", nameOf(lease.id()));
    parts.context.state.set({ broken: false });
    changed();
    fileChanged();
  };

  /** La prima pagina è dipinta: il caricamento se ne va. */
  function reveal(): void {
    if (closed || !revealing) return;
    revealing = false;
    status = "open";
    failure = null;
    root.removeAttribute("data-loading");
    load.setAttribute("aria-busy", "false");
    parts.context.state.set({ broken: false });
    changed();
    fileChanged();
  }

  const fail = (error: unknown): void => {
    if (closed) return;
    console.warn(`documenti: ${name} non si apre`, error);
    status = "failed";
    failure = error;
    revealing = false;
    root.setAttribute("data-loading", "");
    load.setAttribute("aria-busy", "false");
    sayLoad("failed", nameOf(lease.id()));
    parts.context.state.set({ broken: true });
    changed();
    fileChanged();
  };

  /**
   * Il documento è un altro (dopo un guasto non è tornato tutto, o si è riletto
   * da fuori): il posto di prima indica un altro testo. Si riparte dall'inizio,
   * l'unico punto certo, o da ciò che si vede dov'era il cursore (`near`); ciò
   * che era in fila per il posto di prima non parte. Chi scriveva qui lo vede.
   */
  const startOver = (near: DocCaretState["caret"] = null): void => {
    const header = parts.context.state.get().hf;
    selection = null;
    also = [];
    caretState = null;
    headerPage = undefined;
    dropped = given;
    if (parts.context.state.get().hf) parts.context.state.set({ hf: false });
    paneChanged();
    void inLine(async () => {
      const pos = near && (await engine.client.hit(whenOpen(), near.page, near.x, near.top + near.height / 2, header).catch(() => null));
      const page = near && header ? { page: near.page } : {};
      const { outcome } = await engine.cmd(null, pos ? "caret.set" : "caret.docStart", pos ? { pos } : undefined, { pane: context.paneId, ...page });
      if (closed) return;
      selection = outcome.selection;
      caretState = { caret: outcome.caret, rects: outcome.rects, selection: outcome.selection };
      paneChanged();
      if (outcome.caret && mode !== "lettura" && document.activeElement === ime) revealCaret(parts.context, outcome.caret);
    }).catch((error: unknown) => console.warn("documenti: il cursore non torna all'inizio", error));
  };

  /** Il documento è (di nuovo) nel motore: misure, carta e parole da capo. `moved`: i posti di prima non valgono. */
  const show = async (moved = false): Promise<void> => {
    shown = true;
    opens += 1;
    lost = null;
    if (moved && selection !== null) startOver();
    // I nomi delle caselle e delle note sono del documento di prima: qui possono essere altre.
    else if (inPart(selection)) {
      untold = true;
      startOver(caretState?.caret);
    }
    // Le celle scelte hanno un nome solo nel motore di prima: qui sarebbero
    // testo fra due angoli, o le celle di un altro.
    if (selection?.cells !== undefined) {
      selection = { anchor: selection.anchor, focus: selection.anchor };
      caretState = null;
    }
    // Anche il nome del posto è di quel motore: col cursore da richiedere, quello
    // nuovo ne prende uno suo, e da fermo segue ciò che scrive un altro riquadro.
    else if (selection !== null) {
      selection = unplaced(selection);
      caretState = null;
    }
    const meta = lease.meta();
    if (meta) applyMeta(meta);
    if (!await measure()) return;
    // Una rilettura da fuori di un documento a schermo non torna a caricare.
    revealing = status !== "open";
    repaint();
    lay();
    // Senza pagine non c'è niente da aspettare.
    if (sizes.length === 0) reveal();
    void countWords();
    docChanged(true);
  };

  /** La prima apertura. Un file che non si apre lo dice l'evento `failed`, o `error()` a chi arriva dopo. */
  let shown = false;
  const open = async (): Promise<void> => {
    const before = lease.error();
    if (before !== null) {
      fail(before);
      return;
    }
    try {
      await lease.ready;
    } catch {
      return;
    }
    // Un'apertura riprovata avvisa anche con `reopened`: si mostra una volta sola.
    if (!closed && !shown) await show();
  };

  const stopSession = lease.subscribe((event: PackageSessionEvent) => {
    if (closed) return;
    if (event.kind === "state") {
      changed();
    } else if (event.kind === "reopened") {
      void show(event.moved).catch(fail);
    } else if (event.kind === "opening") {
      opening();
    } else if (event.kind === "failed") {
      fail(event.error);
    } else if (event.kind === "renamed") {
      const now = nameOf(lease.id());
      ime.setAttribute("aria-label", now);
      flow.setAttribute("aria-label", dxText("flow", { name: now }));
      fileChanged();
    } else if (event.kind === "gone") {
      // Il file è sparito: chi ospita la superficie lo legge da `holding`.
      changed();
      fileChanged();
    } else {
      if (event.pane !== context.paneId) elsewhere = true;
      docChanged(false);
      if (event.pane === context.paneId) return;
      // Un altro riquadro ha scritto: le pagine (e quante sono) vanno rilette.
      void measure().then((same) => {
        if (!same) return;
        repaint();
        lay();
      }, (error: unknown) => console.warn("documenti: le pagine non si rimisurano", error));
    }
  });

  const countWords = async (): Promise<void> => {
    try {
      const asked = opens;
      const counted = await engine.client.countWords(whenOpen(), null);
      if (closed || asked !== opens) return;
      words = counted;
      changed();
    } catch (error) {
      if (!closed) console.warn("documenti: le parole non si contano", error);
    }
  };
  // Dopo una modifica, di questo riquadro o di un altro: quando ci si ferma.
  let recount: ReturnType<typeof setTimeout> | undefined;
  /** Un altro riquadro ha scritto: il cursore e le celle scelte qui possono essersi spostati o persi, e la casella o la nota non esserci più. */
  let elsewhere = false;
  docListeners.add((fresh) => {
    clearTimeout(recount);
    if (closed) return;
    if (fresh) {
      // Le parole scelte erano del documento di prima; il totale lo riconta `show`.
      chosenOf = null;
      countChosen();
      return;
    }
    recount = setTimeout(() => {
      void countWords();
      // Un altro riquadro può aver cambiato il testo scelto qui.
      countChosen();
      if (elsewhere && selection !== null) {
        doc.caret().catch((error: unknown) => console.warn("documenti: il posto del cursore non si ritrova", error));
      }
      elsewhere = false;
    }, 400);
  });
  // Con del testo scelto la banda dice «12 di 418 parole», come l'editor di
  // prima; finché il conto della scelta nuova non c'è, solo il totale. Un
  // oggetto scelto non è testo, e lì resta il totale.
  const countChosen = (): void => {
    clearTimeout(chosenTimer);
    const now = selection;
    if (closed) return;
    const none = !now || isCollapsed(now) || parts.context.state.get().selectedObject !== null;
    if (chosenWords !== null && (none || !sameSelection(chosenOf, now))) {
      chosenWords = null;
      changed();
    }
    if (none) return;
    chosenTimer = setTimeout(() => {
      if (engine.docId === null) return;
      const asked = opens;
      engine.client.countWords(engine.docId, now).then((counted) => {
        if (closed || asked !== opens || !sameSelection(selection, now) || parts.context.state.get().selectedObject !== null) return;
        chosenOf = now;
        if (counted === chosenWords) return;
        chosenWords = counted;
        changed();
      }, (error: unknown) => {
        if (!closed) console.warn("documenti: le parole scelte non si contano", error);
      });
    }, 150);
  };
  paneListeners.add(countChosen);

  // Non si scrive per il file (il formato, la protezione) o perché la shell
  // tiene fermo il documento (un salvataggio di tutto il vault, un prestito).
  let held = false;
  const applyReadOnly = (): void => {
    parts.context.state.set({ readonly: held || (lease.meta()?.readonly ?? null) !== null });
  };
  function applyMeta(meta: PackageMeta): void {
    root.dataset.fmt = meta.format;
    applyReadOnly();
    fileChanged();
  }

  // Il documento visto da questo riquadro: ogni comando porta la sua selezione
  // (ADR 0252), e un comando che lo cambia lo dice alla sessione, che salva e
  // fa ridipingere gli altri riquadri.
  const whenOpen = (): number => {
    if (engine.docId === null) throw new Error("documenti: il documento non è ancora aperto");
    return engine.docId;
  };
  /**
   * Le pagine dopo una modifica di questo riquadro: cambiate di numero o di
   * misure, si rimisurano; si rileggono tutte solo se sono di più o di meno,
   * altrimenti quelle sporche, e la carta di prima resta a schermo finché non
   * arrivano.
   */
  const afterEdit = (outcome: DocCommandOutcome): void => {
    const count = outcome.pageCount !== sizes.length;
    if (count || outcome.geometry !== geometry) {
      void measure().then((same) => {
        if (!same) return;
        geometry = outcome.geometry;
        if (count) repaint();
        lay();
      }, (error: unknown) => console.warn("documenti: le pagine non si rimisurano", error));
    }
    if (count) return;
    recs.forEach((rec, page) => {
      const y = rec.list?.list.y;
      // Di una lista che il motore non segue più non si sa se è cambiata, e di una fascia non si
      // sa del resto della pagina.
      const known = !outcome.checked || !rec.list || outcome.checked.some(([p, from, to]) => p === page && from === y?.[0] && to === y?.[1]);
      if (!known || outcome.dirtyPages.includes(page)) outdate(rec);
      else if (outcome.checked && y) painter.stale(rec.el, y);
    });
    schedule();
  };
  // I segni di revisione sono spariti o tornati: le pagine, e il posto del cursore.
  const stopRelaid = engine.onRelaid((outcome) => {
    if (closed || sizes.length === 0) return;
    afterEdit(outcome);
    docChanged(false);
    if (selection !== null) {
      void doc.caret().catch((error: unknown) => console.warn("documenti: il cursore non si ritrova", error));
    }
  });
  /**
   * Le celle scelte, o la storia del cursore (una casella, una nota,
   * un'intestazione), si sono perse da ferme: un altro riquadro le ha tolte, o
   * unite. La selezione è un cursore che nessuno ha messo lì. Dura finché non si
   * sceglie un altro punto, o finché un comando rifiutato non lo dice.
   */
  let lost: LostPlace | null = null;
  const gone = (what: LostPlace, message: string): DocWorkerCallError => new DocWorkerCallError({ code: what, message });
  /** Che cosa si è perso, se il motore ha risposto `now` a chi stava in `was`. */
  const lostIn = (was: DocSelection | null, now: DocSelection): LostPlace | null =>
    inPart(was) && storyKey(was) !== storyKey(now) ? "story" : was?.cells !== undefined && now.cells === undefined ? "cells" : null;
  // I comandi e le scelte di un riquadro vanno in fila: un tasto tenuto giù
  // manda il prossimo con la selezione che il precedente ha lasciato, non con
  // quella di quando è partito. Ciò che dipende da lei si decide al turno
  // (`DxCommandExtra.decide`), non quando si preme.
  // Uno rifiutato perché il suo posto non c'è più (lo dice il motore, o
  // `lost` quando si erano già perse) porta con sé quelli
  // già in fila che cambiano il documento, lettere comprese: chi li ha premuti
  // vedeva ancora le celle, o la casella. Da dove ora si vede il cursore si riprende.
  const losePlace = async (sent: DocSelection | null, what: LostPlace): Promise<void> => {
    notify(dxText(what === "cells" ? "cellsLost" : "storyLost"), "guasto");
    droppedFor = what;
    if (sent !== null && sameSelection(selection, sent)) {
      const state = await (async () => engine.client.caret(whenOpen(), sent, pageHint().page, context.paneId))().catch(() => null);
      if (sameSelection(selection, sent)) {
        selection = state?.selection ?? { anchor: sent.anchor, focus: sent.anchor };
        caretState = state;
        paneChanged();
      }
    }
    lost = null;
    untold = false;
    dropped = given;
  };
  // `given`: l'ultimo messo in fila. `dropped`: fino a quale quelli che cambiano il documento non partono,
  // perché la scelta che avevano sotto gli occhi non c'è; una scelta nuova, nella fila, li rimette in moto.
  let given = 0;
  let dropped = 0;
  /** Che cosa avevano perso. */
  let droppedFor: LostPlace = "cells";
  /** Sono caduti perché il documento si è riaperto, e non lo si è ancora detto. */
  let untold = false;
  let queue: Promise<unknown> = Promise.resolve();
  let inFlight = 0;
  /** Le scelte (`setSelection`) ancora in fila. */
  let choosing = 0;
  /** Lascia il documento quando la fila è vuota davvero: un comando finito può averne messo in fila un altro. */
  const drain = (): void => {
    const last = queue;
    void last.then(() => (last === queue ? lease.release() : drain()));
  };
  const inLine = <T>(run: () => T | Promise<T>): Promise<T> => {
    const next = queue.then(run);
    inFlight += 1;
    // Prima di chi ha chiesto: quando sa com'è andata, il suo posto è già libero.
    const done = (): void => void (inFlight -= 1);
    queue = next.then(done, done);
    return next;
  };
  /** `reads`: non cambia il documento. `moves`: porta il cursore altrove nella sua storia. `undoes`: lo porta dov'era la modifica. `chooses`: la selezione che lascia è un punto scelto; `places`, da zero. */
  const queued = (change: (still: () => void) => Promise<DocChange>, { reads = false, moves = false, undoes = false, chooses = (): boolean => false, places = (): boolean => false } = {}): Promise<DocCommandOutcome> => {
    const turn = (given += 1);
    // Da adesso la sessione lo aspetta, anche se il riquadro si chiude prima che parta.
    const landed = reads ? null : lease.command();
    // Si guarda anche dopo ciò che un comando aspetta: intanto il motore può essere caduto e ripartito.
    const still = (): void => {
      if (reads || turn > dropped) return;
      if (untold) notify(dxText("reopenedTyping"), "guasto");
      untold = false;
      throw gone(droppedFor, "a command before it lost its place");
    };
    const run = async (): Promise<DocCommandOutcome> => {
      still();
      const sent = selection;
      const { outcome, changed: edited } = await change(still).catch(async (error: unknown) => {
        const what = placeLost(error);
        if (what) await losePlace(sent, what);
        throw error;
      });
      // Anche di un riquadro che si sta chiudendo: la sessione deve salvarlo.
      if (edited) lease.edited(context.paneId);
      if (edited && !closed) afterEdit(outcome);
      // Anche questo: i comandi ancora in fila partono dalla selezione che lascia.
      if (places()) dropped = 0;
      const left = reads ? lostIn(sent, outcome.selection) : null;
      if (chooses() || (edited && undoes)) lost = null;
      else if (left) lost = left;
      selection = outcome.selection;
      also = outcome.also;
      caretState = { caret: outcome.caret, rects: outcome.rects, selection: outcome.selection };
      // Un tasto che muove il cursore l'ha portato fuori da una casella che non c'è più: come un comando rifiutato.
      if (moves && left === "story") await losePlace(null, left);
      if (outcome.caret) headerPage = outcome.caret.page;
      if (!closed) paneChanged();
      return outcome;
    };
    const ran = inLine(run);
    if (landed) ran.then(landed, landed);
    return ran;
  };
  const stateNow: DxTurn["state"] = async (ids, of) => engine.client.state(whenOpen(), of ?? selection, ids);
  /** La pagina da dire al motore: solo mentre si scrive nell'intestazione o nel piè di pagina. */
  const pageHint = (page = headerPage): { page?: number } => (parts.context.state.get().hf && page !== undefined ? { page } : {});
  const send = (command: string, params?: unknown, extra: DxCommandExtra = {}): Promise<DocCommandOutcome> => {
    const chooses = CHOOSES.test(command);
    const reads = chooses || READS.test(command);
    let chosen: DocSelection | null | undefined;
    let extending = false;
    return queued(async (still) => {
      if (extra.onlyIf && !(await extra.onlyIf)) throw new DocCommandSkipped("the command before it was refused");
      chosen = typeof extra.selection === "function" ? await extra.selection() : extra.selection;
      if (chosen === null) throw new DocCommandSkipped("what it was for is no longer there");
      const decided = extra.decide ? await extra.decide({ state: stateNow }) : params;
      if (extra.decide && decided === null) throw new DocCommandSkipped("nothing to do here");
      extending = (decided as { extend?: unknown } | null | undefined)?.extend === true;
      const page = typeof extra.page === "function" ? await extra.page() : extra.page;
      if (lost && !reads && chosen === undefined && !UNDOES.test(command)) throw gone(lost, "its place was already lost");
      still();
      const others = chosen === undefined && selection !== null ? also : [];
      return engine.cmd(chosen ?? selection, command, decided, {
        pane: context.paneId,
        ...(others.length > 0 ? { also: others } : {}),
        ...(extra.join ? { join: true } : {}),
        ...(extra.stay ? { stay: true } : {}),
        ...(page !== undefined ? { page } : pageHint()),
      });
    }, { reads, moves: MOVES.test(command) && extra.selection === undefined, undoes: UNDOES.test(command), chooses: () => chooses || chosen !== undefined, places: () => PLACES.test(command) && !extending });
  };
  const doc: DocumentHandle = {
    cmd: send,
    busy: () => inFlight > 0,
    objects: async (ask) => engine.client.objects(whenOpen(), ask),
    setDrawing: (drawing) => queued(async (still) => {
      const made = await drawing;
      still();
      // Uno che c'è già sta al suo posto: il cursore non conta.
      if (lost && !made.of) throw gone(lost, "its place was already lost");
      return engine.setDrawing(selection, made);
    }, { chooses: () => true }),
    media: async (key) => engine.client.media(whenOpen(), key),
    display: async (page, band) => engine.client.display(whenOpen(), page, { band: band ?? null, watch: false }),
    hit: async (page, x, y, header, story) => engine.client.hit(whenOpen(), page, x, y, header, story),
    seen: async (page, x, y) => engine.client.seen(whenOpen(), page, x, y),
    async caret(of) {
      if (of) return engine.client.caret(whenOpen(), of);
      // Il cursore di una scelta appena messa, che aspetta ancora il suo turno.
      if (choosing > 0) await queue;
      const asked = selection;
      const state = await engine.client.caret(whenOpen(), asked, pageHint().page, context.paneId);
      // Una selezione cambiata nel frattempo vuole il suo cursore, non questo.
      if (!closed && selection === asked) {
        // Le celle scelte si ritrovano altrove, o non più, e la casella del cursore può non esserci: lo dice il motore.
        const what = asked && lostIn(asked, state.selection);
        if (what || (asked?.cells !== undefined && !sameSelection(state.selection, asked))) {
          selection = state.selection;
          lost = what;
        } else if (asked && (state.selection.place !== asked.place || (inPart(asked) && asked.storyName === undefined && sameSelection(state.selection, asked)))) {
          // Il testo l'ha portata altrove, o è una scelta fatta qui, che non ha ancora i nomi del motore.
          selection = state.selection;
        }
        caretState = state;
        paneChanged();
      }
      return state;
    },
    proofText: async (page) => engine.client.proofText(whenOpen(), page),
    proofRects: async (page, ranges) => engine.client.proofRects(whenOpen(), page, ranges),
    find: async (text, from) => engine.client.find(whenOpen(), text, from),
    undo: (step) => send(step < 0 ? "edit.undo" : "edit.redo"),
    // Dopo i comandi già dati: uno ancora in fila non è partito, e la lettura gli passerebbe davanti.
    async state(ids, of) {
      whenOpen();
      await queue;
      return stateNow(ids, of);
    },
    pageCount: () => sizes.length,
    async query(command, params) {
      whenOpen();
      // Senza selezione: il motore non sposta quella di nessun riquadro. Un
      // comando che cambiasse il documento lo dice comunque alla sessione.
      const { outcome, changed: edited } = await engine.cmd(null, command, params);
      if (edited && !closed) lease.edited(context.paneId);
      return outcome.result;
    },
    shared: engine,
    subscribe(listener) {
      docListeners.add(listener);
      return () => docListeners.delete(listener);
    },
  };
  const file: DxFile = {
    id: () => lease.id(),
    name: () => nameOf(lease.id()),
    meta: () => lease.meta(),
    status: () => status,
    error: () => failure,
    async retry() {
      if (status !== "failed") return;
      // Un file letto che non si è lasciato mostrare si rimisura; uno che non
      // si apre lo riapre la sessione, per tutti i riquadri.
      if (lease.error() !== null) {
        await lease.retry().catch(() => {});
        return;
      }
      opening();
      await show().catch(fail);
    },
    async bytes() {
      // Una copia per chi la chiede, non quella da cui la sessione riparte.
      return (await engine.client.serialize(whenOpen())).bytes;
    },
    subscribe(listener) {
      fileListeners.add(listener);
      return () => fileListeners.delete(listener);
    },
  };
  const choose = (to: DocSelection | null, others: readonly DocPos[]): void => {
    lost = null;
    selection = to;
    also = to === null ? [] : others;
    caretState = null;
    if (!closed) paneChanged();
  };
  const pane: PaneState = {
    selection: () => selection,
    also: () => also,
    setSelection(next, others = []) {
      const set = (): void => {
        const to = typeof next === "function" ? next(selection) : next;
        if (typeof next === "function") {
          if (to === selection) return;
        } else dropped = 0;
        choose(to, others);
      };
      if (inFlight === 0) return set();
      choosing += 1;
      const turn = (given += 1);
      inLine(() => {
        choosing -= 1;
        if (typeof next !== "function" || turn > dropped) set();
      }).catch((error: unknown) => console.warn("documenti: la scelta non si è messa", error));
    },
    seek(find, { relative = false } = {}) {
      choosing += 1;
      const turn = (given += 1);
      return inLine(async () => {
        if (relative && turn <= dropped) {
          choosing -= 1;
          return false;
        }
        const sought = await find().catch((error: unknown) => {
          console.warn("documenti: la scelta non si ritrova", error);
          return null;
        }).finally(() => {
          choosing -= 1;
        });
        if (sought) {
          if (!relative) dropped = 0;
          choose(sought.selection, sought.also ?? []);
        } else if (sought === null) {
          notify(dxText("choiceLost"), "guasto");
          dropped = given;
        }
        return Boolean(sought);
      });
    },
    caret: () => caretState,
    view: () => ({ u: unit(), tops, widths: sizes.map((size) => size.w), heights: sizes.map((size) => size.h), pages: sizes.map((size) => size.page) }),
    scroller: scroll,
    focused: () => root.contains(document.activeElement),
    subscribe(listener) {
      paneListeners.add(listener);
      return () => paneListeners.delete(listener);
    },
  };

  const parts: PartContextHandle = createPartContext({
    doc,
    file,
    pane,
    painter,
    layers: { root, content: over, marks, chrome: body, stage, ime, flow, bands, loading: loadText },
    shell: {
      requestMode: (id) => deps.requestMode?.(id),
      requestLook: (look) => deps.requestLook?.(look),
      showPanel: (id) => {
        deps.showPanel?.(id);
        for (const reveal of [...reveals]) reveal(id);
      },
    },
    initial: {
      mode,
      look: shownLook(parent),
      readonly: false,
      broken: false,
      tab: null,
      hf: false,
      tool: null,
      dock: null,
      zoom: 1,
      zoomShown: 1,
      ink: "light",
      selectedObject: null,
      chosen: null,
    },
    ...(compact ? { compact } : {}),
    ...(context.escapeLeaves ? { escapeLeaves: true } : {}),
    ...(deps.dev !== undefined ? { dev: deps.dev } : {}),
  });
  // Ciò che le parti decidono sulla carta si vede sul guscio, prima di loro:
  // chi legge una misura dopo aver cambiato lo stato la trova già nuova.
  const dress = (): void => {
    const { ink, look, mode: shown } = parts.context.state.get();
    root.dataset.ink = ink;
    root.dataset.paper = paperOf(look, shown);
  };
  dress();
  /**
   * In Scrittura la colonna segue il riquadro: la sua larghezza va al motore,
   * che reimpagina (la vista Web). Al cambio di modo, di misure, di zoom del
   * testo o dell'astuccio; mai a un tasto.
   */
  const column = (): void => {
    const { mode: shown, zoomShown, dock } = parts.context.state.get();
    if (shown !== "scrittura") return viewer.writing(null);
    const width = writingColumn(fitBox(scroll, dock, compact), zoomShown, compact ? CARD_SIDES : undefined);
    if (width !== null) viewer.writing(width);
  };
  const stopState = parts.context.state.subscribe((state, previous) => {
    dress();
    // La parte degli oggetti dice che cosa è scelto dopo la selezione.
    if (state.selectedObject !== previous.selectedObject) countChosen();
    if (state.mode !== previous.mode || state.zoomShown !== previous.zoomShown || state.dock !== previous.dock) column();
    if (state.zoom === previous.zoom) return;
    applyUnit();
    paneChanged();
    schedule();
  });
  for (const failure of parts.mountParts(deps.parts ?? [])) {
    console.error(`documenti: la parte «${failure.part}» non si è montata`, failure.error);
  }
  const stopOffers = parts.offers.subscribe(changed);
  const selected = createSelectedText(pane, (of) => engine.client.selectedText(whenOpen(), of), () => deps.onSelectionChange?.());
  docListeners.add(() => selected.refresh());

  // Lo scorrimento e le misure del riquadro: si dipinge al prossimo fotogramma.
  scroll.addEventListener("scroll", schedule, { ...listen, passive: true });
  const stopSize = (deps.observeSize ?? observeSize)(scroll, () => {
    column();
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

  // Le parole scritte qui una volta sola: quelle delle parti le seguono loro.
  const stopLanguage = onLanguage(() => {
    const now = nameOf(lease.id());
    ime.setAttribute("aria-roledescription", dxText("document"));
    flow.setAttribute("aria-label", dxText("flow", { name: now }));
    sayLoad(loadSays, now);
  });

  void open().catch(fail);

  // Revisioni, Commenti e Proprietà nell'ispettore, dalle parti (`side/`).
  const panels: SurfacePanels = {
    // Le proprietà le dice la scheda del documento, le note a piè di pagina
    // stanno nella pagina.
    covers: ["footnotes", "properties"],
    list: () => parts.offers.panels(),
    subscribe: (listener) => parts.offers.subscribe(listener),
    onShow(listener) {
      reveals.add(listener);
      return () => reveals.delete(listener);
    },
  };

  const wordsSaid = (numbers: Intl.NumberFormat, total: number): string => {
    const count = numbers.format(total);
    return chosenWords === null ? t("rich.status.words", { count }) : t("rich.status.words.selected", { selected: numbers.format(chosenWords), count });
  };
  const statusItems = (): readonly SurfaceStatusItem[] => {
    const notice = lease.notice();
    const said: SurfaceStatusItem[] = notice ? [{ id: "session", text: dxText(NOTICE_KEY[notice]) }] : [];
    if (sizes.length === 0 || status === "failed") return [...said, ...parts.offers.status()];
    const numbers = new Intl.NumberFormat(document.documentElement.lang || undefined);
    const items: SurfaceStatusItem[] = [
      ...said,
      { id: "page", text: t("rich.status.page", { at: numbers.format(at + 1), total: numbers.format(sizes.length) }) },
    ];
    if (words !== null) {
      items.push({ id: "words", text: wordsSaid(numbers, words), hint: t("rich.status.words.hint") });
    }
    return [...items, ...parts.offers.status()];
  };

  return {
    family: RICH_FAMILY,
    profile,
    surfaceId: context.paneId,
    modes: RICH_MODES,
    ...(compact ? { defaultMode: RICH_WRITING_MODE } : {}),
    holding: createHolding(lease, file),
    setReadOnly(next) {
      held = next;
      applyReadOnly();
    },
    // Il nome nuovo lo dice la sessione (`renamed`): qui basta dire che la superficie resta.
    followRename() {},
    setMode(next) {
      requireMode(RICH_MODES, next);
      mode = MODE_OF[next] ?? "pagina";
      root.dataset.mode = mode;
      viewer.reading(mode === "lettura");
      parts.context.state.set({ mode });
      changed();
    },
    // Nella scheda la barra è quella della shell, sulle stesse azioni.
    ownBar: !compact,
    ownMiniBar: true,
    get editorActions() {
      return parts.offers.actions() ?? undefined;
    },
    get paperFit() {
      return parts.offers.paperFit() ?? undefined;
    },
    selectedText: () => selected.read(),
    zone: (step) => stepZone(step, parts.offers.zones(), scroll, ime),
    focus() {
      // Il fuoco sta nell'area di testo nascosta: tastiera, IME e appunti arrivano lì.
      ime.focus({ preventScroll: true });
    },
    find: () => parts.offers.find(),
    history(step) {
      // Nel modo Lettura e in sola lettura non si annulla niente; senza
      // modifiche, niente da annullare.
      if (engine.docId === null || parts.context.state.get().readonly || mode === "lettura" || (step === "undo" && !engine.edited)) return false;
      void doc.undo(step === "undo" ? -1 : 1).then(repaint, (error: unknown) => console.warn("documenti: l'annullamento non è riuscito", error));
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
    panels,
    destroy() {
      if (closed) return;
      closed = true;
      clearTimeout(chosenTimer);
      clearTimeout(recount);
      stopFrame?.();
      stopFrame = null;
      stopSize();
      looks.disconnect();
      stopOffers();
      selected.close();
      stopLanguage();
      life.abort();
      parts.close();
      stopState();
      statusListeners.clear();
      paneListeners.clear();
      docListeners.clear();
      fileListeners.clear();
      reveals.clear();
      stopEngine();
      stopRelaid();
      stopSession();
      viewer.close();
      painter.dispose();
      // L'ultimo riquadro del documento salva, mette in bozza ciò che resta e chiude il motore; prima
      // finiscono i comandi già partiti (l'ultima lettera, il disegno lasciato aperto).
      if (inFlight === 0) lease.release();
      else drain();
      root.remove();
    },
  };
}
