// La griglia di una tabella Markdown nella Live: si seleziona, si scrive e si
// riordina come un foglio di calcolo, e ogni gesto diventa testo.
//
// La griglia è la cornice della Tabella (`tabella/frame/frame.ts`), con i
// suoi gesti, i suoi tasti e i suoi appunti; questo modulo è l'adattatore
// Markdown. Il testo lo possiede l'editor: l'adattatore traduce ogni
// `TableEdit` in una tabella nuova col modello (`table-model.ts`) e la
// consegna all'host, che la scrive come una battuta dell'utente — cronologia
// locale, sessione del documento, salvataggio. Poi la griglia si ridisegna da
// ciò che il testo dice, non da ciò che credeva di aver scritto.
//
// Restano qui le enfasi del Markdown (`**`, `*`, `~~`…), il link della cella
// e l'uscita dalla tabella: dalla prima riga la freccia su esce, dall'ultima
// la freccia giù, Escape torna al testo dopo la tabella.
import type { EditorActionState } from "../../../core/editor-actions";
import { hideable } from "./comments/hide";
import { displayBinding, keyboardPlatform, matchesBinding } from "../../../../ui/commands";
import { fieldHistoryStep, runFieldHistory } from "../../../../ui/field-history";
import { showContextMenu, type MenuItem } from "../../../../ui/menu";
import { notify } from "../../../../ui/notify";
import { t, type Key } from "../../../../i18n/strings";
import { TABLE_SHEET_ACTION } from "./cursor-actions";
import { liveStrings } from "./strings";
import { TABLE_CHORDS } from "./table-chords";
import { setSanitizedHtml } from "../../../../ui/sanitize";
import { composingKey } from "../../../../kit/ime";
import { readClipboard, writeClipboardText } from "../../../../platform/clipboard";
import type { TableAlign, TableCaps, TableEdit, TableMenuEntry } from "../../../../tabella/adapter";
import type { TableTarget } from "../../../../tabella/commands";
import { columnName, TableFrame } from "../../../../tabella/frame/frame";
import type { TableFormat } from "../../../../tabella/keys";
import type { Range } from "../../../../tabella/navigation";
import { selectedCells, selectsSeveral } from "../../../../tabella/selection";
import {
  clearFormatting,
  clearRange,
  deleteColumns,
  deleteRows,
  insertColumns,
  insertRows,
  isWrapped,
  moveColumns,
  moveRows,
  pasteMatrix,
  rangesWrapped,
  setAlign,
  sortRows,
  tableWidth,
  toggleWrap,
  unwrap,
  type GridPosition,
  type GridRange,
  type TableData,
} from "./table-model";
import { escapeLinkLabel, linkDestination } from "./link-syntax";

/// Ciò che la griglia chiede all'editor che la ospita.
export interface TableGridHost {
  /// Scrive `next` al posto della tabella, come una battuta. `select` è dove
  /// deve stare la selezione dopo, anche se la griglia viene ridisegnata da
  /// capo. `false` se adesso non si può (sola lettura, tabella cambiata sotto).
  write(next: TableData, select: { anchor: GridPosition; focus: GridPosition }): boolean;
  /// Il testo della cella aperta, a ogni battuta: va nel testo della nota
  /// subito, senza chiudere la cella. Le battute di una cella fanno un solo
  /// passo d'annulla, quello che la `write` di conferma registra; una
  /// conferma che rimette il testo di prima rimette la tabella byte per byte.
  /// Senza, la cella si scrive soltanto alla conferma.
  draft?(next: TableData, select: { anchor: GridPosition; focus: GridPosition }): boolean;
  readOnly(): boolean;
  undo(): void;
  redo(): void;
  /// Esce dalla griglia e rimette il cursore nel testo, prima o dopo la
  /// tabella; `block` (Esc) la sceglie come blocco, se si può.
  leave(where: "before" | "after" | "block"): void;
  /// La resa in riga di una cella, da sanificare, o `null` per il testo nudo.
  cellHtml(row: number, col: number): string | null;
  /// Monta ciò che la resa delle celle chiede (le formule); restituisce lo smontaggio.
  hydrate?(container: HTMLElement): () => void;
  /// Un clic con Mod su un link o un tag dentro una cella: `true` se l'ha seguito.
  activate(event: MouseEvent): boolean;
  /// La lingua che la nota dichiara (`lang:` nel frontmatter), o `null`: la
  /// serie della maniglia e la somma la usano al posto di quella di Fub.
  language?(): string | null;
  /// Il fuoco è entrato nella griglia.
  focused(): void;
  /// Selezione o contenuto sono cambiati: la barra di formattazione rilegge lo stato.
  changed(): void;
  /// «Grafico da questa tabella» (T54): se la tabella ne ha uno e la nota si
  /// scrive, se ce n'è già uno da rigenerare sotto la tabella e come
  /// scriverlo; `null` se la voce non c'è (una tabella senza numeri).
  chart?(): TableChartAction | null;
  /// «Trasforma in foglio» (T52): il gesto, se chi monta l'editor sa scrivere
  /// il foglio e la nota si scrive; `null` se la voce non c'è.
  sheet?(): (() => void) | null;
}

/// L'azione «Trasforma in foglio» (T52), per il menu del blocco della tabella.
export { TABLE_SHEET_ACTION };

/// La voce del grafico nel menu della griglia (T54).
export interface TableChartAction {
  /// Sotto la tabella c'è già il grafico che la voce aveva scritto.
  readonly regenerate: boolean;
  run(): void;
}

/// Le azioni dell'editor che la griglia sa fare sulle proprie celle, quando
/// è lei ad avere il fuoco (la barra di formattazione).
export interface TableGridActions {
  /// Riprende il fuoco sulla cella scelta, o nel campo di quella aperta.
  focus(): void;
  actionState(id: string): EditorActionState;
  runAction(id: string): boolean;
  /// Le celle scelte, una volta ciascuna e senza l'intestazione, col testo che
  /// mostrano: la banda le somma (E24). `null` con una cella sola.
  selectedValues(): Iterable<string> | null;
}

const WRAPS: Readonly<Record<string, readonly [string, string]>> = {
  "markdown.bold": ["**", "**"],
  "markdown.italic": ["*", "*"],
  "markdown.strikethrough": ["~~", "~~"],
  "markdown.highlight": ["==", "=="],
  "markdown.code": ["`", "`"],
  "markdown.math": ["$", "$"],
  "markdown.comment": ["%%", "%%"],
  "markdown.wikilink": ["[[", "]]"],
};

const FORMATS: Readonly<Record<TableFormat, string>> = {
  bold: "markdown.bold",
  italic: "markdown.italic",
  strike: "markdown.strikethrough",
};

/// Il Markdown sa fare tutto tranne unire le celle; la prima riga è
/// l'intestazione.
const CAPS: TableCaps = {
  insertRows: true,
  deleteRows: true,
  moveRows: true,
  insertColumns: true,
  deleteColumns: true,
  moveColumns: true,
  sort: true,
  align: true,
  merge: false,
  headerRows: 1,
};

const UNAVAILABLE: EditorActionState = { enabled: false, active: null };

/// Le enfasi che una cella può avere attorno a tutto il suo testo: la cella
/// mostra ciò che sta dentro. Il barrato (`~~`) non c'è: è un'altra regola.
const SHOWN_WRAPS = ["**", "__", "==", "*", "_", "`"] as const;

/// Il testo che una cella mostra, per chi legge i valori (la somma della
/// banda): senza gli spazi attorno e senza le enfasi che lo avvolgono tutto,
/// così «**1.200**» vale «1.200». Un testo tutto barrato («~~100~~») è un
/// valore cancellato, che i conti non devono vedere: vale una cella vuota.
/// «Avvolge tutto» è la regola di [`isWrapped`]: `**A** e **B**` sono due
/// tratti, e restano com'è scritto.
export function shownCellText(text: string): string {
  let shown = text.trim();
  for (let changed = true; changed;) {
    changed = false;
    if (isWrapped(shown, "~~", "~~")) return "";
    for (const mark of SHOWN_WRAPS) {
      if (isWrapped(shown, mark, mark)) {
        shown = unwrap(shown, mark, mark).trim();
        changed = true;
      }
    }
  }
  return shown;
}

const toCell = (position: GridPosition) => ({ row: position.row, column: position.col });
const toPosition = (cell: { readonly row: number; readonly column: number }): GridPosition => ({ row: cell.row, col: cell.column });
const toGridRange = (range: Range): GridRange => ({ top: range.r0, left: range.c0, bottom: range.r1, right: range.c1 });

/// La tabella dopo un `TableEdit`, col modello del Markdown; la stessa se il
/// formato non lo sa fare.
export function applyTableEdit(data: TableData, edit: TableEdit): TableData {
  switch (edit.kind) {
    case "set":
      return edit.blocks.reduce((next, block) => pasteMatrix(next, { row: block.row, col: block.column }, block.rows), data);
    case "clear": return clearRange(data, toGridRange(edit.range));
    case "insert-rows": return insertRows(data, edit.at, edit.count);
    case "delete-rows": return deleteRows(data, edit.from, edit.to);
    case "move-rows": return moveRows(data, edit.from, edit.to, edit.by);
    case "insert-columns": return insertColumns(data, edit.at, edit.count);
    case "delete-columns": return deleteColumns(data, edit.from, edit.to);
    case "move-columns": return moveColumns(data, edit.from, edit.to, edit.by);
    case "sort": return sortRows(data, edit.column, edit.direction);
    case "align": return setAlign(data, edit.from, edit.to, edit.align);
    case "merge":
    case "split":
      return data;
  }
}

/// Dove sta ogni voce piatta della cornice nel menu a gruppi: gli appunti in
/// riga, l'inserire e lo spostare in sottomenu, il cancellare in fondo.
const MENU_PLACES: Readonly<Record<string, { readonly under: "insert" | "move" | "sort"; readonly label: Key; readonly rule?: true }>> = {
  "markdown.table.row.before": { under: "insert", label: "table.menu.sub.row_above" },
  "markdown.table.row.after": { under: "insert", label: "table.menu.sub.row_below" },
  "markdown.table.column.before": { under: "insert", label: "table.menu.sub.column_left", rule: true },
  "markdown.table.column.after": { under: "insert", label: "table.menu.sub.column_right" },
  "markdown.table.row.up": { under: "move", label: "table.menu.sub.row_up" },
  "markdown.table.row.down": { under: "move", label: "table.menu.sub.row_down" },
  "markdown.table.column.left": { under: "move", label: "table.menu.sub.column_left" },
  "markdown.table.column.right": { under: "move", label: "table.menu.sub.column_right" },
  "markdown.table.sort.ascending": { under: "sort", label: "table.menu.sub.sort_ascending" },
  "markdown.table.sort.descending": { under: "sort", label: "table.menu.sub.sort_descending" },
};

const ALIGN_LABELS: Readonly<Record<string, Key>> = {
  "table.align.default": "table.menu.sub.align_auto",
  "table.align.left": "table.menu.sub.align_left",
  "table.align.center": "table.menu.sub.align_center",
  "table.align.right": "table.menu.sub.align_right",
};

/// Il menu della griglia dalle voci piatte della cornice (`TableFrame.menu`):
/// gli appunti, «Inserisci ▸», «Sposta ▸», «Ordina la colonna ▸», «Allinea la
/// colonna ▸», «Svuota la cella», e per ultimo, da solo, ciò che elimina. Una
/// voce che adesso non vale non si vede; un sottomenu senza voci nemmeno.
export function tableMenu(
  entries: readonly TableMenuEntry[],
  options: {
    readonly align: TableAlign;
    readonly paste: (() => void) | null;
    readonly chart?: TableChartAction | null;
    readonly sheet?: (() => void) | null;
  },
): { readonly clipboard: MenuItem[]; readonly items: MenuItem[] } {
  const live = entries.filter((entry) => !entry.disabled);
  const byId = new Map(live.map((entry) => [entry.id, entry]));
  const clipboard: MenuItem[] = [];
  const cut = byId.get("table.cut");
  const copy = byId.get("table.copy");
  if (cut) clipboard.push({ label: t("editor_menu.cut"), icon: "cut", hint: displayBinding("Mod-x"), run: cut.run });
  if (copy) clipboard.push({ label: t("editor_menu.copy"), icon: "copy", hint: displayBinding("Mod-c"), run: copy.run });
  if (options.paste) clipboard.push({ label: t("editor_menu.paste"), icon: "paste", hint: displayBinding("Mod-v"), run: options.paste });
  const under = (where: "insert" | "move" | "sort"): MenuItem[] => {
    const items: MenuItem[] = [];
    for (const [id, place] of Object.entries(MENU_PLACES)) {
      const entry = byId.get(id);
      if (place.under !== where || !entry) continue;
      items.push({ label: t(place.label), separator: place.rule === true && items.length > 0, run: entry.run });
    }
    return items;
  };
  const nest = (key: Key, items: MenuItem[], separator = false): MenuItem[] =>
    items.length === 0 ? [] : [{ label: t(key), items, separator }];
  const aligns = ["table.align.default", "table.align.left", "table.align.center", "table.align.right"]
    .flatMap((id) => {
      const entry = byId.get(id);
      if (!entry) return [];
      const value = id === "table.align.default" ? null : id.slice("table.align.".length);
      return [{ label: t(ALIGN_LABELS[id]!), choice: "radio" as const, checked: options.align === value, run: entry.run }];
    });
  const clear = byId.get("table.clear");
  const danger = ([
    ["markdown.table.row.delete", "table.menu.delete_row"],
    ["markdown.table.column.delete", "table.menu.delete_column"],
  ] as const).flatMap(([id, label], index) => {
    const entry = byId.get(id);
    return entry ? [{ label: t(label), danger: true, separator: index === 0, run: entry.run }] : [];
  });
  const sorted = [...nest("table.menu.sort", under("sort"), true), ...nest("table.menu.align", aligns)];
  // «Grafico da questa tabella» (T54): dopo l'ordine, prima di ciò che svuota.
  const chart = options.chart ?? null;
  // «Trasforma in foglio» (T52): accanto al grafico, l'altra strada verso i
  // fogli.
  const sheet = options.sheet ?? null;
  // «Scrivi qui la somma» (prototipo `sumHere`, Alt+=) apre il gruppo, come
  // nel prototipo prima di «Trasforma in foglio».
  const sum = byId.get("table.sum");
  const charted: MenuItem[] = [
    ...(sum ? [{ label: sum.label, hint: displayBinding("Alt-="), separator: true, run: sum.run }] : []),
    ...(chart
      ? [{ label: liveStrings.t(chart.regenerate ? "table_chart.menu.again" : "table_chart.menu"), separator: !sum, run: () => chart.run() }]
      : []),
    ...(sheet ? [{ label: liveStrings.t("table_sheet.menu"), separator: !sum && chart === null, run: () => sheet() }] : []),
  ];
  const items: MenuItem[] = [
    ...nest("table.menu.insert", under("insert")),
    ...nest("table.menu.move", under("move")),
    ...sorted,
    ...charted,
    ...(clear ? [{ label: t("table.menu.clear_cell"), hint: displayBinding("Delete"), separator: true, run: clear.run }] : []),
    ...danger,
  ];
  // Le voci in più dei plugin, dopo quelle della tabella.
  const known = new Set(["table.cut", "table.copy", "table.clear", "table.sum", "markdown.table.row.delete", "markdown.table.column.delete", ...Object.keys(MENU_PLACES), ...Object.keys(ALIGN_LABELS)]);
  const extra = live.filter((entry) => !known.has(entry.id)).map((entry, index) => ({
    label: entry.label,
    separator: index === 0,
    ...(entry.keys ? { hint: displayBinding(entry.keys) } : {}),
    run: entry.run,
  }));
  if (sorted.length === 0 && items.length > 0 && items[0]!.separator) items[0] = { ...items[0]!, separator: false };
  const dangerAt = items.findIndex((item) => item.danger);
  if (dangerAt >= 0 && extra.length > 0) items.splice(dangerAt, 0, ...extra);
  else items.push(...extra);
  return { clipboard, items: items.map((item, index) => index === 0 ? { ...item, separator: false } : item) };
}

export class TableGrid implements TableGridActions {
  readonly #host: TableGridHost;
  readonly #frame: TableFrame;
  #data: TableData;

  constructor(host: TableGridHost, data: TableData) {
    this.#host = host;
    this.#data = data;
    this.#frame = new TableFrame({
      tabStop: false,
      size: () => ({ rows: this.#data.rows.length, columns: tableWidth(this.#data) }),
      caps: () => CAPS,
      cellText: (row, column) => this.#data.rows[row]?.[column] ?? "",
      renderCell: (row, column, into) => {
        const html = host.cellHtml(row, column);
        if (html === null) into.textContent = this.#data.rows[row]?.[column] ?? "";
        else setSanitizedHtml(into, html);
      },
      hydrate: host.hydrate ? (container) => host.hydrate!(container) : undefined,
      align: (column) => this.#data.aligns[column] ?? null,
      readOnly: () => host.readOnly(),
      apply: (edit, select) => this.#apply(edit, select),
      draft: host.draft ? (edit) => this.#draft(edit) : undefined,
      undo: () => host.undo(),
      redo: () => host.redo(),
      fieldHistory: (event) => {
        const step = fieldHistoryStep(event, keyboardPlatform(navigator.platform));
        return step !== null && runFieldHistory(step);
      },
      leave: (where) => host.leave(where),
      activate: (event) => host.activate(event),
      format: (which) => this.runAction(FORMATS[which]),
      formatInput: (which, input) => wrapInput(input, which === "bold" ? "**" : which === "italic" ? "*" : "~~"),
      openMenu: (entries, at) => {
        const { active } = this.#frame;
        const menu = tableMenu(entries, {
          align: this.#data.aligns[active.column] ?? null,
          paste: host.readOnly() ? null : () => this.#paste(),
          chart: host.readOnly() ? null : host.chart?.() ?? null,
          sheet: host.readOnly() ? null : host.sheet?.() ?? null,
        });
        const column = (this.#data.rows[0]?.[active.column] ?? "").trim();
        showContextMenu(at, menu.items, {
          header: {
            icon: "fmt-table",
            kind: t("editor_menu.head.table"),
            name: active.row === 0
              ? t("table.menu.head.header", { column: column || columnName(active.column) })
              : t("table.menu.head.cell", { row: active.row, column: column || columnName(active.column) }),
          },
          clipboard: menu.clipboard,
        });
      },
      writeClipboard: (data) => writeClipboardText(data.text),
      notice: (text) => notify(text, "info"),
      language: () => host.language?.() ?? null,
      focused: () => host.focused(),
      changed: () => host.changed(),
    }, "markdown-rendered");
    this.element.addEventListener("keydown", (event) => this.#chord(event));
  }

  /// Le scorciatoie di righe e colonne: la griglia non è testo dell'editor, e
  /// la sua tastiera non le riceve. AltGr, che su Windows arriva come Ctrl+Alt,
  /// scrive un carattere.
  #chord(event: KeyboardEvent): void {
    if (event.defaultPrevented || composingKey(event)) return;
    if (event.key.length === 1 && event.getModifierState("AltGraph")) return;
    const platform = keyboardPlatform(navigator.platform);
    for (const [id, chord] of Object.entries(TABLE_CHORDS)) {
      if (!matchesBinding(event, chord, platform)) continue;
      event.preventDefault();
      event.stopPropagation();
      this.runAction(id);
      return;
    }
  }

  get element(): HTMLElement {
    return this.#frame.element;
  }

  get data(): TableData {
    return this.#data;
  }

  get selection(): { anchor: GridPosition; focus: GridPosition } {
    const { anchor, focus } = this.#frame.selection;
    return { anchor: toPosition(anchor), focus: toPosition(focus) };
  }

  get editing(): boolean {
    return this.#frame.editing;
  }

  /// La cella in cui si lavora: dentro una selezione di più celle Invio e Tab
  /// la fanno girare senza muovere la selezione.
  get active(): GridPosition {
    return toPosition(this.#frame.active);
  }

  /// La tabella è cambiata nel testo (una modifica, un annulla, un altro
  /// riquadro): si ridisegna, e la selezione resta dov'era finché c'è.
  update(data: TableData, own = false): void {
    this.#data = data;
    this.#frame.update(own);
    // Le celle scelte sono le stesse, ma i loro valori no (un annulla, un
    // ripeti, la nota ricaricata dal disco): chi le legge, come la somma della
    // banda, rilegge.
    this.#host.changed();
  }

  /// Porta il fuoco nella griglia: sulla prima o sull'ultima riga (entrando
  /// con le frecce dal testo), o su una cella; senza, riporta solo il fuoco.
  focus(at?: "first" | "last" | GridPosition): void {
    this.#frame.focus(at === undefined ? undefined : typeof at === "string" ? at : toCell(at));
  }

  /// Rimette una selezione salvata, per una griglia ridisegnata da capo.
  restore(selection: { anchor: GridPosition; focus: GridPosition }, focused: boolean): void {
    this.#frame.restore({ anchor: toCell(selection.anchor), focus: toCell(selection.focus) }, focused);
  }

  hasFocus(): boolean {
    return this.#frame.hasFocus();
  }

  /// La griglia si smonta dentro un aggiornamento dell'editor, dove scrivere
  /// non si può: la cella in modifica non si conferma qui. La conferma è già
  /// avvenuta all'uscita del fuoco dal campo, che precede ogni gesto capace di
  /// smontare la griglia (cambio di modalità, chiusura del riquadro).
  destroy(): void {
    this.#frame.destroy();
  }

  /// Le celle scelte col testo che mostrano, lette da ciò che la tabella è
  /// adesso: una volta per cambio di selezione, mai per battuta.
  selectedValues(): Iterable<string> | null {
    const ranges = this.#frame.ranges;
    if (!selectsSeveral(ranges)) return null;
    const rows = this.#data.rows;
    return {
      *[Symbol.iterator]() {
        for (const { row, column } of selectedCells(ranges, CAPS.headerRows)) yield shownCellText(rows[row]?.[column] ?? "");
      },
    };
  }

  // ── Azioni della barra ─────────────────────────────────────────────────────

  actionState(id: string): EditorActionState {
    if (!this.#frame.chosen) return UNAVAILABLE;
    const editable = !this.#host.readOnly();
    const wrap = WRAPS[id];
    if (wrap) {
      return { enabled: editable, active: editable && rangesWrapped(this.#data, this.#frame.ranges.map(toGridRange), wrap[0], wrap[1]) };
    }
    if (id === "markdown.clear" || id === "markdown.link") return { enabled: editable, active: null };
    if (id === TABLE_SHEET_ACTION) return { enabled: editable && (this.#host.sheet?.() ?? null) !== null, active: null };
    const command = this.#frame.commandState(id);
    if (!command.known) return UNAVAILABLE;
    return { enabled: command.enabled, active: null };
  }

  runAction(id: string): boolean {
    if (!this.#frame.chosen || this.#host.readOnly()) return false;
    if (!this.actionState(id).enabled) return false;
    const wasEditing = this.#frame.editing;
    const cell = this.#frame.active;
    // La cella aperta entra prima col solo testo scritto: l'azione vale sul
    // testo confermato, senza accettare la proposta del completamento.
    this.#frame.confirmTyped();
    const active = this.#frame.active;
    const beforeRange = this.#frame.range;
    const rows = this.#data.rows.length;
    const columns = tableWidth(this.#data);
    const text = this.#data.rows[active.row]?.[active.column] ?? "";
    const ran = this.#runConfirmedAction(id);
    if (wasEditing && ran && this.#reopens(id, active, beforeRange, rows, columns, text)) {
      this.#frame.beginEditing(cell);
    }
    return ran;
  }

  #runConfirmedAction(id: string): boolean {
    const ranges = this.#frame.ranges.map(toGridRange);
    const wrap = WRAPS[id];
    if (wrap) return this.#write(toggleWrap(this.#data, ranges, wrap[0], wrap[1], id === "markdown.comment" ? hideable : undefined));
    if (id === "markdown.clear") return this.#write(clearFormatting(this.#data, ranges));
    if (id === "markdown.link") {
      this.#link();
      return true;
    }
    if (id === TABLE_SHEET_ACTION) {
      const sheet = this.#host.sheet?.() ?? null;
      sheet?.();
      return sheet !== null;
    }
    return this.#frame.runCommand(id);
  }

  #reopens(
    id: string,
    active: { readonly row: number; readonly column: number },
    range: Range,
    rows: number,
    columns: number,
    text: string,
  ): boolean {
    if (id === "markdown.link" || id === TABLE_SHEET_ACTION) return false;
    const now = this.#frame.active;
    const nowRange = this.#frame.range;
    const sameSpot = now.row === active.row && now.column === active.column
      && nowRange.r0 === range.r0 && nowRange.c0 === range.c0
      && nowRange.r1 === range.r1 && nowRange.c1 === range.c1;
    if (!sameSpot) return false;
    if (WRAPS[id] || id === "markdown.clear") return true;
    return this.#data.rows.length === rows && tableWidth(this.#data) === columns
      && (this.#data.rows[now.row]?.[now.column] ?? "") === text;
  }

  /// «Incolla» dal menu: gli appunti si leggono, poi la cornice li scrive
  /// sulla selezione di quel momento, come Mod-v.
  #paste(): void {
    void readClipboard().then(async (entries) => {
      let text = "";
      let html = "";
      for (const entry of entries) {
        if (!text && entry.types.includes("text/plain")) text = await (await entry.getType("text/plain")).text();
        if (!html && entry.types.includes("text/html")) html = await (await entry.getType("text/html")).text();
      }
      this.#frame.pasteData(text, html);
    }).catch(() => notify(t("editor_menu.paste_failed"), "guasto"));
  }

  // ── Scrittura ──────────────────────────────────────────────────────────────

  #apply(edit: TableEdit, select: TableTarget): boolean {
    const next = applyTableEdit(this.#data, edit);
    if (next === this.#data) return false;
    return this.#host.write(next, { anchor: toPosition(select.anchor), focus: toPosition(select.focus) });
  }

  /// Il testo della cella aperta, a ogni battuta: va nel testo della nota
  /// come una battuta dell'editor (sessione, bozza, salvataggio), e la
  /// selezione resta sulla cella. La griglia si aggiorna sul posto senza
  /// toccare il campo aperto (IMP-6100).
  #draft(edit: TableEdit): boolean {
    const next = applyTableEdit(this.#data, edit);
    if (next === this.#data || !this.#host.draft) return next === this.#data;
    const { anchor, focus } = this.#frame.selection;
    return this.#host.draft(next, { anchor: toPosition(anchor), focus: toPosition(focus) });
  }

  /// Una tabella nuova che non viene da un gesto della cornice (le enfasi):
  /// la selezione resta dov'è.
  #write(next: TableData): boolean {
    if (next === this.#data) return false;
    const { anchor, focus } = this.#frame.selection;
    if (!this.#host.write(next, { anchor: toPosition(anchor), focus: toPosition(focus) })) return false;
    this.#frame.update();
    this.#host.changed();
    return true;
  }

  /// Un link nella cella attiva: il testo diventa l'etichetta, e si resta a
  /// scrivere l'indirizzo.
  #link(): void {
    const { active } = this.#frame;
    const text = this.#data.rows[active.row]?.[active.column] ?? "";
    const url = /^(?:[a-z][a-z0-9+.-]*:\/\/|www\.|mailto:)\S+$/i.test(text.trim());
    const value = url ? `[](${linkDestination(text.trim())})` : `[${escapeLinkLabel(text)}]()`;
    this.#frame.beginEditing(active, value, url ? 1 : value.length - 1);
  }
}

/// Avvolge il testo scelto nel campo della cella aperta con `marker`.
function wrapInput(input: HTMLInputElement, marker: string): void {
  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? start;
  const value = input.value;
  input.value = `${value.slice(0, start)}${marker}${value.slice(start, end)}${marker}${value.slice(end)}`;
  input.setSelectionRange(start + marker.length, end + marker.length);
}
