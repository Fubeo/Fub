// L'editor del disegno: la selezione avanzata. Un pezzo di createDrawEditor
// (`../editor.ts`): lavora sul contesto che i pezzi condividono.

import { suggerimento, tastoCheVale } from "./tasto-che-vale";
import type { MenuItem } from "../../../../ui/menu";
import { keyOf } from "../../describe";
import { plural, t, type DrawKey } from "../../strings";
import { gesture as asGesture } from "../edit";
import { isGroup, nodeOf } from "../arrange";
import { repenOps, type Repen } from "../repen";
import { screenBox, toScreen } from "../../view";
import type { Unit } from "../hit";
import { outsideTree } from "../hit/unit";
import { flagged, flagOps, hasLikeness, inverseOf, nodesOf, similarTo, type Flag, type Likeness } from "../selecting";
import { copiedStyle } from "./clipboard-commands";
import { COPY_STYLE_BINDING, PASTE_STYLE_BINDING } from "./constants";
import type { EditorContext } from "./context";

/// Le voci di «Seleziona simili», nell'ordine del menu.
const LIKENESSES: ReadonlyArray<{ readonly by: Likeness; readonly label: DrawKey }> = [
  { by: "fill", label: "draw.select.same_fill" },
  { by: "stroke", label: "draw.select.same_stroke" },
  { by: "width", label: "draw.select.same_width" },
  { by: "kind", label: "draw.select.same_kind" },
  { by: "tool", label: "draw.select.same_tool" },
  { by: "layer", label: "draw.select.same_layer" },
];

/// Il menu del clic destro sul foglio: le voci, la riga degli appunti in
/// cima e le voci che si trovano scrivendo.
export interface PointMenu {
  readonly items: MenuItem[];
  readonly clipboard: MenuItem[];
  readonly searchable: MenuItem[];
}

/// Ciò che la selezione avanzata dà agli altri pezzi dell'editor.
export interface SelectionCommandsContext {
  /// Quando il menu della selezione si è aperto dalla tastiera.
  keyedMenu: number;
  menuPoint: () => MouseEvent;
  flagSelection: (flag: Flag) => void;
  /// Sceglie tutto, il resto, o i simili per `by`: le voci del menu della
  /// selezione, e della barra fluttuante.
  selectAll: () => void;
  /// «Sblocca tutto» o «Mostra tutto»: gli oggetti che si vedono e si cambiano
  /// (`flagged`), in un passo, poi la selezione. Il Disegno completo lo usa
  /// per le sue voci di ≡ › Oggetto.
  unflagAll: (flag: Flag) => void;
  /// Quanti oggetti «Sblocca tutto» e «Mostra tutto» troverebbero adesso; zero
  /// se il disegno non si cambia (il «+» mostra le sue azioni solo se ce ne sono).
  flaggedCounts: () => { readonly locked: number; readonly hidden: number };
  /// Prepara ciò che le proprietà chiedono di tutto il disegno: i conti di
  /// `flaggedCounts` e i vicini della scelta. Vero se era già pronto, o se
  /// adesso non serve a nessuno.
  warmProperties: () => boolean;
  toggleRow: (key: string, flag: Flag) => void;
  selectionItems: () => MenuItem[];
  /// Le stesse voci divise per il posto dove abitano, coi nomi delle sezioni:
  /// il foglio «Tutto per questa scelta» del Design (T15).
  selectionGroups: () => { readonly title: string; readonly items: readonly MenuItem[] }[];
  /// Sceglie gli oggetti simili a quelli scelti, per uno o più criteri
  /// insieme (`SAME`: «Scegli quelli uguali» del Design).
  selectSimilar: (by: Likeness | readonly Likeness[]) => void;
  /// Sceglie tutto il resto.
  invertSelection: () => void;
  pointMenu: () => PointMenu;
  /// Ripenna i tratti a penna scelti con `change`, in un passo di Annulla
  /// (P10). Falso, e non dice niente, se fra gli scelti non ce n'è uno.
  repenSelection: (change: Repen) => boolean;
}

/// Monta la selezione avanzata.
export function installSelectionCommands(ctx: EditorContext): void {
  const {
    has, surface, editable, isolatedNode, currentIndex, newIds, announce, announceSelection, selectedUnits, outlineNow, describeNode, renameSelection, commit, select,
    leaveIsolation, isolable, isolateSelection, cancelGesture, cursorPoint, boundsOf, arranging,
    arrange
  } = ctx;
  /// Quanti oggetti bloccati e quanti nascosti «Sblocca tutto» e «Mostra
  /// tutto» troverebbero, per la scena dell'indice. Contarli gira tutto il
  /// disegno, e il Design rilegge le voci a ogni scelta: in un disegno di
  /// decine di migliaia di oggetti si contano una volta per scena. Ogni
  /// modifica rifà la scena e quindi l'indice, e così isolare un gruppo.
  const flagCounts = new WeakMap<object, { readonly locked: number; readonly hidden: number }>();
  const countFlagged = (model: NonNullable<typeof ctx.engine.model>): { readonly locked: number; readonly hidden: number } => {
    const index = currentIndex();
    let counts = flagCounts.get(index);
    if (counts === undefined) {
      counts = { locked: flagged(model, isolatedNode(), "locked").length, hidden: flagged(model, isolatedNode(), "hidden").length };
      flagCounts.set(index, counts);
    }
    return counts;
  };
  ctx.warmProperties = (): boolean => {
    const model = ctx.engine.model;
    if (model === null || ctx.panel.element.hidden || !has("selection") || !editable()) return true;
    const index = currentIndex();
    if (flagCounts.has(index)) return true;
    countFlagged(model);
    const first = selectedUnits()[0];
    if (first !== undefined) index.siblings(first);
    return false;
  };
  // --- La selezione avanzata -------------------------------------------------

  ctx.keyedMenu = -Infinity;

  /// Dove si apre dalla tastiera il menu della selezione: sotto la
  /// selezione, o al cursore del foglio, dentro il foglio.
  const menuPoint = (): MouseEvent => {
    const rect = surface.getBoundingClientRect();
    const bounds = boundsOf(selectedUnits());
    // Sotto la selezione come si vede, anche sul foglio girato.
    const box = bounds === null ? null : screenBox(ctx.camera, bounds);
    const [sx, sy] = box === null ? toScreen(ctx.camera, cursorPoint()) : [box.min[0], box.max[1]];
    const x = Math.min(Math.max(sx, 0), rect.width);
    const y = Math.min(Math.max(sy, 0), rect.height);
    return new MouseEvent("contextmenu", { clientX: rect.left + x, clientY: rect.top + y });
  };
  ctx.menuPoint = menuPoint;

  /// Sceglie tutto ciò che si sceglie: nel gruppo isolato, o in cima.
  const selectAll = (): void => {
    cancelGesture();
    select(currentIndex().units.map((unit) => unit.key));
    announceSelection();
  };

  /// Sceglie tutto il resto: di un gruppo con un oggetto scelto, gli altri.
  const invertSelection = (): void => {
    cancelGesture();
    select(inverseOf(currentIndex(), selectedUnits()).map((unit) => unit.key));
    announceSelection();
  };

  /// Sceglie gli oggetti simili a quelli scelti per `by`, a ogni profondità.
  const selectSimilar = (by: Likeness | readonly Likeness[]): void => {
    const model = ctx.engine.model;
    const similar = model === null ? null : similarTo(model, currentIndex(), selectedUnits(), by);
    if (similar === null) {
      announce(t(ctx.selection.length === 0 ? "draw.selection.empty" : by === "tool" ? "draw.select.same_tool.none" : "draw.select.same.missing"));
      return;
    }
    cancelGesture();
    select(similar.map((unit) => unit.key));
    announceSelection();
  };

  ctx.selectAll = selectAll;
  ctx.invertSelection = invertSelection;
  ctx.selectSimilar = selectSimilar;

  /// Blocca o nasconde gli oggetti scelti, in un passo: non si scelgono più,
  /// o non si vedono più, e la selezione si svuota.
  const flagSelection = (flag: Flag): void => {
    const units = arranging("flags");
    if (units === null) return;
    const model = ctx.engine.model!;
    const arranged = flagOps(nodesOf(model, units), flag, true, newIds());
    if (arrange(flag === "locked" ? "draw.action.lock" : "draw.action.hide", arranged) !== null) {
      const count = arranged.keys.length;
      announce(flag === "locked" ? plural(count, "draw.locked.one", "draw.locked.other") : plural(count, "draw.hidden.one", "draw.hidden.other"));
    }
  };
  ctx.flagSelection = flagSelection;

  /// «Sblocca tutto» e «Mostra tutto»: gli oggetti bloccati, o nascosti, che
  /// si vedono e si cambiano, nel gruppo isolato o in tutto il disegno; poi
  /// sono loro la selezione, quelli che si scelgono.
  const unflagAll = (flag: Flag): void => {
    if (!has("flags") || !editable()) return;
    const model = ctx.engine.model;
    if (model === null) return;
    const nodes = flagged(model, isolatedNode(), flag);
    if (nodes.length === 0) {
      announce(t(flag === "locked" ? "draw.unlocked.none" : "draw.shown.none"));
      return;
    }
    cancelGesture();
    if (arrange(flag === "locked" ? "draw.action.unlock" : "draw.action.show", flagOps(nodes, flag, false, newIds())) !== null) {
      announce(flag === "locked" ? plural(nodes.length, "draw.unlocked.one", "draw.unlocked.other") : plural(nodes.length, "draw.shown.one", "draw.shown.other"));
    }
  };
  ctx.unflagAll = unflagAll;
  ctx.flaggedCounts = () => {
    const model = ctx.engine.model;
    return has("flags") && editable() && model !== null ? countFlagged(model) : { locked: 0, hidden: 0 };
  };

  /// Un segno dell'albero, o Ctrl+Maiusc+L e H sulla sua riga attiva: blocca
  /// o sblocca, nasconde o mostra il livello o l'oggetto di chiave `key`. La
  /// selezione resta, meno ciò che non si sceglie più.
  const toggleRow = (key: string, flag: Flag): void => {
    const model = ctx.engine.model;
    const outlined = outlineNow().byKey.get(key);
    if (model === null || outlined === undefined || !editable()) return;
    if (outlined.item.role === "layer") {
      const layer = currentIndex().layers.find((each) => keyOf(each) === key);
      if (layer === undefined || !has("layers")) return;
      const on = flag === "locked" ? !layer.locked : !layer.hidden;
      cancelGesture();
      // Col Completo del motore acceso l'occhio e il lucchetto passano dal motore (K6 T15, giro 4).
      ctx.layerWrite(ctx.layerFlag(layer, flag === "locked" ? "locked" : "hidden", on, false));
      return;
    }
    if (!has("flags")) return;
    if (outsideTree(outlined.item)) {
      announce(t("draw.reason.bodyPiece"));
      return;
    }
    const node = nodeOf(model, outlined.item);
    const on = node.details?.[flag] !== true;
    // Il nome senza lo stato di prima: lo stato nuovo lo dice l'annuncio.
    const name = describeNode(outlined, currentIndex().get(key) ?? undefined, false);
    cancelGesture();
    const label: DrawKey = flag === "locked" ? (on ? "draw.action.lock" : "draw.action.unlock") : on ? "draw.action.hide" : "draw.action.show";
    const said: DrawKey = flag === "locked" ? (on ? "draw.object.locked" : "draw.object.unlocked") : on ? "draw.object.hidden" : "draw.object.shown";
    if (commit(label, asGesture(flagOps([node], flag, on, newIds()).ops)) !== null) announce(t(said, { name }));
  };
  ctx.toggleRow = toggleRow;

  /// Le voci della selezione avanzata, a gruppi: gli appunti e lo stile,
  /// scegliere tutto e il resto, i simili, rinominare, bloccare e nascondere,
  /// sbloccare e mostrare tutto, isolare. Una voce che adesso non serve è
  /// spenta e dice perché.
  const selectionParts = () => {
    const model = ctx.engine.model;
    const index = currentIndex();
    const units = selectedUnits();
    const canEdit = editable();
    const none = units.length === 0;
    const empty = index.units.length === 0;
    const unselected = none ? { description: t("draw.selection.empty") } : {};
    const clipboard: MenuItem[] = [
      { label: t("draw.cut"), ...suggerimento(ctx, "Mod-x"), disabled: !canEdit || none, ...(canEdit ? unselected : {}), run: () => ctx.clipboardCommand("cut") },
      { label: t("draw.copy"), ...suggerimento(ctx, "Mod-c"), disabled: none, ...unselected, run: () => ctx.clipboardCommand("copy") },
      { label: t("draw.paste"), ...suggerimento(ctx, "Mod-v"), disabled: !canEdit, run: () => void ctx.pasteFromMenu(false) },
      { label: t("draw.paste.in_place"), ...suggerimento(ctx, "Mod-Shift-v"), disabled: !canEdit, run: () => void ctx.pasteFromMenu(true) },
    ];
    const styles: MenuItem[] = [];
    if (has("style")) {
      const pastable = canEdit && !none && copiedStyle !== null;
      const copyKey = tastoCheVale(ctx, COPY_STYLE_BINDING);
      const why = copiedStyle === null ? (copyKey === null ? t("draw.style.empty.menu") : t("draw.style.empty", { key: copyKey.scritta })) : t("draw.selection.empty");
      styles.push(
        { label: t("draw.style.copy"), separator: true, ...suggerimento(ctx, COPY_STYLE_BINDING), disabled: none, ...unselected, run: () => ctx.copyStyle() },
        { label: t("draw.style.paste"), ...suggerimento(ctx, PASTE_STYLE_BINDING), disabled: !pastable, ...(canEdit && !pastable ? { description: why } : {}), run: () => ctx.pasteStyle() },
      );
    }
    const selectAllItem: MenuItem = { label: t("draw.select.all"), separator: true, ...suggerimento(ctx, "Mod-a", "select.all"), disabled: empty, run: () => selectAll() };
    const invert: MenuItem = { label: t("draw.select.invert"), disabled: empty, run: () => invertSelection() };
    const likenesses = LIKENESSES.filter(({ by }) => by !== "layer" || has("layers"));
    const similar = likenesses.map(({ by, label }, at): MenuItem => {
      const usable = model !== null && !none && hasLikeness(model, index, units, by);
      const why: DrawKey = none ? "draw.selection.empty" : by === "tool" ? "draw.select.same_tool.none" : "draw.select.same.missing";
      return { label: t(label), separator: at === 0, disabled: !usable, ...(usable ? {} : { description: t(why) }), run: () => selectSimilar(by) };
    });
    const rename: MenuItem[] = [];
    if (has("layers")) {
      // F2 sul foglio scrive un testo, o l'etichetta di una forma chiusa: per
      // loro il tasto non vale.
      const lone = units.length === 1;
      rename.push({
        label: t("draw.rename"),
        separator: true,
        ...(lone ? suggerimento(ctx, "F2") : {}),
        disabled: !canEdit || !lone,
        ...(canEdit && !lone ? { description: t("draw.rename.none") } : {}),
        run: () => renameSelection(),
      });
    }
    const counts = canEdit && model !== null ? countFlagged(model) : null;
    const locked = counts?.locked ?? 0;
    const hidden = counts?.hidden ?? 0;
    const unlockable = locked > 0;
    const showable = hidden > 0;
    const flags: MenuItem[] = [
      {
        label: t("draw.lock"),
        separator: true,
        ...suggerimento(ctx, "Mod-Shift-l", "object.lock"),
        disabled: !canEdit || none,
        ...(canEdit && none ? { description: t("draw.selection.empty") } : {}),
        run: () => flagSelection("locked"),
      },
      {
        label: t("draw.hide"),
        ...suggerimento(ctx, "Mod-Shift-h", "object.hide"),
        disabled: !canEdit || none,
        ...(canEdit && none ? { description: t("draw.selection.empty") } : {}),
        run: () => flagSelection("hidden"),
      },
    ];
    const unflags: MenuItem[] = [
      { label: t("draw.unlock_all"), disabled: !unlockable, ...(canEdit && !unlockable ? { description: t("draw.unlocked.none") } : {}), run: () => unflagAll("locked") },
      { label: t("draw.show_all"), disabled: !showable, ...(canEdit && !showable ? { description: t("draw.shown.none") } : {}), run: () => unflagAll("hidden") },
    ];
    // Un'istanza scelta da sola apre il suo simbolo.
    const lone = units.length === 1 ? units[0]! : null;
    const single = lone !== null && isolable(lone);
    const isolate: MenuItem[] = !has("selection") ? [] : [{
      label: t(lone?.role === "instance" ? "draw.symbol.edit" : "draw.isolate"),
      separator: true,
      ...suggerimento(ctx, "Mod-Enter"),
      disabled: !single,
      ...(single ? {} : { description: t("draw.isolate.none") }),
      run: () => isolateSelection(),
    }];
    const isolated = isolatedNode();
    if (isolated !== null) isolate.push({ label: t(isolated.details?.role === "symbol" ? "draw.isolate.exit.symbol" : "draw.isolate.exit"), hint: "Esc", run: () => leaveIsolation(false) });
    return { none, canEdit, clipboard, styles, selectAllItem, invert, similar, rename, flags, unflags, isolate, locked, hidden };
  };

  /// Le voci della selezione avanzata tutte in fila, per il menu della barra.
  const selectionItems = (): MenuItem[] => {
    const parts = selectionParts();
    return [
      ...parts.clipboard,
      ...parts.styles,
      parts.selectAllItem,
      parts.invert,
      ...parts.similar,
      ...parts.rename,
      ...parts.flags,
      ...parts.unflags,
      ...parts.isolate,
    ];
  };
  ctx.selectionItems = selectionItems;

  ctx.selectionGroups = () => {
    const parts = selectionParts();
    return [
      { title: t("draw.design.allfor.clipboard"), items: parts.clipboard },
      { title: t("draw.design.allfor.styles"), items: parts.styles },
      { title: t("draw.design.allfor.select"), items: [parts.selectAllItem, parts.invert, ...parts.similar] },
      { title: t("draw.design.allfor.name"), items: parts.rename },
      { title: t("draw.design.allfor.flags"), items: [...parts.flags, ...parts.unflags] },
      { title: t("draw.design.allfor.isolate"), items: parts.isolate },
    ].filter((group) => group.items.length > 0);
  };

  /// Le voci per disporre ciò che è scelto, come nel simulatore: duplicare ed
  /// eliminare, l'ordine e l'allineamento in un sottomenu, raggruppare, o
  /// separare il gruppo scelto da solo. Ci sono col disegno che si scrive e
  /// la parte «Disponi» del livello.
  const arrangeParts = (): MenuItem[] => {
    if (!has("arrange") || !editable()) return [];
    const units = selectedUnits();
    const lone = units.length === 1 ? units[0]! : null;
    const regroup: MenuItem = lone !== null && isGroup(lone)
      ? { label: t("draw.ungroup"), ...suggerimento(ctx, "Mod-Shift-g", "object.ungroup"), run: () => ctx.ungroupSelection() }
      : {
          label: t("draw.group"),
          ...suggerimento(ctx, "Mod-g", "object.group"),
          disabled: units.length < 2,
          ...(units.length < 2 ? { description: t("draw.group.few") } : {}),
          run: () => ctx.groupSelection(),
        };
    return [
      { label: t("draw.duplicate"), ...suggerimento(ctx, "Mod-d", "edit.duplicate"), run: () => ctx.duplicateSelection() },
      { label: t("draw.delete.short"), ...suggerimento(ctx, "Delete"), danger: true, run: () => ctx.deleteSelection() },
      { label: t("draw.order"), separator: true, submenu: true, items: ctx.orderItems() },
      { label: t("draw.align"), submenu: true, items: ctx.alignItems() },
      regroup,
    ];
  };

  /// Il menu del clic destro sul foglio. Senza niente di scelto le sole voci
  /// che adesso fanno qualcosa, come nel simulatore: uscire dal gruppo
  /// isolato, incollare, scegliere tutto o il contrario, sbloccare e mostrare
  /// tutto col numero degli oggetti, la griglia, vedere tutto il disegno.
  /// Con una selezione Taglia, Copia e Incolla stanno nella riga in cima, poi
  /// le sue voci, nell'ordine del simulatore: duplicare, eliminare, l'ordine,
  /// l'allineamento, raggruppare; lo stile e i simili in un sottomenu;
  /// mostrare la selezione; bloccare, nascondere, isolare. Il resto si trova
  /// scrivendo.
  const pointMenu = (): PointMenu => {
    const parts = selectionParts();
    const searchable = [parts.invert, ...parts.rename, ...parts.unflags].map((item) => ({ ...item, separator: false }));
    if (parts.none) {
      const [, , paste, inPlace] = parts.clipboard;
      const isolated = isolatedNode();
      const leave: MenuItem[] = isolated === null ? [] : [parts.isolate[parts.isolate.length - 1]!].map((item) => ({ ...item, separator: false }));
      const [unlockAll, showAll] = parts.unflags;
      const counted: MenuItem[] = [
        ...(parts.locked > 0 ? [{ ...unlockAll!, label: t("draw.unlock_all.count", { count: parts.locked }), ...suggerimento(ctx, "Mod-Shift-l", "object.unlockAll") }] : []),
        ...(parts.hidden > 0 ? [{ ...showAll!, label: t("draw.show_all.count", { count: parts.hidden }), ...suggerimento(ctx, "Mod-Shift-h", "object.showAll") }] : []),
      ];
      const grid: MenuItem[] = has("grid")
        ? [{ label: t("draw.grid.show"), separator: true, choice: "checkbox", checked: ctx.grid.shown, ...suggerimento(ctx, "#"), run: () => ctx.changeGrid({ ...ctx.grid, shown: !ctx.grid.shown }) }]
        : [];
      const items = [
        ...leave,
        { ...paste!, separator: true },
        inPlace!,
        { ...parts.selectAllItem, separator: true },
        { ...parts.invert, separator: false },
        ...counted,
        ...grid,
        { label: t("draw.fit"), separator: true, ...suggerimento(ctx, "Shift-1"), run: () => ctx.fit() },
      ].filter((item) => !item.disabled);
      return {
        items: items.map((item, at) => (at === 0 ? { ...item, separator: false } : item)),
        clipboard: [],
        searchable: [...parts.rename, ...parts.unflags.filter((item) => item.disabled)].map((item) => ({ ...item, separator: false })),
      };
    }
    const arranging = arrangeParts();
    const items: MenuItem[] = [
      ...arranging,
      ...parts.styles.map((item, at) => (at === 0 ? { ...item, separator: arranging.length > 0 } : item)),
      {
        label: t("draw.select.same"),
        separator: parts.styles.length === 0 && arranging.length > 0,
        submenu: true,
        items: parts.similar.map((item) => ({ ...item, separator: false })),
      },
      { label: t("draw.fit.selection"), separator: true, ...suggerimento(ctx, "Shift-2"), run: () => ctx.fitSelection() },
      ...parts.flags,
      ...parts.isolate,
    ];
    // La riga in cima non dice perché una voce è spenta: ci stanno quelle che
    // valgono, e Incolla nello stesso punto, che non ci sta, si trova scrivendo.
    const [cut, copy, paste, inPlace] = parts.clipboard;
    return {
      items,
      clipboard: [cut!, copy!, paste!].filter((item) => !item.disabled),
      searchable: [inPlace!, { ...parts.selectAllItem, separator: false }, ...searchable],
    };
  };
  ctx.pointMenu = pointMenu;






  /// I tratti a penna fra `units`, anche dentro i loro gruppi e collegamenti.
  const strokesIn = (units: readonly Unit[]): Unit[] =>
    units.flatMap((unit) => (unit.role === "group" || unit.role === "link" ? strokesIn(currentIndex().children(unit)) : ctx.holdsPenStroke(unit) ? [unit] : []));

  /// Ripenna (P10): i tratti scelti si ridisegnano dai loro campioni. La
  /// selezione resta quella, coi nomi nuovi di chi ne riceve uno.
  function repenSelection(change: Repen): boolean {
    if (!editable() || ctx.engine.model === null) return false;
    const chosen = selectedUnits();
    const strokes = strokesIn(chosen);
    if (strokes.length === 0) return false;
    cancelGesture();
    const done = repenOps(ctx.engine.model, strokes, change, newIds());
    const kept = done.kept === 0 ? "" : ` ${plural(done.kept, "draw.repen.kept.one", "draw.repen.kept.other")}`;
    if (done.ops.length === 0) {
      announce(`${t("draw.unchanged")}${kept}`);
      return true;
    }
    const renamed = new Map(strokes.map((unit, at) => [unit.key, done.keys[at]!]));
    const keys = chosen.map((unit) => renamed.get(unit.key) ?? unit.key);
    if (arrange("draw.action.repen", { ops: done.ops, keys }) !== null) announce(`${plural(done.changed, "draw.repenned.one", "draw.repenned.other")}${kept}`);
    return true;
  }
  ctx.repenSelection = repenSelection;
}
