// L'editor del disegno: il pannello delle proprietà, gli attributi e la
// descrizione delle immagini. Un pezzo di createDrawEditor (`../editor.ts`):
// lavora sul contesto che i pezzi condividono.

import type { Bounds } from "../../scene/geometry";
import { apply, IDENTITY, translate, type Matrix } from "../../scene/matrix";
import type { Op } from "../../scene/ops";
import { plural, t, type DrawKey } from "../../strings";
import { gesture as asGesture, moveOps, roundDelta } from "../edit";
import { elemOf, orderOps, type Order } from "../arrange";
import { areaWords, areaWordsOf, textLines, wordsOf } from "../text";
import { orderChanges } from "../order-changes";
import { detailsOf as outlineDetails, lookOf as outlineLook, outlineOps, outlinesOf, widthLinesOf } from "../outline";
import { boundsAfter, numericOps } from "../transform";
import {
  lookAction,
  lookChange,
  outlineChange,
  propertiesView,
  tipChange,
  type SelectionFacts,
} from "../fields";
import { lookOf as selectionLook, lookOps } from "../look";
import { coloriDellaVista, type FieldId, type PropertiesView } from "../properties";
import type { ColoriSelezione } from "../../completo/sezioni";
import { documentSwatches, paperColor } from "../swatches";
import { tipOps, tipsLookOf, type TipChange } from "../tips";
import { angleOf, frameCenter, frameSize, movedFrame, normalized, resizeMatrix, rotationMatrix, scales, type Axis as FrameAxis, type Frame } from "../frame";
import { fromUnit } from "../rulers";
import type { LengthUnit } from "../../scene/rulers";
import type { Unit } from "../hit";
import { gradientSummary, paintedParts, type GradientSummary, type PaintChannel } from "../gradients";
import { lockedAbove } from "../follow";
import type { DocumentModel } from "../../scene/model";
import type { SelectionGradients } from "../fields";
import { overlaps } from "../audit";
import { cleanName, decorative } from "../naming";
import type { Font } from "../measure";
import { BAR_FEATURES, ORDERS, RATIO_ROLES } from "./constants";
import type { EditorContext } from "./context";
import { translated, union } from "./helpers";
import type { PanelReading } from "./types";
import { composingKey } from "../../../../kit/ime";
import { declareUnsent } from "../../../../state/open-fields";

/// La larghezza dell'editor, in rem, da cui il pannello delle proprietà sta
/// accanto al foglio e si apre da sé: sotto, i pannelli vanno sotto il
/// foglio (`structure.css`).
const PANEL_ROOM_REM = 36;

/// Il nome del passo d'annulla di un cambio delle punte.
function tipAction(change: TipChange): DrawKey {
  if ("swap" in change) return "draw.action.tips_swap";
  if ("size" in change) return "draw.action.tip_size";
  return change.end === "start" ? "draw.action.tip_start" : "draw.action.tip_end";
}

/// Le sfumature del riempimento e del contorno di `units`, per la sezione Sfumatura del Completo
/// (K6 T15, giro 5): un colore che nessuna parte mostra manca.
export function selectionGradients(model: DocumentModel, units: readonly Unit[]): SelectionGradients {
  const of = (channel: PaintChannel): GradientSummary | undefined => {
    const parts = paintedParts(model, units, channel);
    return parts.length === 0 ? undefined : gradientSummary(parts);
  };
  const fill = of("fill");
  const stroke = of("stroke");
  return {
    ...(fill === undefined ? {} : { fill }),
    ...(stroke === undefined ? {} : { stroke }),
    locked: units.some((unit) => unit.node.details?.locked === true || lockedAbove(unit.node)),
    onlyText: units.length > 0 && units.every((unit) => unit.role === "text"),
  };
}

/// Ciò che il pannello delle proprietà, gli attributi e la descrizione delle immagini dà agli altri pezzi dell'editor.
export interface PanelContext {
  askDescriptions: (keys: readonly string[]) => void;
  followDescriptions: (follow: (key: string) => string | null) => void;
  showDescription: () => void;
  syncDescriptions: () => void;
  moveInReading: (key: string, later: boolean, confirmed: boolean) => string | null;
  showObjects: (open: boolean, focus?: boolean) => void;
  syncDock: () => void;
  showPanel: (open: boolean, focus?: boolean, remember?: boolean) => void;
  /// Vero finché il pannello aspetta che l'editor abbia una misura per
  /// sapere se aprirsi.
  panelPending: boolean;
  showPanelByDefault: () => void;
  syncProperties: () => void;
  /// Il riempimento e il contorno della selezione, anche col pannello chiuso.
  selectionColors: () => ColoriSelezione;
  changeFromPanel: (label: DrawKey, ops: readonly Op[], keys: readonly string[] | null, extent?: Bounds | null) => string | null;
  withFaces: <R>(write: (late: () => boolean) => R, then?: (result: R) => void) => R;
  panelLater: (outcome: string | null) => void;
  moveFromPanel: (axis: FrameAxis, value: number) => string | null;
  resizeFromPanel: (axis: FrameAxis, value: number) => string | null;
  rotateFromPanel: (value: number) => string | null;
  styleFromPanel: (id: FieldId, value: number | string | boolean) => string | null;
  /// Apre il pannello, se è chiuso, e dà il fuoco al campo «Testo» del testo
  /// scelto, con le parole scelte: chi scrive le sostituisce. Falso se il
  /// campo non c'è.
  focusWords: () => boolean;
  /// Chi riscrive le parole di un testo in area (`fub:wrap`) dal campo
  /// «Testo»: il motore del Completo aperto e acceso (`text.editRange`), che
  /// rifà gli a capo nel riquadro. `null`, o assente, senza motore: il campo
  /// non c'è per un testo in area, perché l'operazione `text` scriverebbe
  /// righe senza a capo.
  areaWordsWriter?: () => ((element: string, words: string) => void) | null;
}

/// Monta il pannello delle proprietà, gli attributi e la descrizione delle immagini.
export function installPanel(ctx: EditorContext): void {
  const {
    life, has, drawingFonts, measureText, style, root, surface, propertiesButton, tree, historyPanel, accessPanel, panel, objectsButton, describeBar, describeLabel, describeInput, describeWrite, describeDecorative, describeSkip, dock,
    boardsNow, editable, currentIndex, grownPage, newIds, announce, rereadSize, docUnit, selectedUnits, frameOf,
    showHandles, outlineNow, labelOf, syncTree, accessName, writeDescription, writeDecorative
  } = ctx;
  // --- La descrizione delle immagini appena entrate -------------------------------

  /// Le immagini appena entrate a cui la barra chiede una descrizione, e
  /// quella di adesso.
  let asked: { readonly keys: readonly string[]; at: number } | null = null;
  /// Vero mentre la barra stessa cambia l'immagine: ciò che c'è nel campo è
  /// ciò che si scrive, o si è scelto di lasciarlo.
  let answering = false;

  /// Le parole nel campo che nessuno ha ancora scritto né lasciato.
  const typed = (): string => (asked === null || answering ? "" : cleanName(describeInput.value));

  /// Fa `change`, la risposta della barra all'immagine di adesso.
  function answer(change: () => boolean): boolean {
    answering = true;
    try {
      return change();
    } finally {
      answering = false;
    }
  }

  /// Vero se l'immagine `key` c'è, si sceglie e non ha né una descrizione né
  /// la dichiarazione di essere decorativa.
  const undescribed = (key: string): boolean => {
    const model = ctx.engine.model;
    const node = outlineNow().byKey.get(key);
    if (model === null || node === undefined || node.item.role !== "image" || currentIndex().get(key) === null) return false;
    return (node.item.title ?? "").trim() === "" && !decorative(model, node.item);
  };

  /// Chiede la descrizione delle immagini `keys`, appena entrate, se
  /// l'interfaccia ha la verifica dell'accessibilità; il fuoco va al campo. Se
  /// se ne sta già chiedendo un'altra, quella resta, con le parole che ha nel
  /// campo: le nuove vanno in coda.
  function askDescriptions(keys: readonly string[]): void {
    if (!has("accessibility") || !editable() || keys.length === 0) return;
    if (asked !== null && undescribed(asked.keys[asked.at]!)) {
      asked = { keys: [...asked.keys, ...keys], at: asked.at };
      showDescription();
      ctx.select([asked.keys[asked.at]!]);
      describeInput.focus({ preventScroll: true });
      return;
    }
    asked = { keys, at: -1 };
    nextDescription(true);
  }
  ctx.askDescriptions = askDescriptions;

  /// Passa alla prossima immagine che ha ancora bisogno di una descrizione,
  /// e la sceglie se sono più d'una; senza, chiude la barra.
  function nextDescription(focus: boolean): void {
    if (asked === null) return;
    let at = asked.at + 1;
    while (at < asked.keys.length && !undescribed(asked.keys[at]!)) at++;
    if (at >= asked.keys.length) {
      closeDescriptions();
      return;
    }
    asked.at = at;
    describeInput.value = "";
    showDescription();
    if (asked.keys.length > 1) ctx.select([asked.keys[at]!]);
    if (focus) describeInput.focus({ preventScroll: true });
  }

  /// Chiude la barra. Se si descrivevano più immagini e la scelta è ancora
  /// quella della barra, tornano scelte tutte quelle che restano.
  function closeDescriptions(): void {
    const was = asked;
    if (was === null) return;
    asked = null;
    const focused = describeBar.contains(document.activeElement);
    describeBar.hidden = true;
    const current = was.keys[was.at];
    if (was.keys.length > 1 && current !== undefined && ctx.selection.length === 1 && ctx.selection[0] === current) {
      ctx.select(was.keys.filter((key) => currentIndex().get(key) !== null));
    }
    if (focused) surface.focus({ preventScroll: true });
  }

  /// Il disegno è stato riletto: la barra segue le sue immagini, con le parole
  /// che ha nel campo. Di quella che non si ritrova si occupa `syncDescriptions`.
  ctx.followDescriptions = (follow): void => {
    if (asked === null) return;
    const now = asked.keys.map((key) => follow(key) ?? "");
    asked = { keys: now, at: asked.at };
  };

  /// La barra, com'è adesso: il suo nome dice quale immagine, se sono più
  /// d'una.
  function showDescription(): void {
    if (asked === null) return;
    describeBar.hidden = false;
    describeLabel.textContent =
      asked.keys.length === 1 ? t("draw.describe") : t("draw.describe.of", { n: asked.at + 1, count: asked.keys.length });
  }
  ctx.showDescription = showDescription;

  /// Dopo ogni cambio: la barra va avanti se l'immagine di adesso non le
  /// chiede più niente (descritta altrove, tolta, annullata), e si chiude
  /// se l'interfaccia o il documento non la vogliono più.
  function syncDescriptions(): void {
    if (asked === null) return;
    const text = typed();
    if (!has("accessibility") || !editable()) {
      closeDescriptions();
      if (text !== "") ctx.announceToo(t("draw.describe.lost", { text }));
      return;
    }
    const current = asked.keys[asked.at];
    if (current !== undefined && undescribed(current)) return;
    nextDescription(describeBar.contains(document.activeElement));
    if (text !== "") ctx.announceToo(t("draw.access.describe.lost", { text }));
  }
  ctx.syncDescriptions = syncDescriptions;

  /// «Scrivi» e Invio: la descrizione del campo, e poi la prossima.
  function writeAsked(): void {
    const key = asked?.keys[asked.at];
    if (key === undefined) return;
    const text = cleanName(describeInput.value);
    if (text === "") {
      announce(t("draw.describe.empty"));
      describeInput.focus({ preventScroll: true });
      return;
    }
    if (!answer(() => writeDescription(key, text))) {
      describeInput.focus({ preventScroll: true });
      return;
    }
    // Di solito il cambio stesso ha già portato la barra avanti.
    if (asked?.keys[asked.at] === key) nextDescription(true);
  }

  // La descrizione battuta aspetta «Scrivi»: chi chiude Fub si ferma su di lei.
  life.add(declareUnsent({
    name: () => describeLabel.textContent ?? "",
    field: () => describeInput,
    holds: () => asked !== null && cleanName(describeInput.value) !== "",
    gesture: "confirm",
  }));
  life.listen(describeWrite, "click", () => writeAsked());
  life.listen(describeDecorative, "click", () => {
    const key = asked?.keys[asked.at];
    if (key === undefined) return;
    if (!answer(() => writeDecorative(key))) describeInput.focus({ preventScroll: true });
    else if (asked?.keys[asked.at] === key) nextDescription(true);
  });
  life.listen(describeSkip, "click", () => nextDescription(true));
  life.listen(describeInput, "keydown", (event) => {
    if (event.key !== "Enter" || composingKey(event)) return;
    event.preventDefault();
    writeAsked();
  });
  // Esc chiude la barra: le immagini che restano senza descrizione le
  // elenca la verifica.
  life.listen(describeBar, "keydown", (event) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    closeDescriptions();
    surface.focus({ preventScroll: true });
  });

  /// Sposta l'oggetto `key` di un posto nell'ordine di lettura, dopo il
  /// vicino seguente se `later`: è anche l'ordine in cui si dipinge, e
  /// l'oggetto passa sopra o sotto il vicino. Se i due si sovrappongono e lo
  /// spostamento non è `confirmed`, non si fa: torna l'avviso.
  function moveInReading(key: string, later: boolean, confirmed: boolean): string | null {
    const model = ctx.engine.model;
    if (model === null || !editable()) return null;
    const index = currentIndex();
    const unit = index.get(key);
    if (unit === null) {
      announce(t("draw.access.unreachable", { name: accessName(key) }));
      return null;
    }
    const siblings = index.siblings(unit);
    const neighbor = siblings[siblings.findIndex((each) => each.key === key) + (later ? 1 : -1)];
    if (neighbor === undefined) {
      announce(t(later ? "draw.access.move.last" : "draw.access.move.first"));
      return null;
    }
    const names = { name: accessName(key), other: accessName(neighbor.key) };
    if (!confirmed && overlaps(unit.bounds, neighbor.bounds)) return t(later ? "draw.access.move.above" : "draw.access.move.below", names);
    ctx.cancelGesture();
    const kept = ctx.arrange("draw.action.reading", orderOps(model, index, [unit], later ? "forward" : "backward", newIds()), null, { key: "draw.order.styled" });
    if (kept === null) return null;
    announce(`${t(later ? "draw.access.moved.later" : "draw.access.moved.earlier", names)}${kept}`);
    return null;
  }
  ctx.moveInReading = moveInReading;

  /// Apre o chiude l'albero; aperto, il fuoco ci va.
  function showObjects(open: boolean, focus = true): void {
    // Nell'ispettore: la sua scheda, e il fuoco ci va.
    if (ctx.routed("layers", open)) {
      // La scheda si è appena mostrata: l'albero si porta al disegno prima
      // che l'osservatore lo veda.
      if (open && !tree.element.hidden) syncTree(true);
      if (open && focus && !tree.element.hidden) tree.focus();
      return;
    }
    if (!open && tree.element.contains(document.activeElement)) surface.focus({ preventScroll: true });
    tree.element.hidden = !open;
    objectsButton.setAttribute("aria-expanded", String(open));
    syncDock();
    if (open) {
      ctx.treeShown = null;
      syncTree();
      if (focus) tree.focus();
    }
  }
  ctx.showObjects = showObjects;

  // --- Il pannello delle proprietà ---------------------------------------------

  /// Il dock c'è se c'è un pannello aperto; è largo quando ci sono gli
  /// attributi, che vogliono più spazio.
  function syncDock(): void {
    dock.hidden =
      tree.element.hidden && panel.element.hidden && historyPanel.element.hidden && accessPanel.element.hidden;
    // Il dock occupa un lato del foglio: con lui che cambia, cambia la sua misura.
    rereadSize();
  }
  ctx.syncDock = syncDock;

  /// Apre o chiude il pannello delle proprietà. Aperto, il fuoco ci va se
  /// `focus`; chiuso, un valore scritto a metà parte prima, come lasciando il
  /// campo. Se `remember`, è una scelta di chi disegna, e si ricorda.
  function showPanel(open: boolean, focus = open, remember = true): void {
    if (open && !has("properties")) return;
    // Nell'ispettore: la sua scheda, e il fuoco ci va.
    if (ctx.routed("design", open)) {
      if (open && focus && !panel.element.hidden) panel.focus();
      return;
    }
    if (!open && panel.element.contains(document.activeElement)) surface.focus({ preventScroll: true });
    panel.element.hidden = !open;
    propertiesButton.setAttribute("aria-expanded", String(open));
    syncDock();
    if (open) {
      ctx.panelShown = null;
      syncProperties();
      if (focus) panel.focus();
    }
    // In una scheda (T46) il pannello si apre quando serve e basta: la scelta
    // è del disegno aperto, non della scheda.
    if (remember && ctx.options.compact !== true && ctx.grid.panel !== open) ctx.changeGrid({ ...ctx.grid, panel: open });
  }
  ctx.showPanel = showPanel;

  ctx.focusWords = (): boolean => {
    if (!has("properties")) return false;
    // Aperto per il testo, non per scelta: non si ricorda.
    showPanel(true, false, false);
    ctx.panelShown = null;
    syncProperties();
    return panel.focusField("content");
  };

  ctx.panelPending = false;

  /// Il pannello come lo vuole chi disegna: aperto o chiuso come l'ha
  /// lasciato; se non l'ha mai toccato, aperto quando l'editor è abbastanza
  /// largo da tenerlo accanto al foglio. Finché l'editor non ha una misura,
  /// la scelta aspetta la prima; senza modo di saperla, il pannello si apre.
  function showPanelByDefault(): void {
    ctx.panelPending = false;
    // Nell'ispettore le schede le apre chi lo tiene.
    if (ctx.chrome.reveal !== undefined) return;
    // In una scheda il foglio è piccolo: il pannello resta chiuso finché non
    // serve.
    if (ctx.options.compact === true) return;
    if (!has("properties") || !panel.element.hidden) return;
    if (ctx.grid.panel !== null) {
      if (ctx.grid.panel) showPanel(true, false, false);
      return;
    }
    const width = root.clientWidth;
    if (width === 0 && typeof ResizeObserver !== "undefined") {
      ctx.panelPending = true;
      return;
    }
    const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    if (width === 0 || width >= PANEL_ROOM_REM * rem) showPanel(true, false, false);
  }
  ctx.showPanelByDefault = showPanelByDefault;

  /// Il lucchetto delle proporzioni: chiuso per gli oggetti che la cornice
  /// ridimensiona dagli angoli tenendo le proporzioni, o come l'ha lasciato
  /// chi l'ha toccato, per la stessa selezione.
  const ratioOn = (units: readonly Unit[]): boolean =>
    ctx.ratioLock !== null && ctx.ratioLock.keys === ctx.selection.join("\n") ? ctx.ratioLock.on : units.some((unit) => RATIO_ROLES.has(unit.role));



  /// La selezione come la legge il pannello.
  const selectionFacts = (units: readonly Unit[]): SelectionFacts => {
    const model = ctx.engine.model!;
    const index = currentIndex();
    const outlines = outlinesOf(model, units);
    const widths = widthLinesOf(model, units);
    // Quali ordini spostano qualcosa lo dice come stanno gli oggetti fra i
    // vicini: non servono le operazioni di ciascuno.
    const changes = has("arrange") ? orderChanges(index, units) : new Set<Order>();
    return {
      keys: ctx.selection.join("\n"),
      subject: units.length === 1 ? labelOf(units[0]!) : plural(units.length, "draw.describe.parts.one", "draw.describe.parts.other"),
      count: units.length,
      frame: frameOf(units),
      ratio: ratioOn(units),
      look: selectionLook(model, units),
      outline: outlines.length === 0 && widths.length === 0 ? null : outlineLook(outlines, widths),
      outlineDetails: outlines.length === 0 ? null : outlineDetails(outlines),
      gradients: selectionGradients(model, units),
      alignable: ctx.alignReference(units) !== null,
      drawn: ctx.drawn(units),
      orders: new Set(has("arrange") ? ORDERS.map(({ order }) => order).filter((order) => changes.has(order)) : []),
      tips: has("tips") ? tipsLookOf(model, units) : null,
      words: units.length === 1 ? wordsOfUnit(units[0]!) : null,
    };
  };

  /// Le parole di `unit` per il campo «Testo», se è un testo libero con un
  /// id che l'operazione `text` riscrive senza perdite.
  const wordsOfUnit = (unit: Unit): string | null => {
    if (unit.role !== "text" || unit.id === null || unit.node.details?.textPath !== undefined) return null;
    const elem = elemOf(unit.node);
    if (elem === null) return null;
    if (elem.attrs["fub:wrap"] !== undefined) return (ctx.areaWordsWriter?.() ?? null) === null ? null : areaWordsOf(elem);
    return wordsOf(elem);
  };

  /// Le parole del testo scelto, dal campo «Testo»: le righe come le scrive
  /// il file (`textLines`), con l'operazione `text`; svuotato, il testo se ne
  /// va, come un testo senza niente da leggere.
  const wordsFromPanel = (value: string): string | null => {
    const units = selectedUnits();
    const unit = units.length === 1 ? units[0]! : null;
    const before = unit === null ? null : wordsOfUnit(unit);
    if (unit === null || unit.id === null || before === null) return null;
    const writer = ctx.areaWordsWriter?.() ?? null;
    if (writer !== null && elemOf(unit.node)?.attrs["fub:wrap"] !== undefined) {
      // Un testo in area: le parole come sono scritte, spazi e a capo
      // compresi; gli a capo nel riquadro li rifà il motore, con un passo
      // d'annulla solo. Svuotato, il testo se ne va come un testo di punto.
      const words = areaWords(value);
      if (words.trim() === "") return changeFromPanel("draw.action.delete", [{ op: "remove", target: unit.target }], []);
      if (words === before) return null;
      if (!editable()) return t("draw.rejected", { reason: t("draw.reason.read_only") });
      writer(unit.id, words);
      return null;
    }
    const lines = textLines(value);
    if (lines.length === 0) return changeFromPanel("draw.action.delete", [{ op: "remove", target: unit.target }], []);
    if (lines.join("\n") === textLines(before).join("\n")) return null;
    return changeFromPanel("draw.action.text", [{ op: "text", id: unit.id, lines }], null);
  };


  /// La vista del pannello per il disegno e la selezione di adesso.
  const viewNow = (reading: PanelReading, unit: LengthUnit, canEdit: boolean): PropertiesView => {
    const list = boardsNow();
    const model = ctx.engine.model;
    const units = ctx.selection.length === 0 || model === null ? [] : selectedUnits();
    const swatches = model === null ? [] : documentSwatches(model);
    const facts = units.length === 0 ? null : (reading.facts ??= selectionFacts(units));
    // Con il motore del disegno, i campi dei comandi che lui adesso non sa
    // fare si mostrano disattivati (`motore/colori.ts`).
    return ctx.campiDelMotore(propertiesView({
      features: ctx.features,
      unit,
      editable: canEdit,
      selection: facts,
      document: { page: ctx.scene.root.page, boards: list.length > 0, desc: ctx.rootText("desc") },
      grid: ctx.grid,
      bar: BAR_FEATURES.some(has),
      exportSelection: ctx.options.onExport !== undefined && has("export"),
      swatches,
      recent: ctx.recentColors,
      paper: model === null ? null : paperColor(model, facts?.frame ? frameCenter(facts.frame) : null),
      fonts: { families: [], notes: drawingFonts.fontNotes(), shown: drawingFonts.shown },
    }));
  };
  /// Riempimento e contorno della selezione letti dal disegno, anche col pannello chiuso: li chiede
  /// Risorse, che sta in un'altra scheda. Una lettura per disegno e selezione.
  let coloriLetti: { readonly index: object; readonly keys: string; readonly colori: ColoriSelezione } | null = null;
  ctx.selectionColors = () => {
    if (ctx.selection.length === 0) return {};
    const index = currentIndex();
    const keys = ctx.selection.join("\n");
    if (coloriLetti === null || coloriLetti.index !== index || coloriLetti.keys !== keys) {
      coloriLetti = { index, keys, colori: coloriDellaVista(viewNow({}, docUnit(), editable())) };
    }
    return coloriLetti.colori;
  };

  /// Porta il pannello, se è aperto, al disegno e alla selezione di adesso.
  function syncProperties(): void {
    ctx.syncResources();
    if (panel.element.hidden) return;
    const index = currentIndex();
    const keys = ctx.selection.join("\n");
    const unit = docUnit();
    const canEdit = editable();
    // Il titolo del disegno è del documento: con una selezione, no.
    ctx.titleField.hidden = ctx.selection.length > 0;
    // Il colore con cui si disegna, col campione da cui viene.
    const drawing = style().color;
    const last = ctx.panelShown;
    if (
      last !== null &&
      last.index === index &&
      last.keys === keys &&
      last.unit === unit &&
      last.editable === canEdit &&
      last.grid === ctx.grid &&
      last.features === ctx.features &&
      last.ratio === ctx.ratioLock &&
      last.kept === ctx.kept &&
      last.drawing === drawing &&
      last.recent === ctx.recentColors
    ) {
      return;
    }
    // Che cosa dicono gli oggetti scelti dipende dalla scena, da quali sono,
    // dal livello, dal lucchetto delle proporzioni e dalla cornice tenuta: se
    // sono gli stessi dell'ultima volta, e `panelShown` non è stato azzerato
    // (un cambio di lingua, un colore applicato), la lettura è ancora quella.
    const reading: PanelReading =
      last !== null && last.index === index && last.keys === keys && last.features === ctx.features && last.ratio === ctx.ratioLock && last.kept === ctx.kept
        ? last.reading
        : {};
    ctx.panelShown = { index, keys, unit, editable: canEdit, grid: ctx.grid, features: ctx.features, ratio: ctx.ratioLock, kept: ctx.kept, drawing, recent: ctx.recentColors, reading };
    panel.update(viewNow(reading, unit, canEdit));
    ctx.designTesta.sync();
  }
  ctx.syncProperties = syncProperties;

  /// Scrive `ops`, un cambio chiesto dal pannello, col nome `label`; la
  /// selezione diventa `keys`, se ci sono, e la pagina cresce se `extent` ne
  /// esce. `null` se il disegno l'ha accettato, o se non c'era niente da
  /// cambiare; altrimenti la ragione per cui no, che il campo mostra.
  const changeFromPanel = (label: DrawKey, ops: readonly Op[], keys: readonly string[] | null, extent: Bounds | null = null): string | null => {
    if (!editable()) return t("draw.rejected", { reason: t("draw.reason.read_only") });
    if (ops.length === 0) return null;
    ctx.cancelGesture();
    const all: Op[] = [...ops];
    const page = grownPage(extent);
    if (page !== null) all.push({ op: "page", viewBox: page });
    const before = ctx.selection;
    const lock = ctx.ratioLock !== null && ctx.ratioLock.keys === before.join("\n") ? ctx.ratioLock.on : null;
    // La selezione è già quella di dopo quando l'editor si rinfresca, come
    // per i comandi di «Disponi».
    if (keys !== null) ctx.selection = [...keys];
    const outcome = ctx.attempt(label, asGesture(all));
    if (outcome === null || typeof outcome === "string") {
      ctx.selection = before;
      return t("draw.rejected", { reason: outcome ?? t("draw.reason.read_only") });
    }
    if (keys !== null) ctx.select(keys);
    // Il lucchetto resta com'era anche se gli oggetti hanno appena ricevuto
    // un id.
    if (lock !== null) ctx.ratioLock = { keys: ctx.selection.join("\n"), on: lock };
    return null;
  };
  ctx.changeFromPanel = changeFromPanel;

  /// L'ultima scrittura che aspetta una faccia del vault: una dopo che
  /// aspetta anche lei prende il suo posto.
  let facesTurn = 0;

  /// Fa `write`, che misura dei testi per scriverli. Se le sue misure hanno
  /// trovato una faccia del vault che sta ancora arrivando, `late()` lo dice
  /// e `write` non scrive niente: quando la faccia arriva, `write` si rifà,
  /// se il disegno e la selezione sono ancora quelli e nessuna scrittura
  /// dopo ha preso il suo posto, e `then` riceve ciò che torna. Così il file
  /// ha gli a capo e le misure del carattere vero, che un disegno aperto non
  /// rifà.
  function withFaces<R>(write: (late: () => boolean) => R, then: (result: R) => void = () => undefined): R {
    const outer = ctx.lateFonts;
    const found: Font[] = [];
    let said: boolean | null = null;
    // Le misure dopo la domanda sono quelle della scrittura, che non
    // aspettano più.
    const late = (): boolean => {
      if (said === null) {
        said = found.length > 0;
        ctx.lateFonts = outer;
      }
      return said;
    };
    ctx.lateFonts = found;
    let result: R;
    try {
      result = write(late);
    } finally {
      ctx.lateFonts = outer;
    }
    if (said !== true) return result;
    const turn = ++facesTurn;
    const index = currentIndex();
    const keys = ctx.selection.join("\n");
    void drawingFonts.ready(found).then(() => {
      if (ctx.disposed || turn !== facesTurn || currentIndex() !== index || ctx.selection.join("\n") !== keys) return;
      then(write(() => false));
    });
    return result;
  }
  ctx.withFaces = withFaces;

  /// Ciò che un campo del pannello ha cambiato quando una faccia del vault è
  /// arrivata: un rifiuto si dice, e il pannello si rinfresca.
  const panelLater = (outcome: string | null): void => {
    if (outcome !== null) announce(outcome);
    ctx.panelShown = null;
    syncProperties();
  };
  ctx.panelLater = panelLater;

  /// Più oggetti tengono la cornice `frame`, com'è diventata.
  const keepFrame = (frame: Frame): void => {
    ctx.kept = { index: currentIndex(), keys: ctx.selection.join("\n"), frame };
    showHandles();
  };

  /// La selezione si sposta lungo `axis` finché l'angolo in alto a sinistra
  /// della cornice non sta a `value`, nell'unità del documento.
  const moveFromPanel = (axis: FrameAxis, value: number): string | null => {
    const units = selectedUnits();
    const frame = frameOf(units);
    if (frame === null) return null;
    const delta = roundDelta(fromUnit(value, docUnit()) - apply(frame.matrix, frame.box.min)[axis]);
    if (delta === 0) return null;
    const dx = axis === 0 ? delta : 0;
    const dy = axis === 1 ? delta : 0;
    const moved = moveOps(units, dx, dy, newIds());
    let bounds: Bounds | null = null;
    for (const unit of units) bounds = union(bounds, translated(unit.bounds, dx, dy));
    const hooked = ctx.hookedIn(units);
    const outcome = changeFromPanel("draw.action.move", moved.ops, moved.keys, bounds);
    if (outcome !== null) return outcome;
    // La cornice che più oggetti tengono si sposta con loro.
    if (units.length > 1 && frame.matrix !== IDENTITY) keepFrame(movedFrame(frame, translate(dx, dy)));
    const detached = ctx.detachedNote(hooked);
    if (detached !== "") announce(detached);
    return null;
  };
  ctx.moveFromPanel = moveFromPanel;

  /// Applica `m`, una trasformazione della cornice `frame`, dal pannello.
  const transformFromPanel = (units: readonly Unit[], frame: Frame, m: Matrix, label: DrawKey): string | null => {
    const transformed = numericOps(units, m, newIds());
    if (transformed === null) return t("draw.transform.unwritable");
    const hooked = ctx.hookedIn(units);
    const outcome = changeFromPanel(label, transformed.ops, transformed.keys, boundsAfter(units, m));
    if (outcome === null && transformed.changed > 0) {
      if (units.length > 1) keepFrame(movedFrame(frame, m));
      else ctx.kept = null;
      const detached = ctx.detachedNote(hooked);
      if (detached !== "") announce(detached);
    }
    return outcome;
  };

  /// Il lato `axis` della cornice misura `value`, nell'unità del documento,
  /// fermo l'angolo in alto a sinistra; col lucchetto chiuso l'altro lato lo
  /// segue.
  const resizeFromPanel = (axis: FrameAxis, value: number): string | null => {
    const units = selectedUnits();
    const frame = frameOf(units);
    if (frame === null || !scales(frame, axis)) return null;
    const ratio = fromUnit(value, docUnit()) / frameSize(frame)[axis];
    if (!Number.isFinite(ratio) || ratio <= 0) return null;
    const both = ratioOn(units) && scales(frame, axis === 0 ? 1 : 0);
    const { min, max } = frame.box;
    const kx = axis === 0 || both ? ratio : 1;
    const ky = axis === 1 || both ? ratio : 1;
    const m = resizeMatrix(frame, frame.box, { min, max: [min[0] + (max[0] - min[0]) * kx, min[1] + (max[1] - min[1]) * ky] });
    if (m === null) return t("draw.transform.unwritable");
    return transformFromPanel(units, frame, m, "draw.action.resize");
  };
  ctx.resizeFromPanel = resizeFromPanel;

  /// La cornice ruota attorno al suo centro finché il suo lato in alto non
  /// ha l'angolo `value`.
  const rotateFromPanel = (value: number): string | null => {
    const units = selectedUnits();
    const frame = frameOf(units);
    if (frame === null) return null;
    const turn = normalized(value - angleOf(frame.matrix));
    if (Math.abs(turn) < 1e-9) return null;
    return transformFromPanel(units, frame, rotationMatrix(frameCenter(frame), turn), "draw.action.rotate");
  };
  ctx.rotateFromPanel = rotateFromPanel;

  /// L'aspetto o il contorno degli oggetti scelti, da un campo del pannello.
  const styleFromPanel = (id: FieldId, value: number | string | boolean): string | null => {
    // Le parole di un testo, come gli altri campi della sezione del testo:
    // le scrive il pannello, con il motore e senza.
    if (id === "content") return wordsFromPanel(String(value));
    const model = ctx.engine.model;
    const units = selectedUnits();
    if (model === null || units.length === 0) return null;
    const look = lookChange(id, value, docUnit());
    if (look !== null) {
      return withFaces((late) => {
        const restyled = lookOps(model, units, look, measureText, newIds());
        if (late()) return null;
        const outcome = changeFromPanel(lookAction(id, value)!, restyled.ops, restyled.keys);
        if (outcome === null && restyled.overflow) announce(t("draw.text.overflow"));
        return outcome;
      }, panelLater);
    }
    const tip = tipChange(id, value);
    if (tip !== null) {
      const tipped = tipOps(model, units, tip, newIds());
      return changeFromPanel(tipAction(tip), tipped.ops, tipped.keys);
    }
    const change = outlineChange(id, value);
    if (change === null) return null;
    const outlined = outlineOps(model, units, change, newIds());
    return changeFromPanel("dash" in change ? "draw.action.dash" : "cap" in change ? "draw.action.cap" : "draw.action.join", outlined.ops, outlined.keys);
  };
  ctx.styleFromPanel = styleFromPanel;
}
