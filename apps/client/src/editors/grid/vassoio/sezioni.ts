// Le voci del vassoio del foglio di calcolo: le sezioni del simulatore
// (`xlBarSpec`, `PLAN-ui/src/xlsx-bar.js`) voce per voce, con gli stessi id,
// nomi, icone, priorità e larghezze, e il loro comportamento.
//
// È l'unico posto dove le voci prendono il comportamento: `vassoio.ts` monta
// la barra del kit con lo spec che esce di qui e non sa che cosa fa una
// voce. Ogni voce dà il comando che `crates/fub-format-xlsx/tests/fixtures/
// vassoio.tsv` le assegna (il giro su disco lo prova il provider), oppure
// apre la finestra che lo chiede come fa oggi il nastro con lo stesso
// comando (`ribbon/tabs/*.ts`): i riquadri della cornice arriveranno dopo.
//
// Lo stato delle voci si legge dal motore a ogni aggiornamento: premute
// dallo stile della cella e dalla vista del foglio, spente col perché che il
// motore dà a quel comando (`commandUnavailable`, che in sola lettura spegne
// soltanto i comandi che cambiano la cartella). Una voce il cui comando la
// cartella non serve non si vede, come nel nastro.
import type { GridCommandState } from "../../../host/contract";
import {
  OF_FILL,
  OF_INK,
  officeColors,
  officeList,
  type OfficeBarSpec,
  type OfficeControlSpec,
  type OfficeItemSpec,
  type OfficeListEntry,
  type OfficeZoomBoxHandle,
} from "../../../kit/office-bar";
import type { Lifetime } from "../../../ui/lifetime";
import type { MenuItem } from "../../../ui/menu";
import { commandUnavailable, OWN_DIALOGS } from "../palette/commands";
import { tableLook, TABLE_FAMILIES } from "../ribbon/palette";
import type { RibbonEngine } from "../ribbon/ribbon";
import { t as ribbonT, type RibbonKey } from "../ribbon/strings";
import { FUNCTIONS, functionEntries, NUMBER_FORMATS, numberFormatOf, SYMBOLS, type MenuEntry, type RibbonView } from "../ribbon/tabs/base";
import { conditionalMenu, TAB_COLORS } from "../ribbon/tabs/home";
import { t, type TrayKey } from "./strings";
import { openGridZoom, type ZoomEngine } from "./zoom";

/** Ciò che le voci chiedono a chi monta il vassoio. */
export interface TrayContext {
  readonly engine: RibbonEngine;
  /** La vita del vassoio: un lavoro che arriva dopo la sua fine non tocca niente. */
  readonly life: Lifetime;
  /** La vista di adesso, letta dal motore (`vista.ts`). */
  view(): RibbonView;
  /** Rilegge lo stato e ridisegna le voci. */
  refresh(): void;
  /**
   * Dà il comando `id` con `params` come lo dà un pulsante del nastro: dalla
   * tavolozza dei fogli (`GridPalette.give`), che mostra il risultato di un
   * comando che legge.
   */
  give(id: string, params?: string): boolean;
  /** Apre la riga Trova (`trova.ts`), se il motore la sa servire. */
  readonly find?: (replace: boolean) => void;
}

/** Il motore ha lo zoom con l'anteprima (`engine-zoom.ts`): la griglia sì, quelli finti non sempre. */
function zooms(engine: RibbonEngine): engine is RibbonEngine & ZoomEngine {
  return Boolean(engine.zoomPercent && engine.previewZoom && engine.commitZoom && engine.zoomTo && engine.zoom100 && engine.zoomSelection);
}

type Params = Readonly<Record<string, unknown>>;
type Spec = OfficeControlSpec<RibbonView>;
type Item = OfficeItemSpec<RibbonView>;

/** Una voce di menu del vassoio: come quelle del nastro, col testo già nella lingua della shell. */
interface Entry {
  readonly label: string;
  readonly id?: string;
  readonly params?: Params;
  readonly dialog?: string;
  readonly write?: string;
  readonly submenu?: () => readonly Entry[] | Promise<readonly Entry[]>;
  readonly requires?: readonly string[];
  readonly swatches?: readonly string[];
  readonly description?: string;
  readonly hint?: string;
  readonly danger?: boolean;
  readonly separator?: boolean;
  readonly checked?: boolean;
  readonly choice?: "radio" | "checkbox";
}

/** Le categorie di funzioni del simulatore (`XL_CATS`), coi nomi di `formulas.functions`. */
const CATEGORIES = ["MathTrig", "Statistical", "Logical", "Text", "DateTime"] as const;

/** Gli stili di tabella del menu: la famiglia Media, quella che si sceglie quasi sempre. */
const TABLE_STYLE_COUNT = TABLE_FAMILIES.find(({ family }) => family === "Medium")?.count ?? 28;

/** Le funzioni di Somma automatica, nell'ordine del simulatore. */
const SUMS: readonly { readonly fn: string; readonly key: TrayKey }[] = [
  { fn: "SUM", key: "sum.sum" },
  { fn: "AVERAGE", key: "sum.average" },
  { fn: "COUNT", key: "sum.count" },
  { fn: "MAX", key: "sum.max" },
  { fn: "MIN", key: "sum.min" },
];

/** I bordi del menu, coi nomi dei preset di `home.borders`. */
const BORDERS: readonly ({ readonly preset: string; readonly key: TrayKey; readonly hint?: string } | null)[] = [
  { preset: "bottom", key: "bord.bottom" },
  { preset: "top", key: "bord.top" },
  { preset: "left", key: "bord.left" },
  { preset: "right", key: "bord.right" },
  null,
  { preset: "none", key: "bord.none", hint: "Ctrl Maiusc -" },
  { preset: "all", key: "bord.all" },
  { preset: "outside", key: "bord.outside", hint: "Ctrl Maiusc 7" },
  { preset: "thickOutside", key: "bord.thick" },
  null,
  { preset: "doubleBottom", key: "bord.bottom2" },
  { preset: "thickBottom", key: "bord.bottomThick" },
  { preset: "topBottom", key: "bord.topbottom" },
];

/** Una scorciatoia del simulatore nella lingua della shell: «Maiusc» è il solo nome di tasto che cambia. */
const keyOf = (key: string): string => key.replace("Maiusc", t("key.shift"));

/** Il perché senza il punto finale: la barra lo dice come «Nome: perché.». */
const bare = (reason: string): string => reason.replace(/[.。]\s*$/, "");

/** Il nome di uno stile di tabella della famiglia Media, come lo dice il nastro. */
const tableStyleName = (n: number): string =>
  ribbonT("ribbon.gallery.table_style", { family: ribbonT("ribbon.gallery.medium"), n });

export function traySpec(ctx: TrayContext): OfficeBarSpec<RibbonView> {
  const { engine } = ctx;

  // Lo stato dei comandi, riletto a ogni aggiornamento (`state`): le voci lo
  // chiedono per nome senza cercarlo ogni volta nell'elenco.
  let states = new Map<string, GridCommandState>();
  const readStates = (): void => {
    states = new Map(engine.commands().map((state) => [state.id, state]));
  };
  readStates();

  const served = (id: string): boolean => states.has(id);
  /** Perché il comando `id` non si può dare adesso, o `null`. */
  const why = (id: string): string | null => {
    const state = states.get(id);
    if (!state) return null;
    const reason = commandUnavailable(id, state, engine.writable?.() ?? true);
    return reason === null ? null : bare(reason);
  };
  /** La voce si vede se la cartella serve almeno uno dei suoi comandi. */
  const has =
    (...ids: string[]) =>
    (): boolean =>
      ids.some(served);
  /** La voce è spenta quando nessuno dei suoi comandi si può dare: col perché del primo. */
  const off =
    (...ids: string[]) =>
    (): string | false => {
      const mine = ids.filter(served);
      if (mine.length === 0) return false;
      const reasons = mine.map(why);
      return reasons.every((reason) => reason !== null) ? reasons[0]! : false;
    };

  const give = (id: string, params: Params = {}): void => {
    if (!ctx.life.closed) ctx.give(id, JSON.stringify(params));
  };
  /** Apre la finestra del comando `id` (`OWN_DIALOGS`), come il nastro. */
  const ask = (id: string, extra: Params = {}): void => {
    if (ctx.life.closed) return;
    const own = OWN_DIALOGS[id];
    if (typeof own === "string") engine.openDialog(own, JSON.stringify(extra));
    else if (Array.isArray(own)) engine.openDialog(own[0], JSON.stringify({ ...own[1], ...extra }));
    else give(id, extra);
  };

  // ── I menu ────────────────────────────────────────────────────────────

  const runEntry = (entry: Entry): void => {
    if (ctx.life.closed) return;
    if (entry.write !== undefined) engine.writeFormula(entry.write);
    else if (!entry.id) return;
    else if (entry.dialog) engine.openDialog(entry.dialog, JSON.stringify(entry.params ?? {}));
    else give(entry.id, entry.params);
  };

  /**
   * Le voci che la cartella serve, come le vuole il menu della shell: le
   * stesse regole del menu del nastro (`kit/ribbon/ribbon.ts`). Il
   * separatore di una voce che non c'è passa alla prossima che c'è.
   */
  const menuItems = (entries: readonly Entry[]): MenuItem[] => {
    const items: MenuItem[] = [];
    let separate = false;
    for (const entry of entries) {
      separate ||= entry.separator === true;
      if ((entry.id !== undefined && !served(entry.id)) || !(entry.requires ?? []).every(served)) continue;
      const reason = entry.id ? why(entry.id) : null;
      const item: MenuItem = {
        label: entry.label,
        separator: separate && items.length > 0,
        disabled: reason !== null,
        description: reason ?? entry.description,
        hint: entry.hint,
        danger: entry.danger,
        swatches: entry.swatches,
        choice: entry.choice,
        checked: entry.checked,
      };
      const submenu = entry.submenu;
      items.push(
        submenu
          ? { ...item, submenu: true, items: async () => menuItems(await submenu()) }
          : { ...item, run: () => runEntry(entry) },
      );
      separate = false;
    }
    return items;
  };

  /** Una voce del nastro, col testo tradotto: il vassoio usa i suoi menu così come sono. */
  const fromRibbon = (entry: MenuEntry): Entry => {
    const submenu = entry.submenu;
    return {
      label: typeof entry.label === "string" ? ribbonT(entry.label as RibbonKey) : entry.label.raw,
      id: entry.id,
      params: entry.params,
      dialog: entry.dialog,
      write: entry.write,
      requires: entry.requires,
      swatches: entry.swatches,
      description: entry.description,
      separator: entry.separator,
      checked: entry.checked,
      choice: entry.choice,
      submenu: submenu ? async () => (await submenu()).map(fromRibbon) : undefined,
    };
  };

  /** Gli stili di tabella, col colore della riga d'intestazione nel tema della cartella. */
  const tableStyles = (id: string, params: (style: string) => Params): readonly Entry[] => {
    const theme = ctx.view().theme;
    return Array.from({ length: TABLE_STYLE_COUNT }, (_, at) => {
      const style = `TableStyleMedium${at + 1}`;
      const fill = tableLook(style, theme).headerFill;
      return { label: tableStyleName(at + 1), id, params: params(style), swatches: fill ? [fill] : undefined };
    });
  };

  // ── Le voci ricorrenti ────────────────────────────────────────────────

  /** Un pulsante che dà un comando, coi parametri letti al clic. */
  const command = (spec: Omit<Spec, "when" | "off" | "run">, id: string, params: () => Params = () => ({})): Spec => ({
    ...spec,
    when: has(id),
    off: off(id),
    run: () => give(id, params()),
  });

  /** Un pulsante premuto o no: il clic manda lo stato opposto (`{ on }`). */
  const toggle = (spec: Omit<Spec, "when" | "off" | "run" | "on">, id: string, on: (view: RibbonView) => boolean, extra: () => Params = () => ({})): Spec => ({
    ...spec,
    when: has(id),
    off: off(id),
    on,
    run: () => give(id, { ...extra(), on: !on(ctx.view()) }),
  });

  /** Un pulsante che apre la finestra del suo comando. */
  const dialog = (spec: Omit<Spec, "when" | "off" | "run">, id: string): Spec => ({
    ...spec,
    when: has(id),
    off: off(id),
    run: () => ask(id),
  });

  /** Somma automatica: il clic somma, la freccia sceglie la funzione. */
  const sum = (id: string): Spec => ({
    id,
    name: t("sum"),
    key: "Alt =",
    icon: "sigma",
    pri: 7,
    when: has("formulas.autoSum"),
    off: off("formulas.autoSum"),
    run: () => give("formulas.autoSum", { function: "SUM" }),
    arrow: (anchor) => {
      const entries: OfficeListEntry[] = SUMS.map(({ fn, key }) => ({
        t: t(key),
        d: fn,
        run: () => give("formulas.autoSum", { function: fn }),
      }));
      if (served("formulas.insertFunction")) {
        entries.push("-", { t: t("sum.more"), hint: keyOf("Maiusc F3"), run: () => ask("formulas.insertFunction") });
      }
      officeList(anchor, entries, { label: t("sum"), w: 232, keep: true });
    },
  });

  const style = (view: RibbonView) => view.style;
  const numberFormat = (view: RibbonView): string | null => numberFormatOf(style(view)?.number_format);
  /** Valuta e percentuale si tolgono come nel simulatore: premute, tornano a Generale. */
  const formatToggle = (spec: Omit<Spec, "when" | "off" | "run" | "on">, id: string, format: string): Spec => ({
    ...spec,
    when: has(id),
    off: off(id),
    on: (view) => numberFormat(view) === format,
    run: () => (numberFormat(ctx.view()) === format ? give("home.numberFormat", { format: "General" }) : give(id)),
  });

  const horizontal = (id: string, cmd: string, name: TrayKey, icon: string, value: string, pri: number): Spec =>
    command({ id, name: t(name), icon, pri, on: (view) => style(view)?.horizontal === value }, cmd);
  const vertical = (id: string, cmd: string, name: TrayKey, icon: string, value: string): Spec =>
    command({ id, name: t(name), icon, pri: 2, on: (view) => (style(view)?.vertical ?? "bottom") === value }, cmd);

  // L'ultimo colore scelto: il clic sul pulsante lo rimette (come il nastro,
  // che parte dagli stessi due).
  let lastInk = "#C00000";
  let lastFill = "#FFFF00";
  const colors = (
    id: string,
    cmd: string,
    name: TrayKey,
    none: TrayKey,
    noneValue: string,
    palette: typeof OF_INK,
    look: Pick<Spec, "glyph" | "icon" | "pri">,
    last: () => string,
    remember: (color: string) => void,
  ): Spec => ({
    id,
    name: t(name),
    ...look,
    when: has(cmd),
    off: off(cmd),
    color: last,
    run: () => give(cmd, { color: last() }),
    arrow: (anchor) => {
      officeColors(anchor, {
        label: t(name),
        colors: palette,
        none: t(none),
        cur: last(),
        pick: (color) => {
          if (color) remember(color);
          give(cmd, { color: color || noneValue });
          ctx.refresh();
        },
      });
    },
  });

  // Il riquadro dello zoom aperto: segue lo zoom che cambia per altre strade
  // (la molla, Ctrl e la rotella) finché si vede.
  let zoomBox: OfficeZoomBoxHandle | null = null;

  const freezeMenu = (view: RibbonView): readonly Entry[] => {
    const frozen = view.sheet.frozen_rows > 0 || view.sheet.frozen_columns > 0;
    return [
      { label: t("freeze.sel"), description: t("freeze.sel.d"), id: "view.freezePanes" },
      { label: t("freeze.row"), id: "view.freezeTopRow" },
      { label: t("freeze.col"), id: "view.freezeFirstColumn" },
      ...(frozen ? [{ label: t("freeze.off"), id: "view.unfreezePanes", separator: true }] : []),
    ];
  };

  const inTable = (view: RibbonView) => ({ table: view.table?.name ?? "" });

  // ── Le sezioni ────────────────────────────────────────────────────────

  const home: readonly Item[] = [
    {
      id: "fmt",
      name: t("fmt"),
      w: 106,
      pri: 8,
      when: has("home.numberFormat"),
      off: off("home.numberFormat"),
      val: (view) => {
        const current = numberFormat(view);
        const known = NUMBER_FORMATS.find(({ format }) => format === current);
        return known ? ribbonT(known.key) : t("fmt.custom");
      },
      open: (anchor) => {
        const current = numberFormat(ctx.view());
        officeList(
          anchor,
          NUMBER_FORMATS.map(({ format, key }) => ({
            t: ribbonT(key),
            check: current === format,
            run: () => give("home.numberFormat", { format }),
          })),
          { label: t("fmt"), w: 240, keep: true },
        );
      },
    },
    formatToggle({ id: "cur", name: t("cur"), icon: "currency", pri: 6 }, "home.accounting", "Accounting"),
    formatToggle({ id: "pct", name: t("pct"), key: keyOf("Ctrl Maiusc 5"), icon: "percent", pri: 5 }, "home.percent", "Percentage"),
    command({ id: "dec+", name: t("dec+"), icon: "dec-more", pri: 3 }, "home.increaseDecimal"),
    command({ id: "dec-", name: t("dec-"), icon: "dec-less", pri: 3 }, "home.decreaseDecimal"),
    "|",
    toggle({ id: "b", name: t("b"), key: "Ctrl B", glyph: t("b.glyph"), pri: 9 }, "home.bold", (view) => style(view)?.bold === true),
    toggle({ id: "i", name: t("i"), key: "Ctrl I", glyph: t("i.glyph"), gcls: "i", pri: 8 }, "home.italic", (view) => style(view)?.italic === true),
    toggle(
      { id: "u", name: t("u"), key: "Ctrl U", glyph: t("u.glyph"), gcls: "u", pri: 6 },
      "home.underline",
      (view) => (style(view)?.underline ?? null) !== null,
    ),
    toggle({ id: "s", name: t("s"), key: "Ctrl 5", glyph: "ab", gcls: "s", pri: 1 }, "home.strikethrough", (view) => style(view)?.strike === true),
    "|",
    colors("ink", "home.fontColor", "ink", "ink.none", "auto", OF_INK, { glyph: "A", pri: 6 }, () => lastInk, (color) => (lastInk = color)),
    colors("fill", "home.fillColor", "fill", "fill.none", "none", OF_FILL, { icon: "bucket", pri: 7 }, () => lastFill, (color) => (lastFill = color)),
    {
      id: "bord",
      name: t("bord"),
      icon: "cell-borders",
      pri: 5,
      when: has("home.borders"),
      off: off("home.borders"),
      menu: () =>
        menuItems(
          BORDERS.flatMap((border, at) => {
            if (!border) return [];
            const separator = at > 0 && BORDERS[at - 1] === null;
            return [{ label: t(border.key), id: "home.borders", params: { preset: border.preset }, hint: border.hint && keyOf(border.hint), separator }];
          }),
        ),
    },
    "|",
    horizontal("al-l", "home.alignLeft", "al-l", "al-left", "start", 5),
    horizontal("al-c", "home.alignCenter", "al-c", "al-center", "center", 5),
    horizontal("al-r", "home.alignRight", "al-r", "al-right", "end", 4),
    vertical("va-t", "home.alignTop", "va-t", "al-top", "top"),
    vertical("va-m", "home.alignMiddle", "va-m", "al-mid", "center"),
    vertical("va-b", "home.alignBottom", "va-b", "al-bottom", "bottom"),
    toggle({ id: "wrap", name: t("wrap"), icon: "wrap", pri: 4 }, "home.wrapText", (view) => style(view)?.wrap === true),
    "|",
    {
      id: "cond",
      name: t("cond"),
      icon: "data-bars",
      pri: 6,
      when: has("home.conditionalFormat", "home.clearRules"),
      off: off("home.conditionalFormat", "home.clearRules"),
      // Le regole del nastro senza «Gestisci regole»: la voce del vassoio dà
      // soltanto i comandi della sua riga di `vassoio.tsv`.
      menu: () => menuItems(conditionalMenu().filter((entry) => entry.id !== "home.manageRules").map(fromRibbon)),
    },
    {
      id: "tstyle",
      name: t("tstyle"),
      icon: "table-style",
      pri: 5,
      when: has("home.formatAsTable"),
      off: off("home.formatAsTable"),
      menu: () => menuItems(tableStyles("home.formatAsTable", (style) => ({ style, header: true }))),
    },
    "|",
    {
      id: "ins",
      name: t("ins"),
      icon: "row-add",
      pri: 4,
      when: has("home.insertRows", "home.insertColumns", "home.insertCells", "home.insertSheet"),
      off: off("home.insertRows", "home.insertColumns", "home.insertCells", "home.insertSheet"),
      menu: () =>
        menuItems([
          { label: t("ins.rows"), id: "home.insertRows" },
          { label: t("ins.cols"), id: "home.insertColumns" },
          { label: t("ins.cells"), id: "home.insertCells", dialog: "insertCells" },
          { label: t("ins.sheet"), id: "home.insertSheet", separator: true },
        ]),
    },
    {
      id: "del",
      name: t("del"),
      icon: "trash",
      pri: 3,
      when: has("home.deleteRows", "home.deleteColumns", "home.deleteCells", "home.deleteSheet"),
      off: off("home.deleteRows", "home.deleteColumns", "home.deleteCells", "home.deleteSheet"),
      menu: () =>
        menuItems([
          { label: t("del.rows"), id: "home.deleteRows" },
          { label: t("del.cols"), id: "home.deleteColumns" },
          { label: t("del.cells"), id: "home.deleteCells", dialog: "deleteCells" },
          { label: t("del.sheet"), id: "home.deleteSheet", danger: true, separator: true },
        ]),
    },
    {
      id: "cells",
      name: t("cells"),
      icon: "cell-size",
      text: t("cells"),
      pri: 2,
      when: has("home.rowHeight", "home.autofitRowHeight", "home.hideRows", "sheet.rename", "sheet.tabColor"),
      menu: () =>
        menuItems([
          { label: t("cells.rowHeight"), id: "home.rowHeight", dialog: "rowHeight" },
          { label: t("cells.autoRow"), id: "home.autofitRowHeight" },
          { label: t("cells.colWidth"), id: "home.columnWidth", dialog: "columnWidth" },
          { label: t("cells.autoCol"), id: "home.autofitColumnWidth" },
          { label: t("cells.hideRows"), id: "home.hideRows", hint: "Ctrl 9", separator: true },
          { label: t("cells.hideCols"), id: "home.hideColumns", hint: "Ctrl 0" },
          { label: t("cells.showRows"), id: "home.unhideRows", hint: keyOf("Ctrl Maiusc 9") },
          { label: t("cells.showCols"), id: "home.unhideColumns", hint: keyOf("Ctrl Maiusc 0") },
          { label: t("cells.rename"), id: "sheet.rename", dialog: "renameSheet", separator: true },
          {
            label: t("cells.tab"),
            requires: ["sheet.tabColor"],
            submenu: () => [
              { label: t("cells.tab.none"), id: "sheet.tabColor", params: { color: "none" } },
              ...TAB_COLORS.map(({ key, hex }) => ({ label: ribbonT(key), id: "sheet.tabColor", params: { color: hex }, swatches: [hex] })),
            ],
          },
        ]),
    },
    "|",
    sum("sum"),
    {
      id: "sortf",
      name: t("sortf"),
      icon: "sort",
      pri: 6,
      when: has("data.sortAscending", "data.sortDescending", "data.filter", "data.clearFilter"),
      off: off("data.sortAscending", "data.sortDescending", "data.filter", "data.clearFilter"),
      menu: (view) =>
        menuItems([
          { label: t("sort.az"), id: "data.sortAscending" },
          { label: t("sort.za"), id: "data.sortDescending" },
          { label: t("filter"), id: "data.filter", hint: keyOf("Ctrl Maiusc L"), choice: "checkbox", checked: view.table?.filter_button === true, separator: true },
          { label: t("filter.clear"), id: "data.clearFilter" },
        ]),
    },
    {
      id: "clear",
      name: t("clear"),
      icon: "eraser",
      pri: 3,
      when: has("edit.clearAll", "edit.clearFormats", "edit.clearContents", "edit.clearComments"),
      off: off("edit.clearAll", "edit.clearFormats", "edit.clearContents", "edit.clearComments"),
      menu: () =>
        menuItems([
          { label: t("clear.all"), id: "edit.clearAll" },
          { label: t("clear.formats"), id: "edit.clearFormats" },
          { label: t("clear.content"), id: "edit.clearContents", hint: "Canc" },
          { label: t("clear.comments"), id: "edit.clearComments" },
        ]),
    },
    {
      id: "paint",
      name: t("paint"),
      icon: "painter",
      pri: 4,
      when: () => served("fub.pasteFrom") && engine.startPaint !== undefined,
      off: off("fub.pasteFrom"),
      // Il pennello è del motore (`engine-pennello.ts`): prende il formato
      // della cella attiva e lo posa sulla prossima selezione.
      on: () => engine.painting?.() === true,
      run: () => {
        engine.startPaint?.();
        engine.focus();
      },
    },
  ];

  const insert: readonly Item[] = [
    dialog({ id: "i-table", name: t("i-table"), text: t("i-table"), icon: "table", pri: 9 }, "insert.table"),
    command({ id: "i-chk", name: t("i-chk"), text: t("i-chk"), icon: "prop-checkbox", pri: 7 }, "insert.checkbox"),
    "|",
    dialog({ id: "i-fn", name: t("i-fn"), key: keyOf("Maiusc F3"), text: t("i-fn.text"), icon: "fn-add", pri: 8 }, "formulas.insertFunction"),
    {
      id: "i-sym",
      name: t("i-sym"),
      text: t("i-sym"),
      icon: "omega",
      pri: 5,
      when: has("insert.symbol"),
      off: off("insert.symbol"),
      open: (anchor) =>
        officeList(
          anchor,
          SYMBOLS.map((char) => ({ t: char, run: () => give("insert.symbol", { char }) })),
          { label: t("i-sym"), w: 200, keep: true },
        ),
    },
    "|",
    dialog({ id: "i-cm", name: t("i-cm"), key: keyOf("Maiusc F2"), text: t("i-cm.text"), icon: "comment-add", pri: 6 }, "review.newComment"),
  ];

  const formulas: readonly Item[] = [
    dialog({ id: "f-fn", name: t("i-fn"), key: keyOf("Maiusc F3"), text: t("i-fn"), icon: "fn-add", pri: 9 }, "formulas.insertFunction"),
    sum("f-sum"),
    "|",
    ...CATEGORIES.map(
      (category, at): Spec => ({
        id: `f-c${at}`,
        name: t(`cat.${at}` as TrayKey),
        text: t(`cat.${at}` as TrayKey),
        pri: 6 - at,
        plain: false,
        when: has(FUNCTIONS),
        open: (anchor) => {
          const label = t(`cat.${at}` as TrayKey);
          void functionEntries(ctx.view(), category).then((entries) => {
            if (ctx.life.closed || !anchor.isConnected) return;
            const list: OfficeListEntry[] = entries.flatMap((entry) => {
              const write = entry.write;
              if (write === undefined) return [];
              const name = typeof entry.label === "string" ? entry.label : entry.label.raw;
              return [{ t: name, cls: "xl-fn", d: entry.description, run: () => engine.writeFormula(write) }];
            });
            officeList(anchor, list.length > 0 ? list : [{ t: t("fn.empty") }], { label, w: 348, cls: "xl-fnl", keep: true });
          });
        },
      }),
    ),
    "|",
    toggle({ id: "f-show", name: t("f-show"), text: t("f-show"), icon: "show-fx", pri: 7 }, "formulas.showFormulas", (view) => view.sheet.formulas),
    command({ id: "f-calc", name: t("f-calc"), key: "F9", text: t("f-calc"), icon: "restore", pri: 2 }, "formulas.calculateNow"),
  ];

  const data: readonly Item[] = [
    command({ id: "d-az", name: t("sort.az"), icon: "sort-az", pri: 8 }, "data.sortAscending"),
    command({ id: "d-za", name: t("sort.za"), icon: "sort-za", pri: 8 }, "data.sortDescending"),
    "|",
    command(
      { id: "d-filter", name: t("filter"), key: keyOf("Ctrl Maiusc L"), text: t("filter"), icon: "filter", pri: 9, on: (view) => view.table?.filter_button === true },
      "data.filter",
    ),
    command({ id: "d-clear", name: t("filter.clear"), text: t("filter.clear"), icon: "filter-off", pri: 6 }, "data.clearFilter"),
    "|",
    dialog({ id: "d-dup", name: t("d-dup"), icon: "dedupe", text: t("d-dup"), pri: 5 }, "data.removeDuplicates"),
  ];

  const review: readonly Item[] = [
    dialog({ id: "r-new", name: t("i-cm"), key: keyOf("Maiusc F2"), text: t("i-cm"), icon: "comment-add", pri: 9 }, "review.newComment"),
    command({ id: "r-del", name: t("r-del"), text: t("r-del"), icon: "trash", pri: 6 }, "review.deleteComment"),
    "|",
    command({ id: "r-prev", name: t("r-prev"), icon: "caret-up", pri: 5 }, "review.previousComment"),
    command({ id: "r-next", name: t("r-next"), icon: "caret-down", pri: 5 }, "review.nextComment"),
  ];

  const view: readonly Item[] = [
    {
      id: "v-freeze",
      name: t("v-freeze"),
      text: t("v-freeze"),
      icon: "freeze-panes",
      pri: 9,
      when: has("view.freezePanes", "view.freezeTopRow", "view.freezeFirstColumn"),
      off: off("view.freezePanes", "view.freezeTopRow", "view.freezeFirstColumn", "view.unfreezePanes"),
      on: (current) => current.sheet.frozen_rows > 0 || current.sheet.frozen_columns > 0,
      menu: (current) => menuItems(freezeMenu(current)),
    },
    "|",
    toggle({ id: "v-grid", name: t("v-grid"), text: t("v-grid"), icon: "gridlines", pri: 7 }, "view.gridlines", (current) => current.sheet.gridlines),
    toggle({ id: "v-heads", name: t("v-heads"), text: t("v-heads"), icon: "heads", pri: 6 }, "view.headings", (current) => current.sheet.headings),
    "|",
    {
      id: "v-zsel",
      name: t("v-zsel"),
      text: t("v-zsel"),
      icon: "fit",
      pri: 5,
      when: () => served("view.zoomToSelection") && engine.zoomSelection !== undefined,
      off: off("view.zoomToSelection"),
      run: () => {
        engine.zoomSelection?.();
        engine.focus();
      },
    },
  ];

  const table: readonly Item[] = [
    toggle({ id: "t-head", name: t("t-head"), icon: "row-head", text: t("t-head.text"), pri: 8 }, "table.headerRow", (current) => current.table?.header_row === true, () => inTable(ctx.view())),
    toggle({ id: "t-total", name: t("t-total"), icon: "row-total", text: t("t-total.text"), pri: 9 }, "table.totalRow", (current) => current.table?.totals_row === true, () => inTable(ctx.view())),
    toggle({ id: "t-band", name: t("t-band"), icon: "rows-band", text: t("t-band.text"), pri: 7 }, "table.bandedRows", (current) => current.table?.banded_rows === true, () => inTable(ctx.view())),
    "|",
    {
      id: "t-style",
      name: t("t-style"),
      icon: "table-style",
      pri: 8,
      when: has("table.style"),
      off: off("table.style"),
      menu: (current) => {
        const name = current.table?.name ?? "";
        return menuItems(
          tableStyles("table.style", (style) => ({ table: name, style })).map((entry) => ({
            ...entry,
            choice: "radio" as const,
            checked: current.table?.style === (entry.params as { style: string }).style,
          })),
        );
      },
    },
    "|",
    dialog({ id: "t-dup", name: t("d-dup"), icon: "dedupe", text: t("d-dup"), pri: 4 }, "data.removeDuplicates"),
    command({ id: "t-drop", name: t("t-drop"), text: t("t-drop"), pri: 3 }, "table.convertToRange", () => inTable(ctx.view())),
  ];

  return {
    label: t("label"),
    // Lo stato di ogni voce si legge qui, una volta per aggiornamento: lo
    // stato dei comandi e la vista.
    state: () => {
      readStates();
      if (zoomBox?.element.isConnected) zoomBox.sync();
      else zoomBox = null;
      return ctx.view();
    },
    left: [
      command({ id: "undo", name: t("undo"), key: "Ctrl Z", icon: "undo" }, "edit.undo"),
      command({ id: "redo", name: t("redo"), key: "Ctrl Y", icon: "redo" }, "edit.redo"),
    ],
    sections: [
      { id: "home", name: t("sec.home"), icon: "o-home", items: home },
      { id: "insert", name: t("sec.insert"), icon: "o-insert", items: insert },
      { id: "formulas", name: t("sec.formulas"), icon: "fn-add", items: formulas },
      { id: "data", name: t("sec.data"), icon: "o-data", items: data },
      { id: "review", name: t("sec.review"), icon: "o-review", items: review },
      { id: "view", name: t("sec.view"), icon: "eye", items: view },
      // Come la scheda contestuale del nastro: con la cella in una tabella e
      // nessun oggetto scelto.
      { id: "table", name: t("sec.table"), icon: "table", ctx: true, when: (current) => current.table !== null && current.object === null, items: table },
    ],
    right: [
      {
        id: "find",
        name: t("find"),
        key: "Ctrl F",
        icon: "search",
        when: has("edit.find", "edit.replace"),
        // La riga Trova sopra la griglia; dove non c'è, la finestra.
        run: () => {
          if (ctx.find) ctx.find(false);
          else engine.openDialog("find");
        },
      },
      {
        id: "zoom",
        name: t("zoom"),
        label: true,
        cls: "of-zb",
        when: () => served("view.zoom") && zooms(engine),
        off: off("view.zoom"),
        val: (current) => `${Math.round(engine.zoomPercent?.() ?? current.sheet.zoom)}%`,
        open: (anchor) => {
          if (zooms(engine)) zoomBox = openGridZoom(anchor, engine, ctx.life);
        },
      },
    ],
  };
}
