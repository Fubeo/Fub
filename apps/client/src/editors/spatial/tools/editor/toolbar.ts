// L'editor del disegno: la barra e i pannelli. Un pezzo di createDrawEditor
// (`../editor.ts`): lavora sul contesto che i pezzi condividono.

import { colorWell, type ColorWell } from "../../../../kit/color/well";
import type { ColorChoice } from "../../../../kit/color/picker";
import { createOptionsBar, type OptionItem, type OptionsBar } from "../../../../kit/options-bar";
import { identifier } from "../../../../ui/a11y";
import type { MenuItem } from "../../../../ui/menu";
import { REPLAY_SPEEDS } from "./replay";
import { ariaTasto, suggerimento, tastoCheVale } from "./tasto-che-vale";
import { iconEl } from "../../../../ui/icons";
import type { Item } from "../../scene/classify";
import type { LengthUnit } from "../../scene/rulers";
import { t, type DrawKey } from "../../strings";
import { createProperties, type SectionId, type Properties } from "../properties";
import { documentSwatches } from "../swatches";
import type { Grid } from "../grid";
import { SceneIndex } from "../hit";
import { createHistoryPanel, type HistoryPanel } from "../history-panel";
import { createSuggestions, type SuggestionId, type Suggestions } from "../suggestions";
import { createAccessPanel, type AccessPanel } from "../accessibility-panel";
import type { Problem } from "../audit";
import { createObjectTree, type ObjectTree } from "../objects";
import { drawPickerText } from "../color-text";
import { customColor, DEFAULT_COLOR, PALETTE, swatchOf, WIDTHS } from "../palette";
import type { Feature, ToolId } from "../registry";
import { BAR_FEATURES, IMAGE_BINDING, ZOOM_STEP } from "./constants";
import { apriMenuDisegno } from "./chrome/commands";
import { installPenOptions } from "./chrome/pen-options";
import { installRail } from "./chrome/rail";
import { createDesignTesta, type DesignTestaHandle } from "./chrome/design-testa";
import type { EditorContext } from "./context";
import { haInchiostro } from "./foglio-vuoto";
import type { PanelReading } from "./types";

/// La lettera dei pulsanti delle dimensioni del testo, in pixel.
const SIZE_GLYPH_PX: readonly number[] = [12, 16, 22];

/// Un pulsante della barra, come lo legge il catalogo dei comandi.
export interface ToolbarCommand {
  readonly control: HTMLButtonElement;
  readonly label: () => string;
  readonly icon: string | null;
  readonly run: () => void;
}

/// Ciò che la barra e i pannelli dà agli altri pezzi dell'editor.
export interface ToolbarContext {
  root: HTMLDivElement;
  header: HTMLDivElement;
  toolbar: HTMLDivElement;
  surface: HTMLDivElement;
  live: HTMLDivElement;
  surfaceHint: HTMLSpanElement;
  showSurfaceHint: () => void;
  labelSurface: () => void;
  /// Riscrive i tasti che i pulsanti mostrano: col motore sono altri.
  syncKeyNames: () => void;
  button: (parent: HTMLElement, className: string, label: () => string, iconName: string | null, run: () => void) => HTMLButtonElement;
  /// I pulsanti della barra e della colonna, per il catalogo dei comandi.
  toolbarCommands: ToolbarCommand[];
  showToolMode: (id: ToolId) => void;
  insertGroup: HTMLElement;
  imageButton: HTMLButtonElement;
  /// Il pozzo del colore dello strumento.
  colorWell: ColorWell;
  widthButtons: Array<{ readonly control: HTMLButtonElement; readonly bar: HTMLElement; readonly glyph: HTMLElement }>;
  showWidthLabels: () => void;
  /// La riga delle opzioni, che è la barra.
  optionsBar: OptionsBar;
  /// Le voci di sempre della riga delle opzioni (la fila del motore vi si aggiunge).
  toolbarGroups: OptionItem[];
  /// La barra in alto, ai due capi della riga delle opzioni.
  topStart: HTMLDivElement;
  topEnd: HTMLDivElement;
  menuButton: HTMLButtonElement;
  /// «Esporta», se chi monta l'editor sa esportare.
  exportButton: HTMLButtonElement | null;
  /// Le voci del menu del disegno (≡).
  drawMenuItems: () => MenuItem[];
  undoButton: HTMLButtonElement;
  redoButton: HTMLButtonElement;
  deleteButton: HTMLButtonElement;
  selectionButton: HTMLButtonElement;
  propertiesButton: HTMLButtonElement;
  layerGroup: HTMLElement;
  layersButton: HTMLButtonElement;
  /// Il menu dei livelli in cima alla scheda Livelli, come il menu del pannello Livelli di
  /// VectorCraft: nel Completo la riga delle opzioni non ha il pulsante dei livelli.
  layersMenuButton: HTMLButtonElement;
  layerText: HTMLSpanElement;
  layerStateText: HTMLSpanElement;
  tree: ObjectTree;
  historyShown: { readonly revision: number; readonly editable: boolean } | null;
  historyPanel: HistoryPanel;
  suggestions: Suggestions;
  audited: { readonly text: string; readonly problems: readonly Problem[] } | null;
  accessShown: {
    readonly problems: readonly Problem[];
    readonly items: readonly Item[];
    readonly selected: string | null;
    readonly editable: boolean;
  } | null;
  auditTimer: number | undefined;
  accessPanel: AccessPanel;
  panel: Properties;
  /// In cima al Design: le azioni rapide sulla scelta, o il foglio e i suoi colori.
  designTesta: DesignTestaHandle;
  /// Ciò che il pannello mostra: si ridisegna quando cambia il disegno, la
  /// selezione, la vista o il livello.
  panelShown: {
    readonly index: SceneIndex;
    readonly keys: string;
    readonly unit: LengthUnit;
    readonly editable: boolean;
    readonly grid: Grid;
    readonly features: ReadonlySet<Feature>;
    readonly ratio: unknown;
    readonly kept: unknown;
    readonly drawing: string;
    readonly recent: readonly string[];
    /// Ciò che il pannello ha letto dagli oggetti scelti, da riusare finché
    /// non cambia ciò da cui dipende (vedi `syncProperties`).
    readonly reading: PanelReading;
  } | null;
  /// Il lucchetto delle proporzioni, come l'ha lasciato chi l'ha toccato,
  /// per la selezione di chiavi `keys`.
  ratioLock: { readonly keys: string; readonly on: boolean } | null;
  zoomLevel: HTMLButtonElement;
  turnButton: HTMLButtonElement;
  pageButton: HTMLButtonElement;
  objectsButton: HTMLButtonElement;
  historyButton: HTMLButtonElement;
  accessButton: HTMLButtonElement;
  titleField: HTMLLabelElement;
  titleInput: HTMLInputElement;
}

/// Monta la barra e i pannelli.
/// I gruppi che sul foglio di un disegno stanno nella fila delle opzioni, non nella riga.
const NELLA_FILA: ReadonlySet<string> = new Set(["draw.colors", "draw.widths", "draw.pen.choose", "draw.eraser.mode"]);

export function installToolbar(ctx: EditorContext): void {
  const {
    life, folio, has, relabels, widthsNow, zoomText, turnText, options
  } = ctx;
  // --- DOM ----------------------------------------------------------------

  const root = document.createElement("div");
  ctx.root = root;
  root.className = "draw-editor";
  const header = document.createElement("div");
  ctx.header = header;
  // La testa è una barra in una fila del kit (`kit-bar`): il vassoio, i
  // foglietti (`kit-bar-group`) e i pulsanti (`kit-bar-button`). È lei la
  // barra degli strumenti, con un solo punto di Tab e le frecce del kit
  // (`input.ts`): il menu, Annulla e Ripeti, la riga delle opzioni con il
  // suo «…», i comandi del foglio di un PDF ed «Esporta».
  header.className = "draw-header kit-bar";
  header.setAttribute("role", "toolbar");
  header.setAttribute("aria-orientation", "horizontal");
  // La riga delle opzioni (B4): i gruppi della barra, e in «…» quelli che
  // non ci stanno, i meno importanti per primi. Sta dentro la testa, che è
  // la barra: la riga resta una fila e basta, senza un ruolo suo.
  const optionsBar = createOptionsBar({ label: t("draw.toolbar"), moreLabel: t("draw.chrome.options.more"), lifetime: life });
  ctx.optionsBar = optionsBar;
  const toolbar = optionsBar.element as HTMLDivElement;
  ctx.toolbar = toolbar;
  toolbar.classList.add("draw-toolbar");
  for (const name of ["role", "aria-orientation", "aria-label"]) toolbar.removeAttribute(name);
  const toolbarGroups: OptionItem[] = [];
  // Le voci della riga delle opzioni di sempre: la fila dello strumento del motore
  // (`chrome/fila-motore.ts`) si aggiunge a loro, e le ritrova quando si toglie.
  ctx.toolbarGroups = toolbarGroups;
  const surface = document.createElement("div");
  ctx.surface = surface;
  surface.className = "draw-surface";
  surface.tabIndex = 0;
  surface.setAttribute("role", "application");
  const live = document.createElement("div");
  ctx.live = live;
  live.className = "sr-only";
  live.setAttribute("role", "status");
  live.setAttribute("aria-live", "polite");
  // Che cosa fanno i tasti sul foglio, letto quando ci arriva il fuoco.
  const surfaceHint = document.createElement("span");
  ctx.surfaceHint = surfaceHint;
  surfaceHint.className = "sr-only";
  surfaceHint.id = identifier("draw-surface-hint");
  surface.setAttribute("aria-describedby", surfaceHint.id);
  /// Il suggerimento del foglio dice anche come si arriva ai comandi della
  /// selezione, quando il livello ne ha; sul foglio delle annotazioni, i
  /// tasti che solo lui ha.
  /// Col motore del Completo i tasti sono quelli di VectorCraft, e il suggerimento
  /// lo dice (anche come si esce dal foglio); si rilegge a ogni fuoco del foglio.
  const showSurfaceHint = (): void => {
    surfaceHint.textContent = t(
      folio !== undefined
        ? "draw.sheet.keys"
        : ctx.completoMotore?.()?.conMotore?.() === true
          ? "draw.surface.hint.completo"
          : BAR_FEATURES.some(has) ? "draw.surface.hint.arrange" : "draw.surface.hint",
    );
  };
  ctx.showSurfaceHint = showSurfaceHint;
  life.listen(surface, "focus", showSurfaceHint);
  /// Il nome del foglio; quello delle annotazioni dice la pagina e il
  /// documento.
  const labelSurface = (): void => surface.setAttribute("aria-label", folio === undefined ? t("draw.surface") : folio.label());
  ctx.labelSurface = labelSurface;
  relabels.push(() => {
    header.setAttribute("aria-label", t("draw.toolbar"));
    labelSurface();
    showSurfaceHint();
  });

  // Sul foglio di un disegno (non sul foglio di un PDF, non in una scheda) il colore,
  // gli spessori, la penna e la gomma stanno nella fila delle opzioni dello strumento
  // (`chrome/fila-opzioni.ts`, T11): la riga in alto non li ha. Il colore e gli
  // spessori di sempre si fanno lo stesso (li sincronizzano `controls.ts` e la
  // tastiera), ma restano fuori dal documento; la penna e la gomma le prende la fila.
  // `ctx.compact` non è mai impostato: la scheda di una nota passa `options.compact`.
  const nellaFila = folio === undefined && ctx.options.compact !== true;
  /// Un gruppo della riga delle opzioni, con la sua priorità: un involucro
  /// lo porta, così la riga mostra e nasconde l'involucro e il gruppo resta
  /// del livello. `into` lo mette altrove, fuori dalla testa: lì non è un
  /// foglietto del vassoio.
  const group = (label: DrawKey, radio: boolean, priority = 0, into?: HTMLElement): HTMLElement => {
    const element = document.createElement("div");
    element.className = into === undefined ? "draw-group kit-bar-group" : "draw-group";
    element.setAttribute("role", radio ? "radiogroup" : "group");
    relabels.push(() => element.setAttribute("aria-label", t(label)));
    if (into !== undefined) into.append(element);
    else if (!(nellaFila && NELLA_FILA.has(label))) wrap(label, element, priority);
    return element;
  };
  const wrap = (id: string, element: HTMLElement, priority: number): void => {
    const holder = document.createElement("div");
    holder.className = "draw-options-item";
    holder.append(element);
    toolbarGroups.push({ id, element: holder, priority });
  };

  const button = (parent: HTMLElement, className: string, label: () => string, iconName: string | null, run: () => void): HTMLButtonElement => {
    const control = document.createElement("button");
    control.type = "button";
    control.className = className;
    control.tabIndex = -1;
    if (iconName !== null) {
      const svg = iconEl(iconName);
      if (svg !== null) control.append(svg);
    }
    relabels.push(() => {
      const text = label();
      control.setAttribute("aria-label", text);
      control.title = text;
    });
    life.listen(control, "click", () => run());
    parent.append(control);
    ctx.toolbarCommands.push({ control, label, icon: iconName, run });
    return control;
  };
  ctx.toolbarCommands = [];
  ctx.button = button;

  // Gli strumenti stanno nella colonna (`chrome/rail.ts`), che si monta
  // qui: il pulsante di uno strumento che cambia modo (la stella, la
  // Curvatura) si rifà da sé alla prossima sincronia.
  installRail(ctx);
  ctx.showToolMode = () => ctx.syncRail(ctx.editable());

  // Le immagini del vault, dal livello Standard e se chi monta l'editor le
  // sa scegliere: un pulsante accanto agli strumenti, che apre la scelta.
  // Stanno in fondo alla colonna degli strumenti.
  const insertGroup = group("draw.insert", false, 0, ctx.railColumn);
  ctx.insertGroup = insertGroup;
  const imageButton = button(insertGroup, "draw-button", () => t("draw.image.vault"), "draw-image", () => void ctx.vaultImage());
  ctx.imageButton = imageButton;
  imageButton.setAttribute("aria-haspopup", "dialog");

  // Il colore (§17): un pozzo col colore e il suo nome, che apre il
  // selettore del kit. Gli otto colori di Okabe–Ito sono i «Consigliati», in
  // cima, col nome; poi i colori del documento e i recenti. Un colore
  // qualunque, dal quadrato o dal codice, dalla funzione «Colori».
  const colorGroup = group("draw.colors", false, 3);
  /// Il nome di un colore: quello della tavolozza, del campione del
  /// documento, o il codice.
  const colorName = (color: string): string => {
    const swatch = swatchOf(color);
    if (swatch !== null) return t(swatch.label);
    const model = ctx.engine.model;
    const named = model === null ? undefined : documentSwatches(model).find((each) => each.color === color.toLowerCase());
    return named?.name || color.toLowerCase();
  };
  const colorChoices = (colors: readonly string[]): ColorChoice[] => colors.map((color) => ({ color, name: colorName(color) }));
  const well = colorWell({
    label: t("draw.colors"),
    mixedText: t("draw.chrome.mixed"),
    text: drawPickerText(),
    value: DEFAULT_COLOR,
    nameOf: colorName,
    lifetime: life,
    now: () => {
      const model = ctx.engine.model;
      const free = has("colors");
      return {
        recommended: PALETTE.map((swatch) => ({ color: swatch.color, name: t(swatch.label) })),
        documentColors: !free || model === null ? [] : documentSwatches(model).map((each) => ({ color: each.color, name: each.name || each.color })),
        recent: free ? colorChoices(ctx.recentColors.filter((color) => swatchOf(color) === null)) : [],
        free,
      };
    },
    onChange: (color) => {
      if (!ctx.editable()) return;
      // Il colore, scritto: un campione del documento si sceglie dal suo
      // pannello, che lo lega.
      const code = customColor(color);
      if (code === null) return;
      ctx.setColor(code);
      ctx.announce(t("draw.announce.color", { color: colorName(code) }));
      // Con la Penna o l'Evidenziatore, i tratti scelti prendono il colore (P10).
      if (ctx.tool === "pen" || ctx.tool === "highlighter") ctx.repenSelection({ color: code });
    },
  });
  ctx.colorWell = well;
  well.button.classList.add("draw-color-well");
  colorGroup.append(well.element);
  relabels.push(() => well.relabel({ label: t("draw.colors"), mixedText: t("draw.chrome.mixed"), text: drawPickerText() }));

  // Gli spessori, per posizione: Sottile, Medio, Spesso valgono per la penna
  // e le forme quelli della tavolozza, per l'evidenziatore i suoi. Per il
  // testo sono le dimensioni, Piccolo, Medio e Grande, con una lettera al
  // posto della barra.
  const widthButtons: Array<{ readonly control: HTMLButtonElement; readonly bar: HTMLElement; readonly glyph: HTMLElement }> = [];
  ctx.widthButtons = widthButtons;
  const widthGroup = group("draw.widths", true, 3);
  WIDTHS.forEach((_, at) => {
    const control = button(widthGroup, "draw-button draw-width", () => t(widthsNow()[at]!.label), null, () => ctx.setWidth(widthsNow()[at]!.value));
    control.setAttribute("role", "radio");
    const bar = document.createElement("span");
    bar.className = "draw-width-bar";
    const glyph = document.createElement("span");
    glyph.className = "draw-size-glyph";
    glyph.setAttribute("aria-hidden", "true");
    glyph.textContent = "A";
    glyph.style.setProperty("--draw-size", `${SIZE_GLYPH_PX[at]}px`);
    control.append(bar, glyph);
    widthButtons.push({ control, bar, glyph });
  });
  /// Il nome del gruppo e dei pulsanti: spessori, o dimensioni del testo.
  const showWidthLabels = (): void => {
    const label = t("draw.widths");
    if (widthGroup.getAttribute("aria-label") !== label) widthGroup.setAttribute("aria-label", label);
    const widths = widthsNow();
    widthButtons.forEach(({ control }, at) => {
      const text = t(widths[at]!.label);
      if (control.getAttribute("aria-label") === text) return;
      control.setAttribute("aria-label", text);
      control.title = text;
    });
  };
  ctx.showWidthLabels = showWidthLabels;
  relabels.push(showWidthLabels);

  // La penna della Penna e il modo della Gomma (P3, P8).
  const penGroup = group("draw.pen.choose", false, 3);
  const eraserGroup = group("draw.eraser.mode", true, 3);
  installPenOptions(ctx, penGroup, eraserGroup);
  if (nellaFila) ctx.penOptionGroups = { pen: penGroup, eraser: eraserGroup };

  // La barra in alto (B4): a sinistra il menu del disegno, Annulla e
  // Ripeti; a destra «Esporta». Sono fuori dalla riga delle opzioni, in un
  // foglietto ciascuno, e stanno nello stesso giro di frecce della testa.
  const topStart = document.createElement("div");
  topStart.className = "draw-group draw-top kit-bar-group";
  ctx.topStart = topStart;
  const topEnd = document.createElement("div");
  topEnd.className = "draw-group draw-top kit-bar-group";
  ctx.topEnd = topEnd;
  // Il menu ≡ (`apriMenuDisegno`): lo stesso della barra fluttuante.
  const abriMenu = (): void => apriMenuDisegno(ctx, menuButton);
  const menuButton = button(topStart, "draw-button", () => t("draw.chrome.menu"), "draw-menu", abriMenu);
  ctx.menuButton = menuButton;
  menuButton.setAttribute("aria-haspopup", "menu");
  menuButton.setAttribute("aria-expanded", "false");
  const undoButton = button(topStart, "draw-button", () => t("draw.undo"), "draw-undo", () => ctx.undo());
  ctx.undoButton = undoButton;
  undoButton.setAttribute("aria-keyshortcuts", "Control+Z");
  const redoButton = button(topStart, "draw-button", () => t("draw.redo"), "draw-redo", () => ctx.redo());
  ctx.redoButton = redoButton;
  redoButton.setAttribute("aria-keyshortcuts", "Control+Shift+Z Control+Y");
  const onExport = options.onExport;
  const exportButton =
    onExport === undefined ? null : button(topEnd, "draw-button draw-export", () => t("draw.chrome.export"), "draw-export", () => onExport());
  ctx.exportButton = exportButton;
  if (exportButton !== null) {
    const text = document.createElement("span");
    text.className = "draw-export-text";
    text.setAttribute("aria-hidden", "true");
    exportButton.append(text);
    relabels.push(() => (text.textContent = t("draw.chrome.export")));
  }

  const editGroup = group("draw.edit", false, 2);
  const deleteButton = button(editGroup, "draw-button", () => t("draw.delete"), "trash", () => ctx.deleteSelection());
  ctx.deleteButton = deleteButton;
  deleteButton.setAttribute("aria-keyshortcuts", "Delete");
  // La selezione avanzata, dal livello Standard: un menu, lo stesso del tasto
  // destro sul foglio.
  const selectionButton = button(editGroup, "draw-button", () => t("draw.selection.menu"), "draw-selection", () => ctx.openMenu(selectionButton, ctx.selectionItems()));
  ctx.selectionButton = selectionButton;
  selectionButton.id = identifier("draw-selection-button");
  selectionButton.setAttribute("aria-haspopup", "menu");
  selectionButton.setAttribute("aria-expanded", "false");
  // «Proprietà» apre e chiude il pannello, dal livello che lo offre; senza,
  // apre la finestra.
  const propertiesButton = button(editGroup, "draw-button", () => t("draw.properties"), "properties", () => {
    if (has("properties")) ctx.showPanel(ctx.toggles(panel.element));
    else void ctx.properties();
  });
  ctx.propertiesButton = propertiesButton;
  propertiesButton.setAttribute("aria-keyshortcuts", "Enter");

  // I livelli, dal livello Standard: il pulsante dice dove si disegna e apre
  // il menu che li sceglie e li cambia.
  const layerGroup = group("draw.layers", false, 1);
  ctx.layerGroup = layerGroup;
  const layersButton = button(layerGroup, "draw-button draw-layer-button", () => ctx.layersLabel(), "draw-layers", () => ctx.openMenu(layersButton, ctx.layerItems()));
  ctx.layersButton = layersButton;
  layersButton.setAttribute("aria-haspopup", "menu");
  layersButton.setAttribute("aria-expanded", "false");
  const layerText = document.createElement("span");
  ctx.layerText = layerText;
  layerText.className = "draw-layer-name";
  const layerStateText = document.createElement("span");
  ctx.layerStateText = layerStateText;
  layerStateText.className = "draw-layer-state";
  layersButton.append(layerText, layerStateText);

  // L'albero degli oggetti, chiuso finché qualcuno non lo apre.
  const tree = createObjectTree(life, {
    onSelect(keys) {
      ctx.cancelGesture();
      ctx.select(keys);
      // Le chiavi di prima, se il ritaglio le ha cambiate, non valgono più.
      const unit = keys.length === 1 && ctx.selection.length === 1 ? ctx.currentIndex().get(ctx.selection[0]!) : null;
      if (unit !== null) ctx.frameBounds(unit.bounds);
    },
    onActivate: () => void ctx.properties(),
    onCurrent: (key) => ctx.chooseLayerKey(key),
    onDelete: () => ctx.deleteSelection(),
    onLeave: () => surface.focus({ preventScroll: true }),
    onToggle: (key, what) => ctx.toggleRow(key, what === "lock" ? "locked" : "hidden"),
    canRename: (key) => ctx.canRename(key),
    onRename: (key, name) => ctx.renameRow(key, name),
    onNameLost: (name) => ctx.announce(t("draw.objects.rename.lost", { name })),
    canMove: (keys, drop) => {
      const plan = ctx.placing(keys, drop);
      return plan !== null && typeof plan !== "string";
    },
    onMove: (keys, drop) => ctx.moveRows(keys, drop),
    hasInk: () => haInchiostro(ctx.engine.model),
    onEdge: (key, front) => ctx.announce(t(ctx.outlineNow().byKey.get(key)?.item.role === "layer" ? (front ? "draw.layer.edge.top" : "draw.layer.edge.bottom") : front ? "draw.move.edge.front" : "draw.move.edge.back")),
  });
  ctx.tree = tree;
  tree.element.hidden = true;
  const layersMenuButton = button(tree.header, "draw-button draw-objects-menu", () => t("draw.livelli.menu"), "draw-more", () => ctx.openMenu(layersMenuButton, ctx.layerItems()));
  ctx.layersMenuButton = layersMenuButton;
  layersMenuButton.tabIndex = 0;
  layersMenuButton.hidden = true;
  layersMenuButton.setAttribute("aria-haspopup", "menu");
  layersMenuButton.setAttribute("aria-expanded", "false");
  relabels.push(() => tree.relabel());

  // La cronologia, dal livello Standard: i passi del disegno, per tornare a
  // uno qualsiasi in un colpo, e i segni. Ciò che mostra: la revisione della
  // pila e se si poteva cambiare.
  ctx.historyShown = null;
  const historyPanel = createHistoryPanel(life, {
    onGo: (at, mark) => ctx.goToPoint(at, mark),
    onMark: () => ctx.markHere(),
    onRename: (id, name) => ctx.renameMark(id, name),
    onUnmark: (id) => ctx.unmark(id),
    onLeave: () => surface.focus({ preventScroll: true }),
  });
  ctx.historyPanel = historyPanel;
  historyPanel.element.hidden = true;
  relabels.push(() => {
    historyPanel.relabel();
    ctx.historyShown = null;
    ctx.syncHistory();
  });

  // I suggerimenti brevi, sotto il foglio: uno alla volta, ognuno una volta
  // sola, dopo un gesto che somiglia a quello che dicono.
  const suggestions = createSuggestions(life, {
    text: (id) => suggestionText(id),
    onSeen: (seen) => options.onSuggestedChange?.(seen),
    onSwitch: (on) => options.onSuggestionsSwitch?.(on),
    onClose: () => surface.focus({ preventScroll: true }),
  });
  ctx.suggestions = suggestions;
  suggestions.remember(options.suggestions ?? null);
  relabels.push(() => suggestions.relabel());

  /// Il testo di un suggerimento: quello delle due dita dice anche i tocchi,
  /// dove annullano e ripetono.
  const suggestionText = (id: SuggestionId): string => {
    switch (id) {
      case "two-fingers":
        return t(has("gestures") && ctx.grid.taps ? "draw.suggestion.two_fingers.taps" : "draw.suggestion.two_fingers");
      case "hold-shape":
        return t("draw.suggestion.hold_shape");
    }
  };

  // La verifica dell'accessibilità, dal livello Standard: i problemi del
  // disegno con le loro correzioni, e l'ordine di lettura. Il disegno si
  // rilegge soltanto col pannello aperto. Ciò che ha trovato nel testo
  // `text`, e ciò che il pannello mostra.
  ctx.audited = null;
  ctx.accessShown = null;
  life.add(() => clearTimeout(ctx.auditTimer));
  const accessPanel = createAccessPanel(life, {
    onGo: (key) => ctx.goToObject(key),
    onFix: (problem) => ctx.fixProblem(problem),
    onDescribe: (key, text) => ctx.describeImage(key, text),
    onDescribeLost: (text, readOnly) => ctx.announceToo(t(readOnly ? "draw.describe.lost" : "draw.access.describe.lost", { text })),
    onDecorative: (key) => ctx.decorateImage(key),
    onMove: (key, later, confirmed) => ctx.moveInReading(key, later, confirmed),
    onLeave: () => surface.focus({ preventScroll: true }),
  });
  ctx.accessPanel = accessPanel;
  accessPanel.element.hidden = true;
  relabels.push(() => {
    ctx.accessNames.clear();
    ctx.accessShown = null;
    accessPanel.relabel();
    ctx.syncAccess();
  });

  // Le proprietà della selezione, o del disegno, dal livello Standard: un
  // pannello accanto al foglio, che si apre da sé se c'è posto.
  const panel = createProperties(life, {
    closed: ctx.grid.closed as readonly SectionId[],
    onChange: (id, value) => ctx.changeField(id, value),
    onAction: (id) => ctx.runAction(id),
    onExportSelection: () => options.onExport?.({ what: "selection" }),
    onSection: (id, open) => {
      const closed = ctx.grid.closed.filter((each) => each !== id);
      ctx.changeGrid({ ...ctx.grid, closed: open ? closed : [...closed, id] });
    },
    announce: (text) => ctx.announce(text),
    onLeave: () => surface.focus({ preventScroll: true }),
  });
  ctx.panel = panel;
  panel.element.hidden = true;
  ctx.designTesta = createDesignTesta(ctx, life);
  ctx.panelShown = null;
  ctx.ratioLock = null;
  relabels.push(() => {
    panel.relabel();
    ctx.designTesta.relabel();
    ctx.panelShown = null;
    ctx.syncProperties();
  });

  const viewGroup = group("draw.view", false);
  button(viewGroup, "draw-button", () => t("draw.zoom_out"), "draw-zoom-out", () => ctx.zoomBy(1 / ZOOM_STEP));
  // Il nome contiene la percentuale che si vede (WCAG 2.5.3): chi la dice a
  // voce trova il pulsante.
  const zoomLevel = button(viewGroup, "draw-button draw-zoom-level", () => t("draw.zoom_reset", { zoom: zoomText() }), null, () => ctx.zoomBy(1 / ctx.camera.scale));
  ctx.zoomLevel = zoomLevel;
  button(viewGroup, "draw-button", () => t("draw.zoom_in"), "draw-zoom-in", () => ctx.zoomBy(ZOOM_STEP));
  const fitButton = button(viewGroup, "draw-button", () => t("draw.fit"), "draw-fit", () => ctx.fit());
  // Sul foglio girato, il suo angolo: un clic lo raddrizza. Il nome contiene
  // l'angolo che si vede, come quello dello zoom.
  const turnButton = button(viewGroup, "draw-button draw-zoom-level", () => t("draw.turn.button", { angle: turnText(ctx.camera.angle) }), null, () => ctx.turnView(0));
  ctx.turnButton = turnButton;
  turnButton.dataset.turn = "";
  turnButton.hidden = true;
  // La griglia e la pagina, dal livello Standard: un menu.
  const pageButton = button(viewGroup, "draw-button", () => t("draw.page_grid"), "draw-page-grid", () => ctx.openMenu(pageButton, ctx.pageItems()));
  ctx.pageButton = pageButton;
  pageButton.setAttribute("aria-haspopup", "menu");
  pageButton.setAttribute("aria-expanded", "false");
  const objectsButton = button(viewGroup, "draw-button", () => t("draw.objects"), "outline", () => ctx.showObjects(ctx.toggles(tree.element)));
  ctx.objectsButton = objectsButton;
  objectsButton.setAttribute("aria-expanded", "false");
  objectsButton.setAttribute("aria-controls", tree.element.id);
  const historyButton = button(viewGroup, "draw-button", () => t("draw.history"), "draw-history", () => ctx.showHistory(ctx.toggles(historyPanel.element)));
  ctx.historyButton = historyButton;
  historyButton.setAttribute("aria-expanded", "false");
  historyButton.setAttribute("aria-controls", historyPanel.element.id);
  const accessButton = button(viewGroup, "draw-button", () => t("draw.access"), "draw-access", () => ctx.showAccess(ctx.toggles(accessPanel.element)));
  ctx.accessButton = accessButton;
  accessButton.setAttribute("aria-expanded", "false");
  accessButton.setAttribute("aria-controls", accessPanel.element.id);
  const keysButton = button(viewGroup, "draw-button", () => t("draw.keys"), "keyboard", () => void ctx.keys());
  keysButton.setAttribute("aria-haspopup", "dialog");
  /// I tasti dei pulsanti: quelli che valgono adesso, col motore o senza.
  ctx.syncKeyNames = () => {
    const image = tastoCheVale(ctx, IMAGE_BINDING);
    imageButton.title = image === null ? t("draw.image.vault") : `${t("draw.image.vault")} (${image.scritta})`;
    ariaTasto(ctx, imageButton, IMAGE_BINDING);
    ariaTasto(ctx, fitButton, "Shift-1");
    ariaTasto(ctx, turnButton, "5");
    ariaTasto(ctx, keysButton, "?");
  };
  relabels.push(() => ctx.syncKeyNames());

  const titleField = document.createElement("label");
  ctx.titleField = titleField;
  titleField.className = "draw-title";
  const titleText = document.createElement("span");
  titleText.className = "draw-title-label";
  const titleInput = document.createElement("input");
  ctx.titleInput = titleInput;
  titleInput.type = "text";
  titleInput.className = "draw-title-input";
  titleInput.autocomplete = "off";
  titleInput.spellcheck = true;
  titleField.append(titleText, titleInput);
  optionsBar.setItems(toolbarGroups);
  // I pulsanti della testa sono quelli del kit: i suoi, quelli della penna e
  // della gomma (`chrome/pen-options.ts`) e quelli del foglio di un PDF, che
  // arriva con i suoi comandi in un foglietto. Il pozzo del colore resta il
  // pozzo del kit; la colonna e la barra della selezione hanno la loro pelle.
  const folioControls = folio?.controls ?? null;
  folioControls?.classList.add("kit-bar-group");
  for (const holder of [topStart, topEnd, toolbar, folioControls]) {
    for (const control of holder?.querySelectorAll<HTMLButtonElement>("button.draw-button") ?? []) control.classList.add("kit-bar-button");
  }
  /// Il sottomenu «Vista» del menu «Disegno»: inquadrare e come si vede.
  const viewItems = (): MenuItem[] => {
    const none = ctx.selection.length === 0;
    return [
      { label: t("draw.fit"), ...suggerimento(ctx, "Shift-1"), run: () => ctx.fit() },
      { label: t("draw.fit.selection"), ...suggerimento(ctx, "Shift-2"), disabled: none, ...(none ? { description: t("draw.selection.empty") } : {}), run: () => ctx.fitSelection() },
      { label: t("draw.keys.actual"), ...suggerimento(ctx, "Mod-0"), run: () => ctx.zoomBy(1 / ctx.camera.scale) },
      { label: t("draw.outlines"), separator: true, choice: "checkbox", checked: ctx.outline, ...suggerimento(ctx, "Mod-y"), run: () => ctx.setOutline(!ctx.outline) },
      { label: t("draw.navigator"), choice: "checkbox", checked: ctx.navigator, run: () => ctx.setNavigator(!ctx.navigator) },
      { label: t("draw.bare"), choice: "checkbox", checked: ctx.bare, ...suggerimento(ctx, "Mod-."), run: () => ctx.setBare(!ctx.bare) },
      { label: t("draw.ruler"), separator: true, choice: "checkbox", checked: ctx.ruler !== null, run: () => ctx.setRuler(ctx.ruler === null) },
      ...(ctx.ruler === null
        ? []
        : [
            { label: t("draw.ruler.turn"), run: () => ctx.stepRuler(1) },
            { label: t("draw.ruler.level"), disabled: ctx.ruler.angle === -ctx.camera.angle, run: () => ctx.stepRuler(0) },
          ]),
      ...REPLAY_SPEEDS.map((speed, at): MenuItem => ({ label: t("draw.replay", { speed: String(speed) }), ...(at === 0 ? { separator: true } : {}), run: () => ctx.replay(speed) })),
    ];
  };
  ctx.drawMenuItems = (): MenuItem[] => {
    const editable = ctx.editable();
    const items: MenuItem[] = [];
    if (ctx.insertsImages(ctx.features)) items.push({ label: t("draw.image.vault"), icon: "draw-image", ...suggerimento(ctx, IMAGE_BINDING), disabled: !editable, run: () => void ctx.vaultImage() });
    if (onExport !== undefined) items.push({ label: t("draw.chrome.export.dialog"), icon: "draw-export", run: () => onExport() });
    if (has("selection")) items.push({ label: t("draw.selection.menu"), icon: "draw-selection", separator: true, submenu: true, items: ctx.selectionItems() });
    if (!pageButton.hidden) items.push({ label: t("draw.page_grid"), icon: "draw-page-grid", submenu: true, items: ctx.pageItems() });
    items.push({ label: t("draw.view"), submenu: true, items: viewItems() });
    items.push(...ctx.workspaceItems());
    items.push({ label: t("draw.chrome.title"), separator: true, run: () => {
      if (has("properties")) ctx.showPanel(true, false);
      titleInput.focus();
      titleInput.select();
    } });
    items.push({ label: t("draw.commands.open"), ...suggerimento(ctx, "Mod-/"), run: () => ctx.searchCommands() });
    items.push({ label: t("draw.keys"), icon: "keyboard", ...suggerimento(ctx, "?"), run: () => void ctx.keys() });
    return items;
  };
  relabels.push(() => {
    titleText.textContent = t(folio === undefined ? "draw.title" : "draw.sheet.title");
    titleInput.placeholder = t(folio === undefined ? "draw.title.placeholder" : "draw.sheet.title.placeholder");
  });
}
