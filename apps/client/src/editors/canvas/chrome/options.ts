// La riga delle opzioni della lavagna (T50, R1 di `lavagna.md`): sopra la
// lavagna, le opzioni dello strumento scelto nella colonna e delle schede
// scelte, sulla barra delle opzioni del kit (`kit/options-bar.ts`) come quella
// del disegno, con le classi del prototipo (`PLAN-ui/lavagna-impianto.html`).
//
// - **Che cosa mostra.** Lo dice una regola pura, `canvasOptionsMode`: con
//   Penna, Evidenziatore e Gomma il menu delle penne di N4 (`pen-menu.ts`,
//   montato qui com'è); con la Selezione e delle schede scelte il colore e
//   Disponi (davanti, dietro, «Allinea e distribuisci»), e così col Lazo
//   (T86), più la misura e l'allineamento del testo (T92), spenti col perché
//   se fra le schede scelte non ce n'è una di testo; con la Selezione o il
//   Lazo senza schede e con Collega una riga che spiega il gesto, e per
//   Collega le punte del filo che tira; col Testo la misura e l'allineamento
//   (delle schede di testo scelte e delle prossime). Con dei fili scelti e
//   nessuna scheda, con ogni strumento che non scrive a mano, la riga del filo
//   (IMP-715): dice che il filo è scelto e, con uno solo, ne mostra
//   l'etichetta da scrivere e «Inverti la direzione»; l'etichetta è l'ultima
//   ad andare in «…». La Vista (riduci, ingrandisci,
//   mostra tutto) chiude ogni riga ed è la prima ad andare in «…» quando non
//   c'è posto.
// - **Mentre si scrive in una scheda** la riga mostra la barra che chi scrive
//   le dà (`setWriting`): la barra di formato della nota (T41) o la formula
//   della cella (T42). Senza, torna allo strumento.
// - **Con una scheda attiva** la riga ha anche «Apri a lato» sul punto in cui
//   si è (T45, `activeCard`): un pulsante col nome scritto, che lo dice («Apri
//   a lato su B3»), prima della Vista o dopo la barra di chi scrive.
// - **Ogni controllo è un comando** del catalogo (`commands.ts`): il nome, il
//   tasto nel suggerimento, spento col perché (`aria-disabled`, così il
//   lettore di schermo ci arriva e lo sente); il clic lo esegue.
// - **I controlli sono sempre gli stessi elementi**, creati una volta: la
//   riga cambia quali mostra, non li rifà. Così il rialzo della penna resta
//   ancorato, il fuoco non si perde e ogni ascoltatore sta nella vita della
//   lavagna. Cambiando riga si chiudono il rialzo della penna e i menu che la
//   riga ha aperto.
// - **Nello spazio Semplice** (T65, `simple`) la riga è ridotta: con Penna,
//   Evidenziatore e Gomma resta solo il menu delle penne, senza la Vista,
//   come nel prototipo; i pulsanti diventano da 44 px (`structure.css`).
// - **La tastiera.** Un solo punto di tabulazione nella riga, le frecce si
//   muovono fra i controlli (Inizio e Fine ai capi), come una `toolbar`.

import { createOptionsBar, type OptionItem, type OptionsBar } from "../../../kit/options-bar";
import { t, type Key } from "../../../i18n/strings";
import { identifier } from "../../../ui/a11y";
import { iconEl } from "../../../ui/icons";
import type { Lifetime } from "../../../ui/lifetime";
import { closeContextMenu, showContextMenu, type MenuItem } from "../../../ui/menu";
import { setTooltip } from "../../../ui/tooltip";
import type { PenMenu } from "../pen-menu";
import {
  JSON_CANVAS_COLORS,
  NOTE_COLORS,
  colorChoiceOf,
  colorLook,
  colorMenuLabel,
  colorName,
  type CanvasColorChoice,
} from "../colors";
import {
  CANVAS_ALIGN,
  CANVAS_TIPS,
  displayCanvasKey,
  type CanvasCommand,
  type CanvasTip,
  type CanvasToolId,
} from "./commands";
import { ensureCanvasIcons } from "./icons";
import { TEXT_ALIGNS, TEXT_SIZES, type TextAlign, type TextSize } from "../text-style";
import type { DragEmptyAction } from "../../../rules/canvas-settings";

/// Che cosa mostra la riga.
export type CanvasOptionsMode = "ink" | "select" | "lasso" | "cards" | "hand" | "text" | "connect" | "edge" | "writing";

/// La riga per lo strumento `tool` con `chosen` schede e `edges` fili
/// scelti; `writing` quando una scheda in scrittura ha dato la sua barra. Un
/// filo scelto senza schede ha la sua riga con ogni strumento che non scrive
/// a mano (IMP-715): il clic sul filo lo sceglie anche col Testo o con
/// Collega, e chi l'ha scelto vuole scriverne l'etichetta.
export function canvasOptionsMode(tool: CanvasToolId, chosen: number, writing: boolean, edges = 0): CanvasOptionsMode {
  if (writing) return "writing";
  switch (tool) {
    case "pen":
    case "highlighter":
    case "eraser":
      return "ink";
    case "select":
    case "lasso":
      if (chosen > 0) return "cards";
      return edges > 0 ? "edge" : tool;
    default:
      return chosen === 0 && edges > 0 ? "edge" : tool;
  }
}

/// Il filo scelto da solo: la riga ne scrive l'etichetta.
export interface CanvasChosenEdge {
  readonly id: string;
  readonly label: string;
  /// La lavagna si scrive: senza, il campo si legge e basta.
  readonly editable: boolean;
}

/// Il colore delle schede scelte: `undefined` quello di serie, `null` colori
/// diversi.
export type CanvasChosenColor = string | null | undefined;

/// La misura e l'allineamento che la riga segna (T92); `null`: le schede
/// scelte ne hanno di diversi, e nessuno è segnato.
export interface CanvasChosenText {
  readonly size: TextSize | null;
  readonly align: TextAlign | null;
}

export interface CanvasOptionsContext {
  readonly lifetime: Lifetime;
  /// Lo strumento della colonna.
  readonly tool: () => CanvasToolId;
  /// Quante schede sono scelte.
  readonly chosen: () => number;
  /// Quanti fili sono scelti (IMP-715). Senza, nessuno.
  readonly edges?: () => number;
  /// Il filo scelto, quando è uno solo e senza schede: la riga ne mostra
  /// l'etichetta. Senza, o `null`, il campo non c'è.
  readonly edge?: () => CanvasChosenEdge | null;
  /// Scrive l'etichetta `label` sul filo `id`; un valore che la lavagna
  /// rifiuta non scrive, e il campo torna a quello del filo.
  readonly labelEdge?: (id: string, label: string) => void;
  /// Il colore delle schede scelte.
  readonly color: () => CanvasChosenColor;
  /// Le punte dei fili che Collega tira.
  readonly tips: () => CanvasTip;
  /// La misura e l'allineamento del testo da segnare (T92). Senza, nessuno.
  readonly text?: () => CanvasChosenText;
  /// I comandi della lavagna adesso (il catalogo con ciò che fanno).
  readonly commands: () => readonly CanvasCommand[];
  /// Esegue il comando `id`, se si può.
  readonly run: (id: string) => void;
  /// Il menu delle penne di N4: la riga ne monta il pulsante.
  readonly penMenu: PenMenu;
  /// I pallini del menu dei colori (T47), come li dipinge la lavagna: il
  /// colore di ogni scelta. Senza, il menu non ha pallini.
  readonly swatches?: () => ReadonlyMap<string, string>;
  /// C'è una scheda attiva (T45): la riga offre «Apri a lato» sul punto in
  /// cui si è (`canvas.open_beside_here`), col nome che lo dice. Senza, mai.
  readonly activeCard?: () => boolean;
  /// Lo spazio Semplice (T65): la riga ridotta. Senza, mai.
  readonly simple?: () => boolean;
  /// «Trascinare nel vuoto» (N6 T20b): il suggerimento della Selezione dice il gesto
  /// che c'è. Senza, dice «sceglie», il gesto di serie.
  readonly dragEmpty?: () => DragEmptyAction;
}

export interface CanvasOptions {
  /// La riga, `.kit-options.canvas-options`.
  readonly element: HTMLElement;
  readonly bar: OptionsBar;
  /// Che cosa mostra adesso.
  readonly mode: CanvasOptionsMode;
  /// Ridice la riga per lo strumento, la scelta e la lingua di adesso.
  sync(): void;
  /// La barra di una scheda in scrittura (T41, T42), o `null` quando esce.
  setWriting(items: readonly OptionItem[] | null): void;
  /// Apre il menu dei colori delle schede scelte, sotto `trigger` se c'è (la
  /// barra della selezione, T51), se no sotto il pozzo della riga.
  openColorMenu(trigger?: HTMLButtonElement): void;
  /// Apre il menu «Allinea e distribuisci», sotto `trigger` se c'è.
  openAlignMenu(trigger?: HTMLButtonElement): void;
  /// Chiude il rialzo della penna e i menu aperti dalla riga.
  closeMenus(): void;
}

/// Un controllo della riga legato a un comando.
interface Control {
  readonly element: HTMLButtonElement;
  readonly command: string;
  /// Il comando è una scelta fra altre: segnata quando vale.
  readonly checked?: () => boolean;
}

const SVG_ICON = (name: string): SVGElement | null => {
  const svg = iconEl(name);
  svg?.setAttribute("aria-hidden", "true");
  return svg;
};

/// Il nome di un colore delle schede: quello di `colors.ts`, o «Colori
/// diversi».
function wellColorName(color: CanvasChosenColor): string {
  return color === null ? t("canvas.options.color_mixed") : colorName(color);
}

/// Dipinge il pallino `chip` col colore delle schede scelte, come la carta
/// della scheda (T47): la chiave del colore e, per un colore libero, il suo
/// valore; senza colore e con colori diversi i segni del kit. Dà il nome del
/// colore. Lo usano il pozzo della riga e la barra della selezione (T51).
export function paintColorChip(chip: HTMLElement, color: CanvasChosenColor): string {
  chip.classList.toggle("none", color === undefined || color === "");
  chip.classList.toggle("mixed", color === null);
  const look = color === null ? null : colorLook(color);
  if (look) chip.dataset.canvasColor = look.key;
  else delete chip.dataset.canvasColor;
  if (look?.custom) chip.style.setProperty("--canvas-color", look.custom);
  else chip.style.removeProperty("--canvas-color");
  return wellColorName(color);
}

/// Monta la riga delle opzioni della lavagna.
export function createCanvasOptions(ctx: CanvasOptionsContext): CanvasOptions {
  ensureCanvasIcons();
  const { lifetime } = ctx;
  const bar = createOptionsBar({ label: t("canvas.options"), moreLabel: t("canvas.options.more"), lifetime });
  const element = bar.element;
  element.classList.add("canvas-options");
  const more = element.querySelector<HTMLButtonElement>(".kit-options-more");

  const controls: Control[] = [];
  /// I gruppi e il loro nome, ridetto a ogni `sync`.
  const groups: Array<readonly [HTMLElement, Key]> = [];
  /// Il menu aperto dalla riga, finché è aperto.
  let menuFrom: HTMLButtonElement | null = null;

  const group = (role: "group" | "radiogroup", label: Key, ...children: HTMLElement[]): HTMLElement => {
    const box = document.createElement("div");
    box.className = "canvas-group";
    box.setAttribute("role", role);
    box.append(...children);
    groups.push([box, label]);
    return box;
  };
  /// Un elemento della riga: l'involucro che la barra mostra, nasconde o
  /// sposta in «…».
  const item = (id: string, priority: number, child: HTMLElement): OptionItem => {
    const wrap = document.createElement("div");
    wrap.className = "canvas-options-item";
    wrap.dataset.option = id;
    wrap.append(child);
    return { id, element: wrap, priority };
  };

  /// Un pulsante col suo comando; `action` resta il nome che la barra di N4
  /// gli dava (`data-canvas-action`).
  const button = (command: string, icon: string | null, action: string, extra: { checked?: () => boolean; run?: () => void } = {}): HTMLButtonElement => {
    const control = document.createElement("button");
    control.type = "button";
    control.className = "canvas-button";
    control.tabIndex = -1;
    control.dataset.canvasAction = action;
    control.dataset.command = command;
    const svg = icon === null ? null : SVG_ICON(icon);
    if (svg) control.append(svg);
    if (extra.checked) control.setAttribute("role", "radio");
    lifetime.listen(control, "click", (event) => {
      event.preventDefault();
      if (control.getAttribute("aria-disabled") === "true") return;
      if (extra.run) extra.run();
      else ctx.run(command);
    });
    controls.push({ element: control, command, ...(extra.checked ? { checked: extra.checked } : {}) });
    return control;
  };

  // La Vista: in ogni riga, l'ultima.
  const view = item("view", 0, group("group", "canvas.options.view",
    button("canvas.zoom_out", "draw-zoom-out", "zoom-out"),
    button("canvas.zoom_in", "draw-zoom-in", "zoom-in"),
    button("canvas.fit", "draw-fit", "fit"),
  ));

  // Il menu delle penne di N4, com'è: la riga gli dà solo l'aspetto dei suoi
  // pulsanti (`canvas-button` con un nome scritto).
  const pen = ctx.penMenu.button;
  pen.classList.add("canvas-button");
  pen.dataset.label = "";
  const penItem = item("pen", 2, group("group", "canvas.ink.pen", pen));

  // Il colore delle schede scelte: il pozzo del kit, che apre i colori del
  // catalogo (`canvas.color.*`) in un menu.
  const well = document.createElement("div");
  well.className = "kit-color-well";
  const wellButton = document.createElement("button");
  wellButton.type = "button";
  wellButton.className = "kit-color-well-button canvas-color-well";
  wellButton.dataset.canvasAction = "color-menu";
  wellButton.dataset.command = "canvas.color_menu";
  wellButton.id = identifier("canvas-color-well");
  wellButton.tabIndex = -1;
  wellButton.setAttribute("aria-haspopup", "menu");
  wellButton.setAttribute("aria-expanded", "false");
  const chip = document.createElement("span");
  chip.className = "kit-color-chip";
  chip.setAttribute("aria-hidden", "true");
  const chipName = document.createElement("span");
  chipName.className = "kit-color-well-name";
  wellButton.append(chip, chipName);
  well.append(wellButton);
  lifetime.listen(wellButton, "click", (event) => {
    event.preventDefault();
    if (wellButton.getAttribute("aria-disabled") === "true") return;
    ctx.run("canvas.color_menu");
  });
  const colorItem = item("color", 2, group("group", "canvas_menu.color", well));

  // Disponi: davanti, dietro, «Allinea e distribuisci».
  const align = button("canvas.align_menu", "draw-align", "align-menu");
  align.setAttribute("aria-haspopup", "menu");
  align.setAttribute("aria-expanded", "false");
  const arrangeItem = item("arrange", 1, group("group", "canvas.options.arrange",
    button("canvas.bring_front", "draw-order-front", "bring-front"),
    button("canvas.send_back", "draw-order-back", "send-back"),
    align,
  ));

  // Le punte dei fili che Collega tira.
  const TIP_ICON: Readonly<Record<CanvasTip, string>> = { none: "draw-tip-none", start: "draw-tip-triangle-start", end: "draw-tip-triangle-end" };
  const tipsItem = item("tips", 2, group("radiogroup", "canvas.options.tips",
    ...CANVAS_TIPS.map((tip) => button(`canvas.tips.${tip}`, TIP_ICON[tip], `tips-${tip}`, { checked: () => ctx.tips() === tip })),
  ));

  // Il filo scelto (IMP-715): l'etichetta, un campo come quello
  // dell'ispettore, e «Inverti la direzione». L'etichetta è l'ultima ad
  // andare in «…»: è ciò per cui si sceglie un filo.
  const edgeLabel = document.createElement("input");
  edgeLabel.type = "text";
  edgeLabel.className = "canvas-edge-label-field";
  edgeLabel.maxLength = 65_536;
  edgeLabel.dataset.canvasField = "edge-label";
  edgeLabel.autocomplete = "off";
  edgeLabel.spellcheck = false;
  /// Il filo del campo: cambiando filo il campo si riscrive anche col fuoco.
  let labelOf: string | null = null;
  /// Ciò che il campo diceva del suo filo l'ultima volta che l'ha letto o
  /// scritto, e se quel filo si poteva scrivere: un valore diverso è testo
  /// scritto e non ancora registrato.
  let labelBase = "";
  let labelEditable = false;
  const readEdgeLabel = (): void => {
    const edge = ctx.edge?.() ?? null;
    // Scegliere un altro filo, o nessuno, col dito sulla lavagna arriva prima
    // del `change` del campo, che a quel punto vede il filo nuovo: il testo
    // scritto va al filo di prima ora, o riscrivendo il campo si perde.
    const typed = labelOf !== null && labelOf !== edge?.id && labelEditable && edgeLabel.value !== labelBase
      ? { id: labelOf, label: edgeLabel.value }
      : null;
    if (edge === null) {
      labelOf = null;
    } else {
      // Mentre ci si scrive il campo resta di chi scrive, finché il filo è lo stesso.
      if (edge.id !== labelOf || document.activeElement !== edgeLabel) {
        if (edgeLabel.value !== edge.label) edgeLabel.value = edge.label;
        labelBase = edge.label;
      }
      labelOf = edge.id;
      labelEditable = edge.editable;
      edgeLabel.readOnly = !edge.editable;
    }
    // Per ultimo: la scrittura ridisegna la riga e rilegge il campo, che è già del filo nuovo.
    if (typed) ctx.labelEdge?.(typed.id, typed.label);
  };
  lifetime.listen(edgeLabel, "change", () => {
    const edge = ctx.edge?.() ?? null;
    if (!edge || edge.id !== labelOf) return;
    labelBase = edgeLabel.value;
    if (edge.editable && edgeLabel.value !== edge.label) ctx.labelEdge?.(edge.id, edgeLabel.value);
    // Scritto, rifiutato o in sola lettura, il campo dice l'etichetta del filo adesso.
    const now = ctx.edge?.() ?? null;
    if (now && now.id === edge.id && edgeLabel.value !== now.label) edgeLabel.value = now.label;
    if (now && now.id === edge.id) labelBase = now.label;
  });
  const edgeLabelItem = item("edge-label", 3, edgeLabel);
  const edgeItem = item("edge", 1, group("group", "canvas.options.edge",
    button("canvas.edge.reverse", "draw-tips-swap", "edge-reverse"),
  ));

  // La misura e l'allineamento del testo (T92), come nel prototipo T26: una
  // «A» grande come la misura, e le righe allineate. Vanno in «…» dopo la
  // Vista e «Apri a lato», prima di Disponi.
  const chosenText = (): CanvasChosenText => ctx.text?.() ?? { size: null, align: null };
  const sizeItem = item("text-size", 0.8, group("radiogroup", "canvas.options.text_size",
    ...TEXT_SIZES.map((size) => {
      const control = button(`canvas.text_size.${size}`, null, `text-size-${size}`, { checked: () => chosenText().size === size });
      control.classList.add("canvas-text-size");
      control.dataset.size = size;
      const letter = document.createElement("span");
      letter.setAttribute("aria-hidden", "true");
      letter.textContent = "A";
      control.append(letter);
      return control;
    }),
  ));
  const ALIGN_ICON: Readonly<Record<TextAlign, string>> = { start: "draw-anchor-start", center: "draw-anchor-middle", end: "draw-anchor-end" };
  const alignItem = item("text-align", 0.8, group("radiogroup", "canvas.options.text_align",
    ...TEXT_ALIGNS.map((align) => button(`canvas.text_align.${align}`, ALIGN_ICON[align], `text-align-${align}`, { checked: () => chosenText().align === align })),
  ));

  // «Apri a lato per questo» (T45, come nel prototipo T27): un pulsante col
  // nome scritto, che dice il punto («Apri a lato su B3»), dopo la barra di
  // chi scrive e prima della Vista.
  const beside = button("canvas.open_beside_here", "draw-open-link", "open-beside-here");
  beside.dataset.label = "";
  const besideName = document.createElement("span");
  beside.append(besideName);
  // Va in «…» dopo la Vista (0) e prima della barra di chi scrive (1).
  const besideItem = item("beside", 0.5, group("group", "explorer.open_beside", beside));

  // La riga che spiega il gesto.
  const hint = document.createElement("span");
  hint.className = "canvas-options-hint";
  const hintItem = item("hint", 1, hint);
  // Col filo scelto la riga lo dice, e resta più dei suoi controlli.
  const edgeHint = document.createElement("span");
  edgeHint.className = "canvas-options-hint";
  const edgeHintItem = item("edge-hint", 2, edgeHint);
  const HINT: Partial<Record<CanvasOptionsMode, Key>> = {
    select: "canvas.options.select_hint",
    lasso: "canvas.options.lasso_hint",
    connect: "canvas.options.connect_hint",
  };

  let writing: readonly OptionItem[] | null = null;
  let shown: CanvasOptionsMode | null = null;
  /// La riga mostra «Apri a lato per questo» (c'è una scheda attiva).
  let shownBeside = false;
  /// La riga è quella ridotta dello spazio Semplice.
  let shownSimple = false;
  /// La riga del filo ha l'etichetta (un filo solo).
  let shownEdge = false;

  const itemsOf = (mode: CanvasOptionsMode): readonly OptionItem[] => {
    switch (mode) {
      case "writing":
        return writing ?? [];
      case "ink":
        return shownSimple ? [penItem] : [penItem, view];
      case "cards":
        return [colorItem, sizeItem, alignItem, arrangeItem, view];
      case "select":
      case "lasso":
        return [hintItem, view];
      case "text":
        return [sizeItem, alignItem, view];
      case "connect":
        return [hintItem, tipsItem, view];
      case "edge":
        // L'etichetta e «Inverti» solo con un filo solo.
        return shownEdge ? [edgeHintItem, edgeLabelItem, edgeItem, view] : [edgeHintItem, view];
      case "hand":
        return [view];
    }
  };
  /// Gli elementi della riga: quelli di `mode` e, con una scheda attiva,
  /// «Apri a lato per questo» prima della Vista (in scrittura, dopo la barra).
  const itemsFor = (mode: CanvasOptionsMode, withBeside: boolean): readonly OptionItem[] => {
    const items = itemsOf(mode);
    if (!withBeside) return items;
    const at = items.indexOf(view);
    return at < 0 ? [...items, besideItem] : [...items.slice(0, at), besideItem, ...items.slice(at)];
  };

  /// I controlli della riga che si vedono, nell'ordine.
  /// In scrittura la barra di chi scrive ha la sua tastiera: della riga resta
  /// solo «Apri a lato per questo».
  const reachable = (): HTMLElement[] =>
    [...element.querySelectorAll<HTMLElement>(".kit-options-row button")]
      .filter((control) => !control.closest("[hidden]") && (shown !== "writing" || control === beside));

  /// Un solo punto di tabulazione: quello che aveva il fuoco, o il primo.
  const rove = (focus?: HTMLElement): void => {
    const all = reachable();
    if (all.length === 0) return;
    const keep = focus ?? all.find((control) => control.tabIndex === 0) ?? all[0]!;
    for (const control of all) control.tabIndex = control === keep ? 0 : -1;
  };
  lifetime.listen(element, "keydown", (event) => {
    const all = reachable();
    const at = all.indexOf(event.target as HTMLElement);
    if (at < 0) return;
    const next = ({ ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: all.length - 1 } as Record<string, number>)[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const target = all[(next + all.length) % all.length]!;
    rove(target);
    target.focus();
  });

  const closeMenus = (): void => {
    ctx.penMenu.close();
    if (menuFrom) closeContextMenu();
  };
  lifetime.add(() => {
    if (menuFrom) closeContextMenu();
  });

  /// Apre il menu `items` sotto `trigger`, o sotto la riga se `trigger` non
  /// si vede (il comando arriva da Ctrl+/ con un'altra riga).
  const openMenu = (trigger: HTMLButtonElement, label: Key, items: MenuItem[], outside = false): void => {
    const visible = trigger.isConnected && !trigger.closest("[hidden]") && (outside || element.contains(trigger));
    const anchor = visible ? trigger : more && !more.hidden ? more : element;
    if (menuFrom) closeContextMenu();
    menuFrom = trigger;
    if (visible) trigger.setAttribute("aria-expanded", "true");
    showContextMenu(anchor, items, {
      ...(visible ? { labelledBy: trigger.id || (trigger.id = identifier("canvas-options-menu")) } : { label: t(label) }),
      onClose: () => {
        trigger.setAttribute("aria-expanded", "false");
        if (menuFrom === trigger) menuFrom = null;
      },
    });
  };

  /// La voce di menu del comando `id`.
  const entry = (catalog: ReadonlyMap<string, CanvasCommand>, id: string, extra: Partial<MenuItem> = {}): MenuItem | null => {
    const command = catalog.get(id);
    if (!command) return null;
    const why = command.disabled();
    return {
      label: command.label,
      ...(why === null ? {} : { disabled: true, description: why }),
      ...extra,
      run: () => ctx.run(id),
    };
  };
  const catalogNow = (): Map<string, CanvasCommand> => new Map(ctx.commands().map((command) => [command.id, command]));

  const openColorMenu = (trigger?: HTMLButtonElement): void => {
    const catalog = catalogNow();
    const current = ctx.color();
    // Lo stesso menu del tasto destro (T47): Nessuno e i sei, «Colori delle
    // note ›» coi nove, «Altro…»; segnata la scelta di adesso.
    const chosen = current === null ? null : colorChoiceOf(current);
    const swatches = ctx.swatches?.() ?? new Map<string, string>();
    const choice = (value: CanvasColorChoice, extra: Partial<MenuItem> = {}): MenuItem | null => {
      const swatch = swatches.get(value);
      return entry(catalog, `canvas.color.${value}`, {
        label: colorMenuLabel(value),
        choice: "radio",
        checked: chosen === value,
        ...(swatch === undefined ? {} : { swatches: [swatch] }),
        ...extra,
      });
    };
    const notes = NOTE_COLORS.map((color) => choice(color.id)).filter((one): one is MenuItem => one !== null);
    const items = [
      choice("none"),
      ...JSON_CANVAS_COLORS.map((value) => choice(value)),
      notes.length ? { label: t("canvas_menu.color.notes"), separator: true, items: notes } : null,
      choice("other"),
    ].filter((one): one is MenuItem => one !== null);
    openMenu(trigger ?? wellButton, "canvas.options.color_menu", items, trigger !== undefined);
  };

  const openAlignMenu = (trigger?: HTMLButtonElement): void => {
    const catalog = catalogNow();
    const items = [
      ...CANVAS_ALIGN.map((axis) => entry(catalog, `canvas.align.${axis}`, { icon: `draw-align-${axis}` })),
      entry(catalog, "canvas.distribute_x", { icon: "draw-distribute-x", separator: true }),
      entry(catalog, "canvas.distribute_y", { icon: "draw-distribute-y" }),
    ].filter((one): one is MenuItem => one !== null);
    openMenu(trigger ?? align, "canvas.options.align_menu", items, trigger !== undefined);
  };

  /// Nome, suggerimento, tasto, scelta e perché di un controllo.
  const paintControl = (control: HTMLButtonElement, command: CanvasCommand | undefined, checked?: boolean): void => {
    if (!command) {
      control.hidden = true;
      return;
    }
    control.hidden = false;
    const first = command.keys[0];
    const keys = first === undefined ? "" : displayCanvasKey(first);
    const why = command.disabled();
    const label = why === null ? command.label : t("canvas.options.off", { name: command.label, why });
    if (control.getAttribute("aria-label") !== label) control.setAttribute("aria-label", label);
    setTooltip(control, keys && why === null ? `${command.label} (${keys})` : label);
    if (first === undefined) control.removeAttribute("aria-keyshortcuts");
    else control.setAttribute("aria-keyshortcuts", displayCanvasKey(first, "other"));
    if (why === null) control.removeAttribute("aria-disabled");
    else control.setAttribute("aria-disabled", "true");
    if (checked !== undefined) control.setAttribute("aria-checked", String(checked));
  };

  const paint = (): void => {
    const catalog = catalogNow();
    for (const [box, label] of groups) {
      const name = t(label);
      if (box.getAttribute("aria-label") !== name) box.setAttribute("aria-label", name);
    }
    for (const control of controls) paintControl(control.element, catalog.get(control.command), control.checked?.());
    // Il pozzo: il colore delle schede scelte, col suo nome.
    const name = paintColorChip(chip, ctx.color());
    if (chipName.textContent !== name) chipName.textContent = name;
    const wellCommand = catalog.get("canvas.color_menu");
    paintControl(wellButton, wellCommand);
    // Il pozzo dice il colore; il perché, se è spento, nel suggerimento.
    const why = wellCommand?.disabled() ?? null;
    const said = t("canvas.options.color_value", { name });
    const wellLabel = why === null ? said : t("canvas.options.off", { name: said, why });
    wellButton.setAttribute("aria-label", wellLabel);
    setTooltip(wellButton, wellLabel);
    // Il nome di «Apri a lato per questo» dice il punto, e cambia con lui.
    const besideLabel = catalog.get("canvas.open_beside_here")?.label ?? "";
    if (besideName.textContent !== besideLabel) besideName.textContent = besideLabel;
    // Con la Selezione il suggerimento dice il gesto che «Trascinare nel vuoto» ha scelto (N6 T20b).
    const key = shown === "select" && ctx.dragEmpty?.() === "pan" ? "canvas.options.select_hint_pan" : shown ? HINT[shown] : undefined;
    const text = key ? t(key) : "";
    if (hint.textContent !== text) hint.textContent = text;
    // Il filo scelto, o quanti (IMP-715), e la sua etichetta.
    const edges = ctx.edges?.() ?? 0;
    const edgeText = shown !== "edge" ? "" : edges > 1 ? t("canvas.options.edges_hint", { count: String(edges) }) : t("canvas.options.edge_hint");
    if (edgeHint.textContent !== edgeText) edgeHint.textContent = edgeText;
    const labelName = t("canvas.edge_label");
    if (edgeLabel.getAttribute("aria-label") !== labelName) edgeLabel.setAttribute("aria-label", labelName);
    const placeholder = t("canvas.options.edge_label_placeholder");
    if (edgeLabel.placeholder !== placeholder) edgeLabel.placeholder = placeholder;
    setTooltip(edgeLabel, labelName);
    readEdgeLabel();
    element.setAttribute("aria-label", t("canvas.options"));
    if (more) {
      more.setAttribute("aria-label", t("canvas.options.more"));
      setTooltip(more, t("canvas.options.more"));
    }
  };

  const sync = (): void => {
    if (lifetime.closed) return;
    const mode = canvasOptionsMode(ctx.tool(), ctx.chosen(), writing !== null, ctx.edges?.() ?? 0);
    const withBeside = ctx.activeCard?.() === true;
    const simple = ctx.simple?.() === true;
    const oneEdge = mode === "edge" && (ctx.edge?.() ?? null) !== null;
    if (mode !== shown) {
      // Un'altra riga: il rialzo della penna e i menu della riga di prima si
      // chiudono (passando fra Penna, Evidenziatore e Gomma la riga resta).
      closeMenus();
      shown = mode;
      shownBeside = withBeside;
      shownSimple = simple;
      shownEdge = oneEdge;
      paint();
      bar.setItems(itemsFor(mode, withBeside));
      rove();
      return;
    }
    if (withBeside !== shownBeside || simple !== shownSimple || oneEdge !== shownEdge) {
      // La stessa riga, con o senza «Apri a lato per questo», intera o
      // ridotta, con un filo o più: i menu restano.
      shownBeside = withBeside;
      shownSimple = simple;
      shownEdge = oneEdge;
      paint();
      bar.setItems(itemsFor(mode, withBeside));
      rove();
      return;
    }
    paint();
    rove();
  };

  return {
    element,
    bar,
    get mode() {
      return shown ?? canvasOptionsMode(ctx.tool(), ctx.chosen(), writing !== null, ctx.edges?.() ?? 0);
    },
    sync,
    setWriting(items) {
      writing = items && items.length > 0 ? items : null;
      // La barra di prima va via anche se la riga resta «in scrittura».
      if (shown === "writing") shown = null;
      sync();
    },
    openColorMenu,
    openAlignMenu,
    closeMenus,
  };
}
