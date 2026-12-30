// L'editor del disegno: la barra accanto alla selezione, il livello corrente e
// lo stato dei controlli. Un pezzo di createDrawEditor (`../editor.ts`): lavora
// sul contesto che i pezzi condividono.

import { DURATION, animate } from "../../../../moto";
import { keyOf } from "../../describe";
import { rivediAvviso } from "../../motore/livello-gesto";
import { elementChildren } from "../../scene/model";
import { t } from "../../strings";
import { HANDLE_REACH_PX, LABEL_ROOM_PX } from "../../painter/overlay";
import { holdsLinks, isGroup, isLink, linkTarget, nodeOf } from "../arrange";
import { barSpot, type ScreenBox } from "../bar";
import { typedOpacity } from "../fields";
import { opacityOf } from "../look";
import { FRAME_PX } from "../frame";
import { screenBox } from "../../view";
import type { LayerInfo } from "../hit";
import { inLayer, rootLayers } from "../layers";
import { ARRANGE_SHOWN, BAR_FEATURES } from "./constants";
import type { EditorContext } from "./context";
import { adottaLivello, livelloDi, scelto } from "./follow-layer";
import { layerState, layerTitle, union } from "./helpers";
import { statoFoglioVuoto } from "./foglio-vuoto";
import { composingKey } from "../../../../kit/ime";

/// I caratteri di un nome XML dopo il primo: dove uno di loro segue `#id`,
/// il testo cita un altro id.
/// Quanto lavora al più ogni fetta che scalda l'indice per l'albero, in
/// millisecondi: sul runner della CI, lento il doppio, ne fa 16, e con le voci
/// nello stesso compito l'ultima resta sotto i 50 di un compito lungo.
const TREE_SLICE_MS = 8;

const NAME_CHAR = /[\p{L}\p{M}\p{N}_.:-]/u;

/// Vero se `text` cita l'id `id`: un `url(#id)`, un `href="#id"`, un
/// selettore `#id` di un foglio di stile.
function cites(text: string, id: string): boolean {
  const needle = `#${id}`;
  for (let at = text.indexOf(needle); at >= 0; at = text.indexOf(needle, at + 1)) {
    const next = String.fromCodePoint(text.codePointAt(at + needle.length) ?? 0x20);
    if (!NAME_CHAR.test(next)) return true;
  }
  return false;
}

/// Ciò che la barra accanto alla selezione, il livello corrente e lo stato dei controlli dà agli altri pezzi dell'editor.
export interface ControlsContext {
  oneRound: <T>(run: () => T) => T;
  placeBar: () => void;
  cited: (id: string) => boolean;
  currentLayer: () => LayerInfo | null;
  choose: (layer: LayerInfo) => void;
  followSelection: () => void;
  layersLabel: () => string;
  syncLayers: () => void;
  rootText: (role: "title" | "desc") => string;
  currentTitle: () => string;
  syncControls: () => void;
  /// Esegue `run` con i pannelli accanto al foglio (oggetti, proprietà,
  /// accessibilità, descrizioni, schede dell'ispettore) rimandati a dopo il
  /// fotogramma: la pressione che sceglie un oggetto dipinge prima la scelta.
  panelsAfterPaint: <T>(run: () => T) => T;
  /// L'albero degli oggetti e le proprietà portati alla selezione: subito,
  /// o dopo il fotogramma dentro `panelsAfterPaint`.
  syncSelectionPanels: () => void;
  /// Al rilascio: i pannelli rimandati dalla pressione, se aspettano ancora,
  /// si aggiornano subito, così dopo il gesto mostrano già la scelta.
  flushPanels: () => void;
  /// Mostra il pulsante delle immagini del vault nella colonna: non col motore del
  /// Completo, dove come in VectorCraft l'immagine si mette da File › Inserisci.
  syncInsert: () => void;
  /// La barra della selezione: i comandi che servono, i nomi e i tasti.
  syncArrange: () => void;
  refresh: () => void;
}

/// Monta la barra accanto alla selezione, il livello corrente e lo stato dei controlli.
export function installControls(ctx: EditorContext): void {
  const {
    life, has, relabels, drawingFonts, style, widthsNow, root, surface, insertGroup, imageButton,
    widthButtons, showWidthLabels, undoButton, redoButton, deleteButton, selectionButton,
    propertiesButton, layerGroup, layersButton, layerText, layerStateText, historyPanel, accessPanel, panel, pageButton, historyButton, accessButton, titleInput, arrangeBar, nameArrange,
    arrangeButtons, arrangeMore, duplicateButton, groupButton, ungroupButton, linkButton, openLinkButton, unlinkButton, orderButton,
    intoButton, alignButton, shapeButton, opacityField, opacityInput, linkLayer, painter, builder, paintSource, chosenSheet, editable, isolatedNode, isolationChain, currentLayers, announce, showPage,
    readFirst, showGrid, viewArea, selectedUnits, inOrder, frameNow, showHandles, outlineNow,
    syncTree, showHistory, syncHistory, showAccess, syncAccess, syncDescriptions, showPanel, syncProperties, changeField, options
  } = ctx;
  // --- La barra accanto alla selezione ---------------------------------------

  /// Le misure della barra della selezione, finché non cambiano i suoi
  /// pulsanti o la lingua: leggerle costa un layout.
  let barSize: { readonly signature: string; readonly w: number; readonly h: number } | null = null;
  relabels.push(() => {
    barSize = null;
  });

  /// Il riquadro sullo schermo della selezione con la cornice e le maniglie,
  /// che la barra non copre.
  const selectionBox = (): ScreenBox | null => {
    let band = ctx.selectionBand;
    const view = frameNow();
    if (view !== null) for (const { at } of view.spots) band = union(band, { min: at, max: at });
    if (band === null) return null;
    const box = screenBox(ctx.camera, band);
    const pad = FRAME_PX + HANDLE_REACH_PX;
    // Sotto la cornice ferma ci sono le sue misure: la barra va più in giù.
    const below = view !== null && ctx.current === null ? LABEL_ROOM_PX : 0;
    return {
      x: box.min[0] - pad,
      y: box.min[1] - pad,
      w: box.max[0] - box.min[0] + 2 * pad,
      h: box.max[1] - box.min[1] + 2 * pad + below,
    };
  };

  /// Quanti giri di `holdingBar` sono aperti, e se la barra è stata chiesta
  /// mentre duravano.
  let barHeld = 0;
  let barDue = false;

  /// Esegue `run` mettendo la barra a posto una volta sola, alla fine: chi
  /// la chiede prima, con la selezione e le cornici a metà strada, la
  /// metterebbe dove non resta.
  const holdingBar = <T,>(run: () => T): T => {
    barHeld++;
    try {
      return run();
    } finally {
      if (--barHeld === 0 && barDue) {
        barDue = false;
        placeBar();
      }
    }
  };

  /// Un giro solo per `run`: la misura del foglio si legge una volta prima di
  /// scrivere, e la barra si mette una volta a cose fatte (con la misura già
  /// letta, perciò il giro della misura è quello di fuori). È ciò che serve a
  /// un passo che cambia scelta, cornici e controlli insieme.
  const oneRound = <T,>(run: () => T): T => readFirst(() => holdingBar(run));
  ctx.oneRound = oneRound;

  /// La barra della selezione accanto alla selezione, se chi disegna la
  /// vuole lì (`bar.ts`): sotto la cornice, o sopra se sotto non c'è posto.
  /// Durante un gesto o uno zoom non si vede, perché non copra ciò che si
  /// muove.
  function placeBar(): void {
    if (barHeld > 0) {
      barDue = true;
      return;
    }
    const beside = ctx.grid.bar && !arrangeBar.hidden;
    arrangeBar.toggleAttribute("data-beside", beside);
    arrangeBar.toggleAttribute("data-gesture", beside && (ctx.current !== null || ctx.pressed !== null || ctx.zooming));
    if (!beside) {
      arrangeBar.style.removeProperty("transform");
      ctx.barretta?.sync(selectionBox(), viewArea());
      return;
    }
    const signature = [...arrangeButtons, opacityField].map((control) => (control.hidden || control.hasAttribute("data-more") ? "0" : "1")).join("");
    if (barSize === null || barSize.signature !== signature || barSize.w === 0) {
      barSize = { signature, w: arrangeBar.offsetWidth, h: arrangeBar.offsetHeight };
    }
    const spot = barSpot(selectionBox(), barSize, viewArea());
    arrangeBar.style.transform = `translate(${spot.x}px, ${spot.y}px)`;
    ctx.barretta?.sync(selectionBox(), viewArea());
  }
  ctx.placeBar = placeBar;

  /// Vero se una parte estranea del disegno cita `id`: cambiarlo romperebbe
  /// il riferimento. Le parti che FubDraw scrive non citano niente.
  const cited = (id: string): boolean => {
    const model = ctx.engine.model;
    if (model === null) return false;
    if (cites(model.root.head, id)) return true;
    const text = ctx.engine.text;
    return ctx.engine.scene().some((item) => item.kind === "foreign" && cites(text.slice(item.utf16[0], item.utf16[1]), id));
  };
  ctx.cited = cited;

  // --- Il livello corrente ---------------------------------------------------

  /// Il livello in cui si disegna, quando l'interfaccia offre i livelli:
  /// quello scelto (`follow-layer.ts`); se nessuno l'ha scelto, o se se n'è
  /// andato o non si sa più quale sia (cancellato da un altro riquadro, dal
  /// testo, da un altro programma), il più alto che
  /// si vede e non è bloccato, o il più alto. `null` se il disegno non ha
  /// livelli.
  function currentLayer(): LayerInfo | null {
    const layers = rootLayers(currentLayers());
    const found = livelloDi(ctx, ctx.chosen);
    if (found !== null) return found;
    for (let i = layers.length - 1; i >= 0; i--) if (!layers[i]!.locked && !layers[i]!.hidden) return layers[i]!;
    return layers[layers.length - 1] ?? null;
  }
  ctx.currentLayer = currentLayer;

  /// `layer` diventa il livello corrente; per un sottolivello, il livello
  /// della radice che lo contiene.
  const choose = (chosen: LayerInfo): void => {
    const layer = chosen.path.length === 1 ? chosen : (rootLayers(currentLayers()).find((each) => each.path[0] === chosen.path[0]) ?? chosen);
    ctx.chosen = scelto(ctx, keyOf(layer));
    syncLayers();
  };
  ctx.choose = choose;

  /// Quando l'interfaccia offre i livelli, il livello corrente segue la
  /// selezione: diventa quello degli oggetti scelti, se stanno tutti in uno.
  function followSelection(): void {
    if (!has("layers") || ctx.selection.length === 0) return;
    const units = selectedUnits();
    const at = units[0]?.path[0];
    if (at === undefined || units.some((unit) => unit.path.length < 2 || unit.path[0] !== at)) return;
    const layer = rootLayers(currentLayers()).find((other) => other.path[0] === at);
    if (layer !== undefined) choose(layer);
  }
  ctx.followSelection = followSelection;

  /// Il nome del pulsante dei livelli: dove si disegna e, a parole, lo stato
  /// di quel livello.
  function layersLabel(): string {
    const layer = currentLayer();
    if (layer === null) return t("draw.layers.none");
    const label = t("draw.layers.current", { name: layerTitle(layer) });
    const state = layerState(layer);
    return state === "" ? label : `${label}, ${state}`;
  }
  ctx.layersLabel = layersLabel;

  /// Il pulsante dei livelli c'è quando l'interfaccia li offre, e mostra il
  /// nome del livello corrente e il suo stato; l'albero dice qual è.
  function syncLayers(): void {
    rivediAvviso(ctx);
    layerGroup.hidden = !has("layers");
    layersButton.disabled = !editable();
    ctx.layersMenuButton.hidden = !has("layers") || (ctx.livelliMotore?.() ?? null) === null;
    ctx.layersMenuButton.disabled = !editable();
    if (!layerGroup.hidden) {
      const layer = currentLayer();
      const name = layer === null ? t("draw.layers.none.short") : layerTitle(layer);
      const state = layer === null ? "" : layerState(layer);
      if (layerText.textContent !== name) layerText.textContent = name;
      if (layerStateText.textContent !== state) layerStateText.textContent = state;
      layerStateText.hidden = state === "";
      const label = layersLabel();
      if (layersButton.getAttribute("aria-label") !== label) {
        layersButton.setAttribute("aria-label", label);
        layersButton.title = label;
      }
    }
    // Dentro la pressione che sceglie, l'albero degli oggetti aspetta il fotogramma.
    if (panelsHeld > 0) panelsAfterFrame();
    else syncTree();
  }
  ctx.syncLayers = syncLayers;
  // Un altro editor sullo stesso disegno sceglie un altro livello: il
  // pulsante e l'albero lo mostrano anche qui.
  ctx.life.add(ctx.livello.ascolta(() => {
    if (!ctx.disposed) syncLayers();
  }));

  // --- Stato dei controlli --------------------------------------------------

  /// Il `title` o la `desc` del disegno: i figli della radice con quel ruolo.
  const rootText = (role: "title" | "desc"): string => {
    const model = ctx.engine.model;
    if (model === null) return "";
    for (const child of elementChildren(model.root)) {
      if (child.kind === "leaf" && child.details?.role === role) return child.details.text ?? "";
    }
    return "";
  };
  ctx.rootText = rootText;
  const currentTitle = (): string => rootText("title");
  ctx.currentTitle = currentTitle;



  // --- Il campo dell'opacità della barra --------------------------------------

  /// Mostra nel campo l'opacità `opacity` degli oggetti scelti.
  const showOpacity = (opacity: { readonly value: number | null }): void => {
    const percent = opacity.value === null ? null : Math.round(opacity.value * 100);
    const text = percent === null ? "" : String(percent);
    const keys = ctx.selection.join("\n");
    const focused = document.activeElement === opacityInput;
    const draft = focused && ctx.opacityShown !== null && ctx.opacityShown.keys === keys && opacityInput.value !== ctx.opacityShown.text;
    ctx.opacityShown = { percent, text, keys };
    opacityInput.placeholder = percent === null ? t("draw.properties.mixed") : "";
    if (percent === null) opacityInput.removeAttribute("aria-valuenow");
    else opacityInput.setAttribute("aria-valuenow", String(percent));
    opacityInput.setAttribute("aria-valuetext", percent === null ? t("draw.properties.mixed") : t("draw.opacity.value", { value: percent }));
    if (draft) return;
    opacityInput.value = text;
    if (focused) opacityInput.select();
  };

  /// Riporta il campo a ciò che mostra il disegno.
  const revertOpacity = (): void => {
    if (ctx.opacityShown === null) return;
    opacityInput.value = ctx.opacityShown.text;
    if (document.activeElement === opacityInput) opacityInput.select();
  };

  /// Dà `percent` all'opacità degli oggetti scelti, come il campo del
  /// pannello: un passo di annulla, «Opacità», che si unisce a quelli di
  /// seguito.
  const giveOpacity = (percent: number): void => {
    const failure = changeField("opacity", percent);
    if (failure !== null) announce(failure);
    revertOpacity();
  };

  /// L'opacità da cui parte un passo: il numero scritto nel campo, se c'è,
  /// o quella degli oggetti scelti. Un testo dice perché ciò che è scritto
  /// non si legge; `null` se gli oggetti hanno valori diversi e niente è
  /// scritto.
  const opacityBase = (): number | string | null => {
    const shown = ctx.opacityShown;
    if (shown === null) return null;
    if (opacityInput.value !== shown.text && opacityInput.value.trim() !== "") return typedOpacity(opacityInput.value, shown.percent);
    return shown.percent;
  };

  /// Cambia l'opacità di `delta` punti, fra 0 e 100.
  const stepOpacity = (delta: number): void => {
    const shown = ctx.opacityShown;
    const base = opacityBase();
    if (shown === null) return;
    if (typeof base === "string") {
      announce(base);
      revertOpacity();
      return;
    }
    if (base === null) {
      announce(t("draw.properties.problem.mixed"));
      return;
    }
    const value = Math.min(100, Math.max(0, base + delta));
    if (value === shown.percent) revertOpacity();
    else giveOpacity(value);
  };

  /// Scrive il numero che c'è nel campo, se è cambiato; se non si legge lo
  /// dice, e il campo torna a ciò che mostra il disegno.
  const commitOpacity = (): void => {
    const shown = ctx.opacityShown;
    if (shown === null || opacityField.hidden || arrangeBar.hidden || opacityInput.value === shown.text) return;
    const typed = typedOpacity(opacityInput.value, shown.percent);
    if (typeof typed === "string") {
      announce(typed);
      revertOpacity();
    } else if (typed === shown.percent) {
      revertOpacity();
    } else {
      giveOpacity(typed);
    }
  };

  const OPACITY_STEPS: ReadonlyMap<string, number> = new Map([["ArrowUp", 1], ["ArrowDown", -1], ["PageUp", 10], ["PageDown", -10]]);
  life.listen(opacityInput, "keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || composingKey(event) || ctx.opacityShown === null) return;
    const step = OPACITY_STEPS.get(event.key);
    if (event.key === "Enter") {
      commitOpacity();
    } else if (event.key === "Escape") {
      // Con un numero scritto, Esc lo toglie; poi torna al foglio, come in
      // ogni barra.
      if (opacityInput.value === ctx.opacityShown.text) return;
      revertOpacity();
    } else if (event.key === "Home" || event.key === "End") {
      const to = event.key === "Home" ? 0 : 100;
      if (to === ctx.opacityShown.percent) revertOpacity();
      else giveOpacity(to);
    } else if (step !== undefined) {
      stepOpacity(event.shiftKey && event.key.startsWith("Arrow") ? step * 10 : step);
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  });
  life.listen(opacityInput, "focus", () => opacityInput.select());
  life.listen(opacityInput, "focusout", () => commitOpacity());

  /// La barra della selezione: c'è con qualcosa di scelto e il disegno che
  /// si scrive, e non mentre si scrive un testo, se il livello ha un suo
  /// pulsante. Ha i pulsanti delle parti che il livello offre. Un pulsante che non serve si spegne; se aveva il fuoco, il fuoco
  /// passa a quello che prende il Tab, o al foglio quando la barra se ne va.
  const syncArrange = (): void => {
    const focused = arrangeBar.contains(document.activeElement);
    const units = BAR_FEATURES.some(has) && editable() && ctx.selection.length > 0 ? selectedUnits() : [];
    deleteButton.setAttribute("aria-keyshortcuts", "Delete");
    for (const control of [duplicateButton, groupButton, ungroupButton, orderButton, alignButton]) control.hidden = !has("arrange");
    groupButton.disabled = units.length < 2;
    ungroupButton.disabled = !units.some(isGroup);
    // Un collegamento non ne contiene un altro: attorno a uno che c'è non se
    // ne crea un secondo, ma quello scelto da solo si cambia.
    const single = units.length === 1 && isLink(units[0]!) ? units[0]! : null;
    ctx.shownLink = single === null ? null : { target: linkTarget(nodeOf(ctx.engine.model!, single)) };
    linkButton.hidden = !has("links") || options.links === undefined;
    // Cercare i collegamenti fra gli oggetti scelti costa: se il pulsante non
    // c'è, non serve sapere se si spegne.
    linkButton.disabled = !linkButton.hidden && ctx.shownLink === null && units.length > 0 && holdsLinks(ctx.engine.model!, units);
    openLinkButton.hidden = options.links === undefined || (ctx.shownLink?.target ?? null) === null;
    // I nomi seguono il collegamento scelto, e i tasti il motore che arriva o si spegne.
    for (const command of ctx.barCommands) nameArrange(command.control, command.label(), command.binding, command.engine);
    unlinkButton.hidden = !has("links") || !units.some(isLink);
    // Con un livello solo, che ha già tutto, non c'è dove spostare.
    const layers = rootLayers(currentLayers());
    intoButton.hidden = !has("layers") || layers.length === 0 || (layers.length === 1 && units.every((unit) => inLayer(unit, layers[0]!)));
    shapeButton.hidden = !has("recognize") || !units.some(ctx.holdsPenStroke);
    // L'opacità si scrive agli oggetti che la possono avere, e si legge
    // senza il resto dell'aspetto.
    const opacity = units.length === 0 || !has("arrange") ? null : opacityOf(ctx.engine.model!, units);
    opacityField.hidden = opacity === null || opacity.count === 0;
    if (opacity !== null && !opacityField.hidden) showOpacity(opacity);
    // Oltre la sesta, le azioni vanno nel «…».
    const shown = arrangeButtons.filter((control) => !control.hidden);
    shown.forEach((control, at) => control.toggleAttribute("data-more", at >= ARRANGE_SHOWN && shown.length > ARRANGE_SHOWN));
    for (const control of arrangeButtons) if (control.hidden) control.removeAttribute("data-more");
    arrangeMore.hidden = shown.length <= ARRANGE_SHOWN;
    const wasHidden = arrangeBar.hidden;
    arrangeBar.hidden = units.length === 0 || (opacityField.hidden && shown.length === 0);
    ctx.arrangeFocus.sync(null);
    placeBar();
    // Comparendo, la barra entra in dissolvenza (H2); riprenderla durante la
    // corsa la lascia dov'è.
    if (wasHidden && !arrangeBar.hidden) animate(arrangeBar, { from: { opacity: 0 }, duration: DURATION.state, easing: "ease-out", whenReduced: "none", lifetime: ctx.life });
    if (!focused) return;
    const active = document.activeElement;
    if (!arrangeBar.hidden && active instanceof HTMLButtonElement && arrangeBar.contains(active) && !active.disabled && !active.hidden) return;
    if (!arrangeBar.hidden && !opacityField.hidden && active === opacityInput) return;
    const next = !arrangeBar.hidden ? ctx.arrangeFocus.current() : null;
    if (next !== null) next.focus();
    else surface.focus({ preventScroll: true });
  };

  ctx.syncArrange = syncArrange;
  ctx.syncInsert = () => {
    insertGroup.hidden = !ctx.insertsImages(ctx.features) || ctx.completoMotore?.()?.conMotore?.() === true;
  };
  /// I pannelli accanto al foglio. Le schede dell'ispettore seguono gli
  /// strumenti offerti.
  const syncSidePanels = (): void => {
    panelsDue = false;
    ctx.chrome.refresh?.();
    syncAccess();
    syncDescriptions();
    syncProperties();
  };

  /// Quanti giri di `panelsAfterPaint` sono aperti, e se i pannelli aspettano
  /// il loro giro dopo il fotogramma. Nel disegno grande aggiornarli dentro la
  /// pressione (righe, attributi, il ricalcolo dello stile che si portano
  /// dietro) costava più della metà del tempo prima che la scelta si vedesse.
  let panelsHeld = 0;
  let panelsDue = false;
  /// L'albero aspetta il suo compito, dopo quello dei pannelli.
  let treeDue = false;
  /// L'albero degli oggetti del disegno nuovo aspetta il suo compito, prima
  /// di quello dei pannelli: dentro un tratto non si ricava al rilascio.
  let outlineDue = false;
  /// Se il suo primo compito, la scena materializzata, è già fatto.
  let sceneReady = false;
  let panelsFrame: number | null = null;
  let panelsTimer: ReturnType<typeof setTimeout> | null = null;
  let treeTimer: ReturnType<typeof setTimeout> | null = null;
  const cancelPanels = (): void => {
    if (panelsFrame !== null) cancelAnimationFrame(panelsFrame);
    if (panelsTimer !== null) clearTimeout(panelsTimer);
    if (treeTimer !== null) clearTimeout(treeTimer);
    panelsFrame = null;
    panelsTimer = null;
    treeTimer = null;
  };
  /// Porta subito pannelli e albero alla scelta di adesso, se aspettano.
  const flushPanels = (): void => {
    cancelPanels();
    const panels = panelsDue;
    const tree = panels || treeDue;
    treeDue = false;
    if (tree && !life.closed) readFirst(() => {
      if (panels) syncSidePanels();
      syncTree();
    });
  };
  ctx.flushPanels = flushPanels;
  const panelsAfterFrame = (): void => {
    panelsDue = true;
    // Un albero a metà (le voci pronte, la pagina no) ricomincia dopo il
    // fotogramma nuovo: il suo secondo compito rifarebbe tutto in uno, prima
    // che il gesto nuovo si veda.
    if (treeTimer !== null) {
      clearTimeout(treeTimer);
      treeTimer = null;
      treeDue = false;
    }
    // Così anche i pannelli: il loro compito già in coda, dopo il fotogramma
    // del gesto di prima, aspetta quello del gesto nuovo.
    if (panelsTimer !== null) {
      clearTimeout(panelsTimer);
      panelsTimer = null;
    }
    if (panelsFrame !== null) return;
    // Il `setTimeout` dentro il fotogramma parte dopo che il fotogramma è
    // dipinto. Pannelli e albero vanno in due compiti: nel disegno grande
    // insieme superavano i 50 ms, e un tasto o un clic arrivato nel mezzo
    // aspettava tutto (issue #588).
    panelsFrame = requestAnimationFrame(() => {
      panelsFrame = null;
      panelsTimer = setTimeout(function panelsTask(): void {
        panelsTimer = null;
        if (!panelsDue || life.closed) return;
        // Dopo un tratto l'albero degli oggetti del disegno nuovo ha un
        // compito suo: nel disegno grande stava dentro il rilascio, e insieme
        // ai pannelli passerebbe i 50 ms.
        // La scena materializzata e l'albero che ne nasce pesano uguale: un
        // compito ciascuno.
        if (outlineDue && !sceneReady) {
          sceneReady = true;
          ctx.engine.scene();
          panelsTimer = setTimeout(panelsTask, 0);
          return;
        }
        if (outlineDue) {
          outlineDue = false;
          outlineNow();
          panelsTimer = setTimeout(panelsTask, 0);
          return;
        }
        // Così anche l'indice, che dopo un tratto i pannelli chiedono per
        // primi: nel disegno grande è quasi tutto il loro compito.
        if (ctx.index === null) {
          readFirst(() => ctx.currentIndex());
          panelsTimer = setTimeout(panelsTask, 0);
          return;
        }
        // E ciò che le proprietà contano girando tutto il disegno, una volta
        // per scena: alla prima scelta in un disegno grande era un terzo del
        // loro compito, che su una macchina lenta passava i 50 ms.
        if (!ctx.warmProperties()) {
          panelsTimer = setTimeout(panelsTask, 0);
          return;
        }
        treeDue = true;
        readFirst(syncSidePanels);
        // I nodi per chiave, pronti per il prossimo clic.
        void outlineNow().byKey;
        if (treeTimer !== null) return;
        // L'albero a sua volta in due: le voci, poi la pagina. Prima delle
        // voci l'indice si scalda a fette, un compito per fetta
        // (`warmTree`); l'ultima fetta e le voci stanno nello stesso.
        const entries = (): void => {
          treeTimer = setTimeout(() => {
            treeTimer = null;
            if (!treeDue || life.closed) return;
            if (!readFirst(() => ctx.warmTree(TREE_SLICE_MS))) {
              entries();
              return;
            }
            readFirst(() => ctx.prepareTree());
            treeTimer = setTimeout(() => {
              treeTimer = null;
              if (!treeDue || life.closed) return;
              treeDue = false;
              readFirst(() => syncTree());
            }, 0);
          }, 0);
        };
        entries();
      }, 0);
    });
  };
  life.add(cancelPanels);
  ctx.syncSelectionPanels = (): void => {
    if (panelsHeld > 0) {
      panelsAfterFrame();
      return;
    }
    syncTree();
    syncProperties();
  };
  ctx.panelsAfterPaint = <T,>(run: () => T): T => {
    panelsHeld++;
    try {
      return run();
    } finally {
      panelsHeld--;
    }
  };

  const syncControls = (): void => readFirst(syncEverything);
  ctx.syncControls = syncControls;

  const syncEverything = (): void => {
    const canEdit = editable();
    const now = style();
    root.toggleAttribute("data-readonly", !canEdit);
    surface.dataset.tool = ctx.tool;
    linkLayer.toggleAttribute("data-active", ctx.tool === "select" || !canEdit);
    ctx.syncRail(canEdit);
    ctx.colorWell.setValue(now.color);
    ctx.syncPenOptions();
    ctx.colorWell.button.disabled = !canEdit;
    if (!canEdit) ctx.colorWell.close();
    const widths = widthsNow();
    // La nota ha il suo corpo e la copertura è piena: lo spessore non vale.
    const unsized = ctx.tool === "note" || ctx.tool === "cover";
    widthButtons.forEach(({ control, bar, glyph }, at) => {
      const value = widths[at]!.value;
      bar.hidden = false;
      glyph.hidden = true;
      bar.style.setProperty("--draw-width", `${value}px`);
      control.setAttribute("aria-checked", String(value === now.width));
      control.disabled = !canEdit || unsized;
    });
    showWidthLabels();
    undoButton.disabled = !canEdit || !ctx.undoable();
    redoButton.disabled = !canEdit || !ctx.redoable();
    deleteButton.disabled = !canEdit || ctx.selection.length === 0;
    selectionButton.hidden = !has("selection");
    // Senza la selezione avanzata non si isola: si torna a tutto il disegno.
    if (ctx.isolation !== null && !has("selection")) {
      ctx.isolation = null;
      ctx.rescope(ctx.selection);
      return;
    }
    // Col pannello, «Proprietà» lo apre e lo chiude anche in sola lettura: il
    // pannello mostra com'è il disegno. Senza, apre una finestra per cambiare.
    const panelled = has("properties");
    propertiesButton.disabled = !panelled && !canEdit;
    if (panelled) {
      propertiesButton.removeAttribute("aria-haspopup");
      propertiesButton.setAttribute("aria-controls", panel.element.id);
      propertiesButton.setAttribute("aria-expanded", String(!panel.element.hidden));
    } else {
      propertiesButton.setAttribute("aria-haspopup", "dialog");
      propertiesButton.removeAttribute("aria-controls");
      propertiesButton.removeAttribute("aria-expanded");
      if (!panel.element.hidden) showPanel(false, false, false);
    }
    pageButton.hidden = !has("grid") && !has("recognize") && !has("gestures");
    ctx.syncInsert();
    imageButton.disabled = !canEdit;
    historyButton.hidden = !has("history");
    if (historyButton.hidden && !historyPanel.element.hidden) showHistory(false);
    syncHistory();
    accessButton.hidden = !has("accessibility");
    if (accessButton.hidden && !accessPanel.element.hidden) showAccess(false);
    if (panelsHeld > 0) panelsAfterFrame();
    else syncSidePanels();
    // Il titolo sta nelle proprietà del documento (B6); senza il pannello,
    // nella barra in alto, come prima.
    const titleHome = has("properties") ? panel.lead : ctx.topEnd;
    if (ctx.titleField.parentElement !== titleHome) titleHome.prepend(ctx.titleField);
    if (titleHome !== panel.lead) ctx.titleField.hidden = false;
    // Il foglietto di destra senza niente dentro (senza «Esporta», come in una
    // scheda della nota, e col titolo nel pannello) non si vede: vuoto
    // resterebbe una lista sottile in fondo alla barra.
    // Con la barra fluttuante «Esporta» sta nel suo menu ≡: il gruppo resta solo se ospita il titolo.
    const soloTitolo = ctx.barraFluttuante !== null && ctx.titleField.parentElement !== ctx.topEnd;
    ctx.topEnd.hidden = soloTitolo || ![...ctx.topEnd.children].some((child) => !(child as HTMLElement).hidden);
    titleInput.disabled = !canEdit;
    if (document.activeElement !== titleInput) titleInput.value = currentTitle();
    syncLayers();
    // Prima del giro delle frecce: la barra ridisegna i suoi pulsanti, che entrano nel giro.
    ctx.barraFluttuante?.sync();
    ctx.toolbarFocus.sync(null);
    syncArrange();
    ctx.drawBanda?.sync();
    // La sola lettura cambia qui, senza una scena nuova: l'invito la segue.
    ctx.emptyInvite?.sync(statoFoglioVuoto(ctx, editable()));
    ctx.toolOptionsRow?.sync();
  };

  /// Porta la superficie alla scena del motore.
  const refresh = (): void => oneRound(refreshScene);
  ctx.refresh = refresh;

  const refreshScene = (): void => {
    const unita = ctx.scene.root.units;
    ctx.scene = builder.build(paintSource());
    // L'albero degli oggetti si ricava nel passo che cambia il disegno, o,
    // dentro un tratto, dopo il fotogramma (`panelsAfterFrame`): chi poi
    // sceglie o descrive un oggetto lo trova pronto, e in un disegno grande
    // non lo paga un clic, né il rilascio del tratto.
    if (panelsHeld === 0) void outlineNow().byKey;
    else {
      outlineDue = true;
      sceneReady = false;
    }
    drawingFonts.use(ctx.scene);
    painter.setDraft(null);
    painter.update(ctx.scene);
    // Il gruppo isolato si ritrova nel disegno nuovo; se non c'è più, o lì
    // dentro non si sceglie più, si sceglie di nuovo in tutto il disegno.
    if (ctx.isolation !== null && isolatedNode() === null) ctx.isolation = null;
    painter.setFocus(isolationChain());
    ctx.showIsolation();
    // Le tavole si rileggono; quella scelta che non c'è più si lascia.
    ctx.boards = null;
    if (chosenSheet() === null) ctx.boardChosen = null;
    showPage();
    // L'unità può essere cambiata, e con lei il passo della griglia.
    showGrid();
    // E con lei le misure che il motore ha lasciato sul foglio.
    if (ctx.scene.root.units !== unita) ctx.motoreVista?.();
    ctx.index = null;
    ctx.marks = null;
    ctx.selection = inOrder(ctx.selection);
    // Il livello scelto ha la chiave di adesso; se non c'è più la scelta resta
    // quella di prima, e torna se il livello torna (annulla).
    adottaLivello(ctx);
    syncControls();
    if (ctx.hotGuide !== null && (ctx.scene.root.guides?.[ctx.hotGuide] === undefined || ctx.scene.root.guides[ctx.hotGuide]!.locked)) ctx.hotGuide = null;
    showHandles();
    // Le guide del righello stanno nella radice: si ridisegnano con la scena.
    ctx.showGuides();
    // Dentro `panelsAfterPaint` (un tratto) dopo il fotogramma.
    ctx.syncSelectionPanels();
    ctx.emptyInvite?.sync(statoFoglioVuoto(ctx, editable()));
    ctx.drawBanda?.sync();
    ctx.toolOptionsRow?.sync();
  };
}
