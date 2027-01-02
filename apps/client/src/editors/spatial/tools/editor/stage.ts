// L'editor del disegno: gli strati del foglio e il painter. Un pezzo di
// createDrawEditor (`../editor.ts`): lavora sul contesto che i pezzi
// condividono.

import type { Lifetime, Teardown } from "../../../../ui/lifetime";
import type { Bounds } from "../../scene/geometry";
import type { Point } from "../../scene/matrix";
import { tagName, type ContainerNode, type DocumentModel, type ElementPart, type LeafNode } from "../../scene/model";
import { SVG_NS } from "../../scene/read";
import { t } from "../../strings";
import { createOverlay, type SceneOverlay } from "../../painter/overlay";
import { PaintBuilder, type Page, type PaintScene, type PaintSource } from "../../painter/paint";
import { createSvgPainter, type ScenePainter } from "../../painter/svg-dom";
import { NewIds, pageFor } from "../edit";
import { boardAt, boardsOf, pageRect, type Board } from "../boards";
import type { LineEnd } from "../connectors";
import type { ConnectorKind } from "../../scene/connectors";
import { SceneIndex, SceneIndexer, type LayerInfo } from "../hit";
import type { DrawImages } from "../editor";
import { INK_KEY, inkCopyKey, PAGE_SHEET } from "./constants";
import { inlineChrome, type DrawChrome, type DrawPanelId, type DrawPanelPiece } from "./chrome/hosts";
import { pannelliTab } from "./chrome/pannelli-tab";
// La scheda Risorse (T10): il pannello, e i tipi del registro del Completo.
import { dichiaraRifiutati } from "../campi-rifiutati";
import { createResourcesPanel, type PannelloRisorse } from "../resources-panel";
import type { Selezione, Sezioni, TavoleDocumento } from "../../completo/sezioni";
import type { MotoreDelDisegno } from "../../motore/gesti";
import { attachDrawPaper } from "./carta";
import { createBarretta } from "./barretta";
import { createDrawBanda } from "./chrome/banda";
import { apriColoreDelDisegno } from "./chrome/colore-scheda";
import { createToolOptionsRow } from "./chrome/fila-opzioni";
import { readColorSheet, readShapes, readWidths } from "../../preferences";
import { createEmptySheetInvite, statoFoglioVuoto } from "./foglio-vuoto";
import { createMoveFeedback } from "./sposta-avviso";
import type { EditorContext } from "./context";
import { nodeAtPath } from "./helpers";
import type { Sheet } from "./types";

/// Un passo del percorso dell'isolamento: il contenitore, ciò che lo
/// rappresenta dove sta, lui o per un simbolo l'istanza da cui ci si entra,
/// e quante delle istanze da cui si è entrati servono per arrivarci.
interface IsolationStep {
  readonly node: ContainerNode;
  readonly pick: ElementPart;
  readonly through: number;
}

/// I marcatori delle anteprime dei connettori, uno per editor: l'id deve
/// essere unico nella pagina.
let previewTips = 0;

/// Ciò che la barra del ritaglio, gli strati del foglio e il painter dà agli altri pezzi dell'editor.
export interface StageContext {
  /// Dove stanno barra, colonna, foglio e pannelli.
  chrome: DrawChrome;
  /// Vero se i pannelli stanno in schede di chi ospita l'editor: aprirne uno
  /// chiede la scheda `id`, e la cromatura li apre e li chiude quando la
  /// scheda si monta e si smonta (C1).
  routed: (id: DrawPanelId, open: boolean) => boolean;
  /// Ciò che chiede il pulsante di un pannello: aprirlo se è chiuso; con le
  /// schede, sempre mostrarlo.
  toggles: (element: HTMLElement) => boolean;
  /// La scheda Risorse (T10): il Completo aperto e acceso le dà le sue
  /// sezioni (`null` la toglie); `showResources` la apre o la chiude.
  collegaCompleto: (sezioni: Sezioni | null, motore: MotoreDelDisegno | null) => void;
  showResources: (open: boolean, focus?: boolean) => void;
  /// Apre la sezione `id` della scheda e ci porta il fuoco; falso se adesso non c'è.
  portaSezione: (scheda: "design" | "risorse", id: string) => boolean;
  /// Rifà le sezioni di Risorse, se la scheda si vede e il disegno o la selezione sono cambiati.
  syncResources: () => void;
  /// Tab e Maiusc+Tab di VectorCraft (`window.dock`, `window.panels`): Tab nasconde la
  /// barra, la colonna e i pannelli che si vedono, o rimostra quelli che l'ultimo Tab ha
  /// nascosto (tutti e tre se nessuno si vede); `soloPannelli` mostra o nasconde i soli
  /// pannelli. `null` rimostra tutto, uscendo dal Completo.
  pannelliTab: (soloPannelli: boolean | null) => void;
  /// Il tipo del prossimo connettore: l'ultimo scelto nel pannello.
  connectorKind: ConnectorKind;
  /// I capi dei connettori che si possono prendere, per l'indice `index`.
  lineEndsFor: { readonly index: SceneIndex; readonly ends: readonly LineEnd[] } | null;
  previewTip: string;
  stage: HTMLDivElement;
  dock: HTMLDivElement;
  paper: HTMLDivElement;
  sheetLayer: HTMLDivElement;
  gridMark: SVGSVGElement;
  gridMinor: SVGPathElement;
  gridMajor: SVGPathElement;
  images: DrawImages | undefined;
  painter: ScenePainter;
  previewCamera: SVGGElement;
  previewLayer: SVGGElement;
  nameLayer: HTMLDivElement;
  overlay: SceneOverlay;
  /// Quante copie in simmetria del tratto in corso lo strato può mostrare.
  inkCopies: number;
  clearInk: () => void;
  cursorMark: HTMLDivElement;
  builder: PaintBuilder;
  indexer: SceneIndexer;
  paintSource: () => PaintSource;
  scene: PaintScene;
  index: SceneIndex | null;
  /// Le tavole del disegno di adesso, cercate una volta per scena. Il foglio
  /// delle annotazioni non ne ha.
  boards: readonly Board[] | null;
  boardsNow: () => readonly Board[];
  /// Ciò che lo strumento Tavola ha scelto: l'id di una tavola, [`PAGE_SHEET`]
  /// per la pagina di un disegno senza tavole, `null` per niente. Resta
  /// quando si cambia strumento, e lo si ritrova tornando.
  boardChosen: string | null;
  chosenSheet: () => Sheet | null;
  sheetAt: (p: Point) => Sheet | null;
  editable: () => boolean;
  isolatedNode: () => ContainerNode | null;
  isolatedThrough: () => readonly LeafNode[];
  isolationOf: (node: ContainerNode, through: readonly LeafNode[]) => NonNullable<EditorContext["isolation"]>;
  isolationSteps: () => IsolationStep[] | null;
  isolationChain: () => object[] | null;
  currentIndex: () => SceneIndex;
  /// I livelli del disegno, quelli dell'indice se c'è già.
  currentLayers: () => readonly LayerInfo[];
  currentPage: () => Page | null;
  grownPage: (bounds: Bounds | null) => string | null;
  newIds: () => NewIds;
}

/// Monta gli strati del foglio e il painter.
export function installStage(ctx: EditorContext): void {
  const {
    life, folio, drawingFonts, pictureFonts, root, header, toolbar, surface, live, surfaceHint, tree, historyPanel, suggestions, accessPanel,
    panel, arrangeBar, isolationBar, linkLayer, progressBar, describeBar, host, options
  } = ctx;
  ctx.connectorKind = "elbow";
  ctx.lineEndsFor = null;
  /// L'id del marcatore dell'anteprima di un connettore nuovo.
  const previewTip = `draw-preview-tip-${++previewTips}`;
  ctx.previewTip = previewTip;

  // Il foglio con la sua barra e, accanto, i pannelli: l'albero degli
  // oggetti, le proprietà e, in fondo, la cronologia e
  // l'accessibilità.
  const stage = document.createElement("div");
  ctx.stage = stage;
  stage.className = "draw-stage";
  stage.append(surface, linkLayer, arrangeBar, isolationBar, progressBar, describeBar);
  const dock = document.createElement("div");
  ctx.dock = dock;
  dock.className = "draw-dock";
  dock.hidden = true;
  // La scheda Risorse (T10): i campioni del documento e le sezioni del
  // registro, solo col Completo aperto (`collegaCompleto`).
  // La selezione che le sezioni del registro vedono: gli oggetti scelti, e i punti
  // scelti con lo strumento del motore di adesso, dal suo stato (T12, giro 4).
  const selezioneSezioni = (): Selezione => {
    const id = ctx.motoreTool;
    const punti = id === null ? undefined : ctx.statoStrumento(id)?.anchors;
    return { numero: ctx.selectedUnits().length, punti: Array.isArray(punti) ? punti : [] };
  };
  /// Le tavole per la sezione «Tavole» del Design: quelle del disegno, la tavola dove sta la vista.
  const tavoleSezioni = (): TavoleDocumento => ({
    elenco: ctx.boardsNow().map((b) => ({ id: b.id, nome: b.name, rect: b.rect })),
    ...(ctx.scene.root.page === null ? {} : { pagina: pageRect(ctx.scene.root.page) }),
    attuale: ctx.currentBoard()?.id ?? null,
    // Come Vai alla tavola di VectorCraft: la sceglie e la inquadra nella finestra.
    visita: (indice) => void ctx.visitBoard(indice, true),
  });
  const rileggiStrumento = (): void => {
    const id = ctx.motoreTool;
    if (id !== null && !ctx.disposed) ctx.rileggiStato(id);
  };
  const resources: PannelloRisorse = createResourcesPanel(life, {
    modello: () => ctx.engine.model,
    selezione: selezioneSezioni,
    colori: () => ctx.selectionColors(),
  });
  resources.element.hidden = true;
  dichiaraRifiutati([panel.element, resources.element], life);
  let completoAperto = false;
  dock.append(tree.element, panel.element, historyPanel.element, accessPanel.element, resources.element);
  header.append(ctx.topStart, toolbar);
  if (folio?.controls) header.append(folio.controls);
  header.append(ctx.topEnd);
  const chrome = options.chrome ?? inlineChrome();
  ctx.chrome = chrome;
  /// Vero mentre la cromatura apre o chiude un pannello nella sua scheda.
  let placing = false;
  ctx.routed = (id, open) => {
    if (chrome.reveal === undefined || placing) return false;
    if (open) chrome.reveal(id);
    return true;
  };
  ctx.toggles = (element) => element.hidden || chrome.reveal !== undefined;
  const piece = (element: HTMLElement, offered: () => boolean, show: (open: boolean) => void): DrawPanelPiece => {
    const placed = (open: boolean) => () => {
      placing = true;
      try {
        show(open);
      } finally {
        placing = false;
      }
    };
    return { element, offered, open: placed(true), close: placed(false) };
  };
  const { has } = ctx;
  const extraTail: HTMLElement[] = [];
  if (folio === undefined && !ctx.compact) {
    const banda = createDrawBanda(ctx, life);
    ctx.drawBanda = banda;
    extraTail.push(banda.element);
  }
  chrome.place(host, {
    root,
    top: header,
    rail: ctx.railColumn,
    stage,
    dock,
    // Le schede dell'ispettore: il documento o l'oggetto, l'albero, ciò che
    // si inserisce, la cronologia, la verifica.
    panels: [
      {
        id: "design",
        title: () => t("draw.chrome.tab.design"),
        icon: "draw-design",
        pieces: [
          piece(panel.element, () => has("properties"), (open) => ctx.showPanel(open, false, false)),
        ],
      },
      { id: "layers", title: () => t("draw.chrome.tab.layers"), icon: "draw-layers", pieces: [piece(tree.element, () => true, (open) => ctx.showObjects(open, false))] },
      // Risorse (T10): solo col Completo aperto, fra Livelli e Cronologia.
      { id: "resources", title: () => t("draw.chrome.tab.resources"), icon: "draw-resources", pieces: [piece(resources.element, () => completoAperto, (open) => ctx.showResources(open, false))] },
      { id: "history", title: () => t("draw.chrome.tab.history"), icon: "draw-history", pieces: [piece(historyPanel.element, () => has("history"), (open) => ctx.showHistory(open, false))] },
      { id: "accessibility", title: () => t("draw.chrome.tab.accessibility"), icon: "draw-access", pieces: [piece(accessPanel.element, () => has("accessibility"), (open) => ctx.showAccess(open, false))] },
    ],
    tail: [suggestions.element, ...extraTail, surfaceHint, live],
  });

  // Tab e Maiusc+Tab come VectorCraft. Il dock si nasconde con lo stile: `hidden` lo
  // tiene `syncDock` (il dock c'è se un pannello è aperto). Con i pannelli
  // nell'ispettore dello Scrittoio li mostra e li nasconde l'ispettore.
  const tab = pannelliTab(header, ctx.railColumn, {
    siVedono: () => chrome.panelsShown?.() ?? (!dock.hidden && dock.style.display !== "none"),
    mostra(si) {
      if (chrome.panelsShown !== undefined) {
        if (chrome.panelsShown() !== si) ctx.options.onToggleInspector?.();
      } else dock.style.display = si ? "" : "none";
    },
  });
  ctx.pannelliTab = (soloPannelli) => {
    tab(soloPannelli);
    ctx.syncDock();
  };

  // Risorse (T10): si apre solo col Completo. Senza, la sua scheda non c'è,
  // e il pannello, se era aperto nel dock, si chiude.
  // Lo strumento del motore scelto o il suo stato cambiano (i punti scelti): le sezioni
  // del Design si rifanno. Si ascolta solo col Completo aperto.
  let stopStati: Teardown | null = null;
  life.add(() => {
    stopStati?.();
    stopStati = null;
  });
  ctx.collegaCompleto = (sezioni, motore) => {
    completoAperto = sezioni !== null;
    resources.collega(sezioni, motore);
    // Il Design prende le sue sezioni dallo stesso registro.
    panel.collegaSezioni(sezioni, motore, selezioneSezioni, rileggiStrumento, tavoleSezioni);
    stopStati?.();
    stopStati = null;
    if (sezioni !== null) {
      const spegniStati = ctx.ascoltaStati((id) => {
        if (id === ctx.motoreTool) panel.aggiornaSezioni();
      });
      const spegniStrumento = ctx.ascoltaStrumentoMotore(() => panel.aggiornaSezioni());
      stopStati = () => {
        spegniStati();
        spegniStrumento();
      };
    }
    if (!completoAperto && !resources.element.hidden) ctx.showResources(false, false);
    ctx.chrome.refresh?.();
  };
  /// Il disegno e la selezione che Risorse mostra; `null` finché non si è aperta.
  let risorseViste: { readonly index: SceneIndex; readonly keys: string } | null = null;
  ctx.syncResources = () => {
    if (!completoAperto || resources.element.hidden) return;
    const index = ctx.currentIndex();
    const keys = ctx.selection.join("\n");
    if (risorseViste !== null && risorseViste.index === index && risorseViste.keys === keys) return;
    risorseViste = { index, keys };
    resources.aggiorna();
  };
  ctx.portaSezione = (scheda, id) => {
    const dove = scheda === "design" ? panel : resources;
    return !dove.element.hidden && dove.focusSection(id);
  };
  ctx.showResources = (open, focus = true) => {
    if (open && !completoAperto) return;
    // Nell'ispettore: la sua scheda, e il fuoco ci va.
    if (ctx.routed("resources", open)) {
      if (open && focus && !resources.element.hidden) resources.element.focus({ preventScroll: true });
      return;
    }
    if (!open && resources.element.contains(document.activeElement)) surface.focus({ preventScroll: true });
    resources.element.hidden = !open;
    ctx.syncDock();
    ctx.syncResources();
    if (open && focus) resources.element.focus({ preventScroll: true });
  };

  // Carta giorno/notte (T19), invito foglio vuoto (T14) e feedback spostamento (T5),
  // solo per i disegni (non per il foglio annotazioni di un PDF).
  if (folio === undefined) {
    ctx.drawPaper = attachDrawPaper({
      root,
      source: options.paperSource ?? null,
      lifetime: life,
    });
    if (ctx.options.compact !== true) {
      // L'invito sta nella tavola, come nel prototipo (`v.stage.append`):
      // il piano lo voleva nella `tail` del guscio, che sta fuori dalla tavola
      // e lo centrerebbe sull'editor intero. La scena lo ridisegna
      // (`controls.ts`); qui spazio, motore e lingua, che non fanno una scena.
      const invite = createEmptySheetInvite(stage);
      ctx.emptyInvite = invite;
      const ridisegna = (): void => {
        if (!ctx.disposed) invite.sync(statoFoglioVuoto(ctx, ctx.editable()));
      };
      ctx.relabels.push(ridisegna);
      life.add(ctx.status.subscribe(ridisegna));
      if (options.spaceMenu) life.add(options.spaceMenu.subscribe(ridisegna));
      life.add(() => invite.destroy());
    }
    // La scheda di una nota tiene la riga di oggi (`options.compact`: `ctx.compact` non è impostato).
    if (ctx.options.compact !== true) {
      let foglioColore: { readonly anchor: HTMLElement | null; close(): void } | null = null;
      ctx.openDrawColorSheet = (anchor) => {
        const aperto = foglioColore;
        foglioColore = null;
        aperto?.close();
        // Il secondo clic sullo stesso pulsante chiude e basta.
        if (aperto !== null && aperto.anchor === (anchor ?? null)) return;
        const foglio = apriColoreDelDisegno(ctx, anchor, () => {
          if (foglioColore === mio) foglioColore = null;
        });
        const mio = { anchor: anchor ?? null, close: () => foglio.close() };
        foglioColore = mio;
      };
      ctx.toolOptionsRow = createToolOptionsRow({
        host: stage,
        ctx,
        onOpenColor: (anchor) => {
          if (ctx.openDrawColorSheet) ctx.openDrawColorSheet(anchor);
          else ctx.colorWell.element.querySelector<HTMLButtonElement>("button")?.click();
        },
        lifetime: life,
      });
      // Le unità e «I tuoi spessori» (`draw.widths`) e raggio, lati e punte
      // (`draw.shapes`) si leggono all'apertura: fino ad allora la fila mostra i
      // valori di serie, poi si rifà con quelli salvati.
      void Promise.all([readWidths(), readShapes(), readColorSheet()]).then(() => {
        if (!ctx.disposed) ctx.toolOptionsRow?.sync();
      });
      ctx.barretta = createBarretta(stage, ctx, life);
    }
    const feedback = createMoveFeedback(stage);
    ctx.moveFeedback = feedback;
    life.add(() => feedback.destroy());
  }

  // La carta, la griglia, il painter, poi l'anteprima delle forme, poi lo
  // strato sopra: l'ordine in cui si vedono. La carta è bianca in ogni tema:
  // è il fondo su cui il disegno si legge anche fuori dall'editor, e su cui
  // S009 misura il contrasto del tratto.
  const paper = document.createElement("div");
  ctx.paper = paper;
  paper.className = "draw-page";
  paper.setAttribute("aria-hidden", "true");
  // Con le tavole, ognuna ha la sua carta, e fra l'una e l'altra c'è il
  // tavolo, come in Illustrator.
  const sheetLayer = document.createElement("div");
  ctx.sheetLayer = sheetLayer;
  sheetLayer.className = "draw-sheets";
  sheetLayer.setAttribute("aria-hidden", "true");
  surface.append(paper, sheetLayer);
  // Sul foglio delle annotazioni la carta porta la pagina del PDF.
  if (folio !== undefined) paper.append(folio.background);
  // Le righe sottili e, una ogni cinque, quelle marcate.
  const gridMark = document.createElementNS(SVG_NS, "svg");
  ctx.gridMark = gridMark;
  gridMark.setAttribute("class", "draw-grid");
  gridMark.setAttribute("aria-hidden", "true");
  const gridMinor = document.createElementNS(SVG_NS, "path");
  ctx.gridMinor = gridMinor;
  const gridMajor = document.createElementNS(SVG_NS, "path");
  ctx.gridMajor = gridMajor;
  gridMajor.setAttribute("data-major", "");
  gridMark.append(gridMinor, gridMajor);
  surface.append(gridMark);
  const images = options.images;
  ctx.images = images;
  const painter = createSvgPainter(surface, life, {
    fonts: pictureFonts,
    families: drawingFonts,
    ...(images === undefined ? {} : { images: (href: string, owner: Lifetime) => images.url(href, owner) }),
  });
  ctx.painter = painter;
  const preview = document.createElementNS(SVG_NS, "svg");
  preview.setAttribute("class", "draw-preview");
  preview.setAttribute("aria-hidden", "true");
  const previewCamera = document.createElementNS(SVG_NS, "g");
  ctx.previewCamera = previewCamera;
  const previewLayer = document.createElementNS(SVG_NS, "g");
  ctx.previewLayer = previewLayer;
  previewCamera.append(previewLayer);
  preview.append(previewCamera);
  surface.append(preview);
  // I nomi delle tavole, sopra il disegno, che non li copre.
  const nameLayer = document.createElement("div");
  ctx.nameLayer = nameLayer;
  nameLayer.className = "draw-sheets";
  nameLayer.setAttribute("aria-hidden", "true");
  surface.append(nameLayer);
  const overlay = createOverlay(surface, life);
  ctx.overlay = overlay;
  ctx.inkCopies = 0;
  /// Toglie dallo strato il tratto in corso, con le sue copie in simmetria.
  const clearInk = (): void => {
    overlay.setInk(INK_KEY, null);
    for (let k = 0; k < ctx.inkCopies; k++) overlay.setInk(inkCopyKey(k), null);
    ctx.inkCopies = 0;
  };
  ctx.clearInk = clearInk;
  // Il cursore del foglio: si vede quando lo muove la tastiera.
  const cursorMark = document.createElement("div");
  ctx.cursorMark = cursorMark;
  cursorMark.className = "draw-cursor";
  cursorMark.setAttribute("aria-hidden", "true");
  cursorMark.hidden = true;
  surface.append(cursorMark);

  const builder = new PaintBuilder();
  ctx.builder = builder;
  // Col foglio si sceglie e si cerca solo nei gruppi della pagina.
  const indexer = new SceneIndexer(builder, (id) => ctx.engine.holder(id), folio === undefined ? null : (model) => folio.scope(model));
  ctx.indexer = indexer;
  /// Col foglio il painter disegna una vista del documento: la stessa
  /// radice coi soli gruppi della pagina. È sempre lo stesso oggetto per lo
  /// stesso motore, così il painter riusa ciò che ha già disegnato.
  let folioView: {
    readonly of: DocumentModel;
    readonly root: ContainerNode;
    readonly model: { bom: string; parts: DocumentModel["parts"]; root: ContainerNode };
  } | null = null;
  const paintSource = (): PaintSource => {
    const model = ctx.engine.model;
    if (folio === undefined || model === null) return ctx.engine;
    if (folioView === null || folioView.of !== model) {
      const root: ContainerNode = { ...model.root };
      folioView = { of: model, root, model: { bom: model.bom, parts: [], root } };
    }
    const shown = new Set<ContainerNode>(folio.scope(model));
    Object.assign(folioView.root, model.root, {
      parts: model.root.parts.filter((part) => typeof part === "string" || (part.kind === "container" && shown.has(part))),
    });
    const real = model.root;
    const root = folioView.root;
    folioView.model.parts = model.parts.map((part) => (part === real ? root : part));
    return { model: folioView.model, holder: (id) => ctx.engine.holder(id) };
  };
  ctx.paintSource = paintSource;
  ctx.scene = builder.build(paintSource());
  ctx.index = null;
  const EMPTY = new SceneIndex([], []);

  ctx.boards = null;
  const boardsNow = (): readonly Board[] => (ctx.boards ??= ctx.engine.model === null || folio !== undefined ? [] : boardsOf(ctx.engine.model));
  ctx.boardsNow = boardsNow;
  ctx.boardChosen = null;

  /// La tavola scelta, o la pagina; `null` se non c'è più.
  const chosenSheet = (): Sheet | null => {
    if (ctx.boardChosen === null) return null;
    const list = boardsNow();
    if (ctx.boardChosen === PAGE_SHEET) {
      const page = ctx.scene.root.page;
      return page === null || list.length > 0 ? null : { board: null, rect: pageRect(page) };
    }
    const board = list.find((each) => each.id === ctx.boardChosen);
    return board === undefined ? null : { board, rect: board.rect };
  };
  ctx.chosenSheet = chosenSheet;

  /// La tavola sotto `p`, la più piccola se più d'una, o la pagina di un
  /// disegno senza tavole, se `p` ci sta dentro; `null` fuori.
  const sheetAt = (p: Point): Sheet | null => {
    const list = boardsNow();
    const board = boardAt(list, p);
    if (board !== null) return { board, rect: board.rect };
    const page = ctx.scene.root.page;
    if (list.length > 0 || page === null) return null;
    const rect = pageRect(page);
    return p[0] >= rect[0] && p[0] <= rect[0] + rect[2] && p[1] >= rect[1] && p[1] <= rect[1] + rect[3] ? { board: null, rect } : null;
  };
  ctx.sheetAt = sheetAt;

  const editable = (): boolean => !ctx.locked && ctx.engine.status === "fubdraw" && ctx.engine.model !== null;
  ctx.editable = editable;

  /// Il gruppo isolato nel disegno di adesso; `null` se non ce n'è, se non
  /// c'è più, o se dentro non si sceglie più: bloccato, nascosto, o dentro
  /// uno che lo è. Si cerca per chiave, che i passi e i testi nuovi tengono
  /// giusta (`follow-isolation.ts`); così le istanze da cui si entra in un
  /// simbolo, e se una non c'è più non c'è più nemmeno il simbolo isolato.
  const isolatedNode = (): ContainerNode | null => {
    const model = ctx.engine.model;
    if (ctx.isolation === null || model === null) return null;
    if (ctx.isolatedFor?.model === model) return ctx.isolatedFor.node;
    const wanted = ctx.isolation;
    const found = (key: string): ElementPart | null => {
      if (!key.startsWith("@")) return ctx.engine.holder(key);
      const node = nodeAtPath(model, key.slice(1).split(".").map(Number));
      return node?.facts.id === null ? node : null;
    };
    const instance = (node: ElementPart | null): node is LeafNode => node !== null && node.kind === "leaf" && node.details?.role === "instance";
    const through: LeafNode[] = [];
    for (const entry of wanted.through) {
      const node = found(entry);
      if (!instance(node)) {
        ctx.isolatedFor = { model, node: null, through: [] };
        return null;
      }
      through.push(node);
    }
    const each = found(wanted.key);
    const node = each !== null && each.kind === "container" && tagName(each) === wanted.tag && indexer.opens(model, each, through) ? each : null;
    ctx.isolatedFor = { model, node, through: node === null ? [] : through };
    return node;
  };
  ctx.isolatedNode = isolatedNode;

  /// Le istanze da cui si è entrati nel simbolo isolato, o in quello che
  /// contiene il gruppo isolato, dalla più esterna; nessuna fuori dai
  /// simboli.
  const isolatedThrough = (): readonly LeafNode[] => (isolatedNode() === null ? [] : ctx.isolatedFor!.through);
  ctx.isolatedThrough = isolatedThrough;

  /// L'isolamento di `node`, in cui si entra dalle istanze `through`.
  const isolationOf = (node: ContainerNode, through: readonly LeafNode[]): NonNullable<typeof ctx.isolation> => ({
    key: ctx.keyOfNode(node),
    tag: tagName(node),
    through: through.map((each) => ctx.keyOfNode(each)),
  });
  ctx.isolationOf = isolationOf;

  /// Il contenitore isolato e chi lo contiene, dal figlio della radice in
  /// giù: dal contenuto di un simbolo si risale all'istanza da cui ci si è
  /// entrati, e da lì a chi la contiene.
  const isolationSteps = (): IsolationStep[] | null => {
    const node = isolatedNode();
    if (node === null) return null;
    const through = isolatedThrough();
    const steps: IsolationStep[] = [];
    let depth = through.length;
    for (let at: ContainerNode | null = node; at !== null && at.parent !== null; ) {
      if (at.details?.role !== "symbol") {
        steps.unshift({ node: at, pick: at, through: depth });
        at = at.parent;
        continue;
      }
      const instance = through[depth - 1];
      if (instance === undefined) return null;
      steps.unshift({ node: at, pick: instance, through: depth });
      depth--;
      at = instance.parent;
    }
    return steps;
  };
  ctx.isolationSteps = isolationSteps;

  /// Ciò che il painter non attenua: i contenitori del percorso fino al
  /// primo simbolo, e l'istanza da cui ci si entra, che lo mostra.
  const isolationChain = (): object[] | null => {
    const steps = isolationSteps();
    if (steps === null) return null;
    const first = steps.findIndex((step) => step.node.details?.role === "symbol");
    if (first < 0) return steps.map((step) => step.node);
    return [...steps.slice(0, first).map((step) => step.node), ...builder.paintsOf(steps[first]!.pick).slice(0, 1)];
  };
  ctx.isolationChain = isolationChain;

  /// Gli oggetti che si scelgono: quelli in cima, o i figli del gruppo
  /// isolato.
  const currentIndex = (): SceneIndex => {
    if (ctx.index === null) ctx.index = ctx.engine.model === null ? EMPTY : indexer.index(ctx.engine.model, isolatedNode(), isolatedThrough(), (node) => ctx.engine.revision(node));
    return ctx.index;
  };
  ctx.currentIndex = currentIndex;

  /// I livelli: quelli dell'indice se c'è già, se no ricavati da soli, una
  /// volta per versione del modello. Il livello corrente si guarda a ogni
  /// cambio, anche al rilascio di un tratto, e in un disegno grande l'indice
  /// intero lì costa (#840).
  let layersMemo: { readonly model: DocumentModel; readonly revision: number; readonly layers: readonly LayerInfo[] } | null = null;
  const currentLayers = (): readonly LayerInfo[] => {
    if (ctx.index !== null) return ctx.index.layers;
    const model = ctx.engine.model;
    if (model === null) return EMPTY.layers;
    const revision = ctx.engine.revision(model.root);
    if (layersMemo === null || layersMemo.model !== model || layersMemo.revision !== revision) layersMemo = { model, revision, layers: indexer.layers(model) };
    return layersMemo.layers;
  };
  ctx.currentLayers = currentLayers;

  /// La pagina: quella del foglio, o quella della radice.
  const currentPage = (): Page | null => (folio === undefined ? ctx.scene.root.page : folio.page());
  ctx.currentPage = currentPage;

  /// Il `viewBox` della pagina allargata per tenere `bounds`; `null` se
  /// basta com'è. La pagina del foglio non si allarga.
  const grownPage = (bounds: Bounds | null): string | null => (folio === undefined ? pageFor(ctx.scene.root.page, bounds) : null);
  ctx.grownPage = grownPage;

  const newIds = (): NewIds => new NewIds((id) => ctx.engine.holder(id) !== null);
  ctx.newIds = newIds;
}
