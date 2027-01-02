// Il motore della griglia: i comandi del foglio (catalogo, permessi, coda,
// riempimento, ordinamento). Metodi della classe `GridEngine`, montati sul
// suo prototipo da `engine.ts` (`editors/core/mix-methods.ts`).

import type {
  GridCommand,
  GridBytesSession,
  GridCommandOutcome,
  GridSelection as GridCommandSelection,
} from "../../host/contract";
import { errorText, isErrorKind } from "../../host/errors";
import { gridRefusalOf, gridRefusalText } from "./refusals";
import { t } from "../../i18n/strings";
import type { EditorChangeOrigin } from "../core/text-operation";
import { type GridSelection } from "./model";
import { cellA1, expandToMerges, parseCellA1, parseRangeA1, rangeA1, type GridRange } from "./merges";
import { enterValues, flashAreas, FLASH_MAX_AREAS } from "./grid-motion";
import { validateBytesSession } from "./workbook";
import { rectPieces, ZONES } from "./marks";
import { samePosition } from "./engine-geometry";
import { applySourceEdit, cellToOpen, emptyEdit, insertedObject, type GridRun } from "./engine-host";
import { PASTE_FROM, SORTS, regionOf, Waiting, FILL_COMMANDS, UNDO, REDO, HISTORY_RETRIES, type HeldStep } from "./engine-parts";
import { moves as mayMove } from "./engine-moves";
import { motivo } from "./motivi";
import type { GridEngine } from "./engine";

/// Il rifiuto di un comando dato guardando un foglio che intanto è cambiato.
const MOVED = { kind: "bad_args", message: "grid.sheet.moved" } as const;

/// «Inserisci foglio» senza un nome: il foglio nuovo prende il primo nome
/// libero nella lingua dell'interfaccia («Foglio2»), come in Excel. Il motore
/// da solo direbbe sempre «Sheet2». Si sceglie quando il comando parte, dopo la
/// risposta di quello prima: due fogli di fila non chiedono lo stesso nome.
function namedSheet(command: GridCommand, session: GridBytesSession): GridCommand {
  if (command.id !== "home.insertSheet") return command;
  const params = JSON.parse(command.params || "{}") as Record<string, unknown>;
  if (typeof params.name === "string" && params.name !== "") return command;
  const taken = new Set(session.sheets.map((sheet) => sheet.name.toLowerCase()));
  let number = 1;
  while (taken.has(t("grid.workbook.new_sheet", { number }).toLowerCase())) number += 1;
  return { ...command, params: JSON.stringify({ ...params, name: t("grid.workbook.new_sheet", { number }) }) };
}

/// I comandi dopo i quali il piede rilegge i colori delle linguette.
const TAB_COLORS: ReadonlySet<string> = new Set(["sheet.tabColor", UNDO, REDO]);

/// I comandi dopo i quali le celle su cui hanno agito si accendono un attimo,
/// come nel simulatore (`xlFlash`): quelli che scrivono, riempiono, incollano
/// o aggiungono celle, e quelli il cui segno si perderebbe nella cartella (una
/// regola, una tabella, una nota). Restano fuori, come là (`noflash`), chi
/// cambia solo l'aspetto o le misure, chi ordina, filtra, nasconde o toglie, e
/// i comandi dei fogli; e anche il ricalcolo e la sostituzione, che cambiano
/// celle fuori dalla selezione. La scrittura a mano in una cella non passa di qui.
export const FLASHING: ReadonlySet<string> = new Set([
  ...FILL_COMMANDS,
  UNDO,
  REDO,
  PASTE_FROM,
  "data.consolidate",
  "data.flashFill",
  "data.subtotal",
  "data.textToColumns",
  "edit.clearAll",
  "edit.clearContents",
  "edit.formatPainter",
  "edit.paste",
  "edit.pasteSpecial",
  "formulas.autoSum",
  "home.conditionalFormat",
  "home.formatAsTable",
  "home.insertCells",
  "home.insertColumns",
  "home.insertRows",
  "insert.table",
  "review.newComment",
  "review.newNote",
  "table.totalRow",
]);

/// Gli intervalli della selezione di un comando.
const areasOf = (selection: GridCommandSelection): GridRange[] =>
  selection.selection.split(",").map(parseRangeA1).filter((area): area is GridRange => area !== null);

export const commandsMethods = {
  /// Se il comando `id` si può dare in questo stato: in sola lettura
  /// soltanto se non cambia la cartella.
  _allowed(this: GridEngine, id: string): boolean {
    if (!this._readOnly) return true;
    return !this._changes(id);
  },

  /// Vero se il comando cambia la cartella, o non si sa.
  _changes(this: GridEngine, id: string): boolean {
    const effect = this._effectOf(id);
    return effect !== "legge" && effect !== "mostra";
  },

  /// `command`, con `after` che sa, quando il provider ha risposto e la
  /// griglia ha riletto, se il comando ha cambiato la cartella.
  _command(this: GridEngine, id: string, params: string, after?: (applied: boolean) => void): boolean {
    const state = this._commands.find((command) => command.id === id);
    if (!this._bytes || !this._allowed(id) || !state) return false;
    // Annulla e ripeti dal menu sono Ctrl+Z e Ctrl+Y: il provider sa se c'è
    // un passo, anche quando il catalogo letto prima non lo sa ancora.
    if (id === UNDO) return this.undo();
    if (id === REDO) return this.redo();
    if (!state.enabled) {
      if (state.reason) this._refuse(t("grid.workbook.command_off", { reason: motivo(state.reason) ?? state.reason }));
      return false;
    }
    if (this._triedFirst(() => { if (!this._command(id, params, after)) after?.(false); }, { moves: !this._changes(id), drop: () => after?.(false) })) return true;
    if (SORTS.has(id) && this._sortRegion(id, params)) return true;
    this._closeWriting();
    this._give(id, params, false, undefined, HISTORY_RETRIES, after);
    return true;
  },

  /// Ordinare da una cella sola ordina la sua zona, come in un foglio di
  /// calcolo: la selezione si allarga prima, perché si veda che cosa si
  /// ordina (IMP-036), poi il comando va su di lei. Chi intanto si sposta
  /// resta dov'è, e si ordina lo stesso la zona di prima. Falso se la
  /// selezione è già un intervallo, o se la cella non ha una zona.
  _sortRegion(this: GridEngine, id: string, params: string): boolean {
    const range = this._selectedRange();
    if (this._others.length || range.rowStart !== range.rowEnd || range.columnStart !== range.columnEnd) return false;
    if (!this._serves("selection.currentRegion")) return false;
    this._closeWriting();
    const moves = this._moves;
    const viewed = this._readOnly;
    const asked = this._commandSelection();
    const seen = this._layout.shown;
    // Ciò che si preme mentre si cerca la zona viene dopo l'ordinamento.
    this._holdMoves(this.query("selection.currentRegion").then((read) => {
      if (this._destroyed || !this._bytes) return;
      if (seen !== this._layout.shown) {
        this._refuse(t("grid.workbook.command_failed", { error: t("grid.workbook.reopened") }));
        return;
      }
      const region = regionOf(read);
      const selection = region ? { ...asked, selection: region } : asked;
      if (region && moves === this._moves) this._adoptSelection(selection);
      this._give(id, params, false, undefined, HISTORY_RETRIES, undefined, moves, selection, viewed);
    }));
    return true;
  },

  /// Mette in coda il comando `id`: da qui annulla e ripeti sono del
  /// provider, anche prima che risponda.
  ///
  /// Un riempimento mette le formiche attorno a ciò che riempirà, finché il
  /// provider non ha risposto e la griglia non ha riletto (`_beginFill`).
  /// `after`, se c'è, sa allora se il comando ha cambiato la cartella. `givenAt`
  /// è il valore di `_moves` di quando la persona ha dato il comando, se non
  /// è adesso (un passo della cronologia ridato, un ordinamento), e
  /// `asked` ciò su cui agisce, se non è la selezione di adesso. `viewed` dice
  /// se si è dato in sola lettura: un comando dato in Modifica si applica anche
  /// se la risposta arriva in Visualizzazione, come le celle. `refused` sono i
  /// rifiuti di quando si è dato: un passo della cronologia parte dalle
  /// scritture di prima, e se una non è entrata non si fa.
  _give(
    this: GridEngine,
    id: string,
    params: string,
    history: boolean,
    done?: (run: GridRun) => void,
    retries = HISTORY_RETRIES,
    after?: (applied: boolean) => void,
    givenAt?: number,
    asked?: GridCommandSelection,
    viewed?: boolean,
    refused?: number,
  ): void {
    const seen = viewed ?? this._readOnly;
    const moves = givenAt ?? this._moves;
    const selection = asked ?? this._commandSelection();
    const command: GridCommand = { id, params, ...selection };
    // Un comando cambia la cartella sotto ciò che si è copiato.
    if (id !== PASTE_FROM) {
      this._copied = null;
      this._dropCopyMark();
    }
    const wait = after ? null : this._beginFill(id, params);
    const answered = after ?? (wait ? (applied: boolean) => this._settleWait(wait, applied) : undefined);
    // Un comando della barra lo annulla soltanto il provider, finché è nel
    // suo giornale; annulla e ripeti tengono la history (`_history`).
    if (id !== UNDO && id !== REDO) {
      this._undo = [];
      this._redo = [];
    }
    this._pendingCommandMode += 1;
    const refusals = refused ?? this._refused.count;
    const given = this._bytesEpoch;
    const givenEdits = this._editEpoch;
    const ticket = ++this._bytesTickets;
    this._countGiven();
    const writes = this._writes(id);
    this._layout.stamp(command);
    let arrived = (): void => {};
    if (writes && mayMove(command)) this._holdMoves(new Promise<void>((resolve) => { arrived = resolve; }));
    let settled = false;
    const finish = (run: GridRun): void => {
      if (settled) return;
      settled = true;
      done?.(run);
    };
    const step = async (): Promise<void> => {
      // Mentre il giornale si scrive, annullare un comando lo toglierebbe da
      // un testo che il disco ha già, e il salvataggio non lo riporterebbe
      // sui byte nuovi (IMP-6400). Il passo aspetta la scrittura, con la coda
      // ferma dietro di lui; se la scrittura ha fatto riaprire la cartella va
      // alla sessione nuova, che ritrova la cronologia, appena si apre.
      if (history && await this._awaitWriting()) {
        // La riapertura ha azzerato i comandi in coda (`_pendingCommandMode`).
        if (!this._destroyed) this._holdHistory([{ command, moves, refused: refusals }]);
        finish({ ok: false, error: null });
        return;
      }
      // Annulla e ripeti valgono per la sessione che c'è quando arrivano al
      // provider: anche quella riaperta dopo un salvataggio, che ritrova la
      // cronologia del documento.
      const epoch = history ? this._bytesEpoch : given;
      const edits = history ? this._editEpoch : givenEdits;
      const revision = this._bytes?.session.revision;
      let reached = true;
      try {
        // L'avviso della scrittura rifiutata, col suo testo, resta.
        if (history && this._refused.count !== refusals) this._publishConfirmed(ticket, "input");
        else reached = await this._giveNow(command, history, epoch, edits, ticket, moves, done ? finish : undefined, seen);
      } finally {
        // Contato fra quelli della sessione in cui si è dato.
        if (given === this._bytesEpoch) this._pendingCommandMode = Math.max(0, this._pendingCommandMode - 1);
        finish({ ok: false, error: null });
      }
      // Un salvataggio ha riaperto la cartella mentre il passo era in volo:
      // la sessione vecchia è chiusa con la sua risposta, e quella nuova ha
      // la cronologia di prima del passo. Il passo va a lei, una volta.
      if (history && !reached && retries > 0 && !this._destroyed && epoch !== this._bytesEpoch && edits === this._editEpoch) {
        this._give(id, params, true, undefined, retries - 1, answered, moves, undefined, seen, refusals);
        return;
      }
      // Dato alla sessione di prima e arrivato dopo la riapertura: non c'è.
      if (!history && !reached && writes && !this._destroyed && given !== this._bytesEpoch) {
        this._refusedWrite(t("grid.workbook.reopened"), null);
        if (!done) this._refuse(t("grid.workbook.command_failed", { error: t("grid.workbook.reopened") }));
        // La riapertura che segue azzera l'avviso: lo ridice lei.
        if (!done && this._bytesOpening) this._saidOpening = this._bytesMessage;
      }
      answered?.(!this._destroyed && this._bytes !== null && this._bytes.session.revision !== revision);
    };
    this._enqueueProtocol(() => step().finally(arrived), writes);
  },

  /// Aspetta la scrittura del giornale in volo, se c'è (`writing`). Vero se
  /// intanto la cartella si è riaperta sui byte scritti (o la griglia è
  /// smontata): un passo della cronologia non va più alla sessione di prima.
  /// Falso se non c'era una scrittura, o se non ha cambiato i byte (è
  /// fallita): il passo va avanti sulla sessione di adesso.
  async _awaitWriting(this: GridEngine): Promise<boolean> {
    const writing = this._options.writing?.();
    if (!writing) return false;
    const epoch = this._bytesEpoch;
    await writing.catch(() => {});
    return this._destroyed || epoch !== this._bytesEpoch;
  },

  /// Tiene annulla e ripeti `steps` per la sessione che si sta aprendo,
  /// prima di quelli già tenuti (sono stati dati prima). Se nessuna apertura è
  /// in coda, vanno in coda adesso, nell'ordine.
  _holdHistory(this: GridEngine, steps: readonly HeldStep[]): void {
    if (this._bytesOpening) {
      this._heldHistory = [...steps, ...this._heldHistory];
      return;
    }
    for (const { command, moves, refused } of steps) {
      this._give(command.id, command.params, true, undefined, HISTORY_RETRIES, undefined, moves, undefined, undefined, refused);
    }
  },

  /// Un comando che riempie (`FILL_COMMANDS`): le formiche attorno a ciò che
  /// riempirà, cioè il bersaglio di `edit.autoFill` o la selezione, finché il
  /// foglio non risponde. La selezione resta dov'è: il provider la mette sul
  /// riempimento quando risponde, e i segni ci scivolano.
  _beginFill(this: GridEngine, id: string, params: string): Waiting | null {
    if (!FILL_COMMANDS.has(id) || !this._workbook) return null;
    let range = this._selectedRange();
    let source: GridRange | null = null;
    if (id === "edit.autoFill") {
      try {
        const asked = JSON.parse(params) as { source?: unknown; target?: unknown };
        const target = typeof asked.target === "string" ? parseRangeA1(asked.target) : null;
        source = typeof asked.source === "string" ? parseRangeA1(asked.source) : null;
        if (target) range = target;
      } catch {
        // Parametri che non si leggono: le formiche stanno sulla selezione.
      }
    } else if (id === "edit.fillDown") {
      source = { ...range, rowEnd: range.rowStart };
    } else if (id === "edit.fillUp") {
      source = { ...range, rowStart: range.rowEnd };
    } else if (id === "edit.fillRight") {
      source = { ...range, columnEnd: range.columnStart };
    } else if (id === "edit.fillLeft") {
      source = { ...range, columnStart: range.columnEnd };
    }
    const wait: Waiting = { kind: "fill", sheet: this._sheet().id, range, source };
    this._waiting = wait;
    this._updateMarks(this._selectedRange());
    return wait;
  },

  /// Il foglio ha risposto al gesto `wait`, e la griglia ha riletto: le
  /// formiche se ne vanno con una dissolvenza (se un gesto più nuovo non le ha
  /// già prese) e, se il riempimento è entrato, i valori nuovi entrano uno
  /// dopo l'altro dalla sorgente. Un no lo dice l'avviso, come per ogni
  /// comando.
  _settleWait(this: GridEngine, wait: Waiting, applied: boolean): void {
    if (this._destroyed) return;
    const mine = this._waiting === wait;
    if (mine) this._waiting = null;
    if (!this._workbook) return;
    if (mine) this._updateMarks(this._selectedRange());
    if (!applied || wait.kind !== "fill" || wait.sheet !== this._sheet().id) return;
    const { range, source } = wait;
    const inside = (area: GridRange, row: number, column: number) =>
      row >= area.rowStart && row <= area.rowEnd && column >= area.columnStart && column <= area.columnEnd;
    // Quanto una cella sta lontana dalla sorgente: i valori arrivano da lì.
    const from = (row: number, column: number) => source
      ? Math.max(0, source.rowStart - row, row - source.rowEnd) + Math.max(0, source.columnStart - column, column - source.columnEnd)
      : (row - range.rowStart) * (range.columnEnd - range.columnStart + 1) + column - range.columnStart;
    const entering: { readonly text: HTMLElement; readonly order: number }[] = [];
    for (const cell of this._plane.querySelectorAll<HTMLElement>(".grid-cell")) {
      const row = Number(cell.dataset.row);
      const column = Number(cell.dataset.column);
      if (!inside(range, row, column) || (source && inside(source, row, column))) continue;
      const text = cell.querySelector<HTMLElement>(".grid-cell-text");
      if (text?.textContent) entering.push({ text, order: from(row, column) });
    }
    entering.sort((a, b) => a.order - b.order);
    enterValues(entering.map((item) => item.text), this._life);
  },

  /// Con `done`, il rifiuto va a chi aspetta invece che nell'avviso; con
  /// `failed`, a chi ne ridice anche il testo (`_writeObjectNow`). Torna
  /// `false` se la risposta non vale più per la sessione di adesso (riaperta,
  /// o con celle scritte nel frattempo) e non si è applicata.
  async _giveNow(
    this: GridEngine,
    command: GridCommand,
    history: boolean,
    epoch: number,
    edits: number,
    ticket: number,
    moves: number,
    done?: (run: GridRun) => void,
    viewed = false,
    failed?: (reason: string) => void,
  ): Promise<boolean> {
    const host = this._options.grid;
    const state = this._bytes;
    const current = () => !this._destroyed && epoch === this._bytesEpoch && edits === this._editEpoch && this._bytes === state;
    if (!host || !state || !current()) {
      this._publishSkipped(epoch, ticket);
      return false;
    }
    let outcome: GridCommandOutcome;
    let session: GridBytesSession;
    try {
      // Dato guardando un foglio che intanto è cambiato: la sua selezione
      // nominerebbe altre celle.
      if (!history && this._writes(command.id) && this._layout.stale(command)) throw MOVED;
      outcome = await host.gridBytesCommand(state.surface, state.instance, { revision: state.session.revision, command: namedSheet(command, state.session) });
      if (!current()) return false;
      if (viewed && !emptyEdit(outcome.commit.edit)) {
        // Un comando che doveva soltanto leggere ha cambiato la cartella del
        // provider: in sola lettura non si applica. Il provider riparte dal
        // testo confermato, così la sua cartella torna quella che si vede.
        console.warn(`grid: «${command.id}» ha portato modifiche in sola lettura, scartate`);
        this._openWorkbook(this._confirmedJournal, false);
        done?.({ ok: false, error: null });
        return true;
      }
      session = {
        ...state.session,
        revision: outcome.commit.revision,
        sheets: outcome.sheets,
        hidden: outcome.hidden,
        active: outcome.selection.sheet,
        commands: outcome.commands,
        book: outcome.book,
      };
      validateBytesSession(session);
      this._confirm(applySourceEdit(this._confirmedJournal, outcome.commit.edit));
    } catch (error) {
      if (!current()) return false;
      // Le celle confermate prima di lui aspettavano la sua risposta.
      this._publishConfirmed(ticket, "input");
      // Niente da annullare o da ripetere non è un errore da dire.
      if (history && isErrorKind(error, "bad_args")) return true;
      // Un rifiuto col codice del provider si dice nella lingua di chi
      // guarda, non con la prosa inglese del motore.
      const refusal = gridRefusalOf(error);
      const raw = refusal ? gridRefusalText(refusal, command.params) : errorText(error);
      const reason = refusal ? raw : motivo(raw) ?? raw;
      if (failed) {
        failed(reason);
        return true;
      }
      if (this._writes(command.id)) this._refusedWrite(reason, null);
      if (done) {
        done(refusal ? { ok: false, error: raw, refusal } : { ok: false, error: raw });
        return true;
      }
      this._refuse(t("grid.workbook.command_failed", { error: reason }));
      // La transazione del provider non ha cambiato niente: le celle
      // mostrate in anticipo dalle modifiche in coda restano le sue.
      return true;
    }
    state.session = session;
    this._shownSession = session;
    this._commands = outcome.commands;
    // Il testo di una casella l'avviso di prima lo ha tolto quando si è dato:
    // ciò che è stato detto dopo resta.
    if (!failed) this._bytesMessage = null;
    this._options.onCommands?.();
    // Il colore di una linguetta cambia senza cambiare i fogli: il piede lo
    // rilegge (rinomine, inserimenti e spostamenti li rilegge da sé).
    if (TAB_COLORS.has(command.id)) this._sheetTabs?.footer.refreshTabColors();
    const last = this._publishConfirmed(ticket, command.id === UNDO ? "undo" : command.id === REDO ? "redo" : "input");
    // La selezione che il comando lascia vale se la persona non si è spostata
    // da quando l'ha dato: se no resta dov'è andata, o dove la porterà il
    // salto che aspetta il motore. Una selezione su un altro foglio vale
    // sempre: portarci è ciò che il comando fa (Inserisci foglio, annullare
    // una modifica di un altro foglio).
    const adopted = last && (moves === this._moves || outcome.selection.sheet !== command.sheet);
    // Il riempimento mette la selezione su ciò che ha riempito, e i segni ci
    // scivolano dalla sorgente; ogni altra selezione rimessa dall'host salta.
    if (adopted) this._adoptSelection(outcome.selection, FILL_COMMANDS.has(command.id));
    const settled = this._moves;
    // Un oggetto appena inserito resta selezionato, come in Excel, se non ci
    // si è spostati.
    const inserted = adopted && command.id.startsWith("insert.") ? insertedObject(outcome.result) : null;
    done?.({ ok: true, result: outcome.result });
    if (outcome.dialog) this._options.onDialog?.(outcome.dialog);
    // La cella che il comando chiede di aprire, se non se ne sta già
    // scrivendo una: lì la formula avviata resta di chi scrive. Chi si è
    // spostato non se la vede aprire dov'è adesso.
    const opening = adopted && !this._editing ? cellToOpen(outcome.result) : null;
    if (opening && current()) this._openAsked(opening.text);
    if (emptyEdit(outcome.commit.edit)) {
      if (last && command.id === "object.move") this._placed = null;
      if (command.id === "data.filterBy") this._filterRead(command.params);
      this._showView(this._sheet().id, false);
      return true;
    }
    await this._refreshBytes(state, epoch);
    if (command.id === "data.filterBy") this._filterRead(command.params);
    // Un oggetto già al bordo non si è mosso: il posto mostrato in anticipo
    // non ha un cambio che lo tolga, e allo zoom resterebbe fermo.
    if (last && command.id === "object.move" && this._placed && current()) {
      this._placed = null;
      this._render();
    }
    if (last && current() && FLASHING.has(command.id)) this._flashSelection(outcome.selection);
    if (inserted && current() && settled === this._moves && this._objectByKey(inserted)) this._selectObject(inserted);
    return true;
  },

  /// Apre la cella attiva come l'ha chiesta un comando: con `text` in
  /// «Inserisci», e il cursore fra le parentesi di una funzione vuota
  /// (`=SUM()`); senza, in «Modifica» col suo contenuto, come F2.
  _openAsked(this: GridEngine, text: string | undefined): void {
    this._beginEditing("cell", this._active(), text);
    if (!this._editing) return;
    const editor = this._cellEditor;
    if (text?.endsWith("()")) editor.placeCursor(text.length - 1);
    this._takeFocus(editor);
  },

  /// Accende le celle su cui un comando ha agito, cioè la selezione che ha
  /// lasciato (anche se la persona si è spostata), se il suo foglio è quello
  /// mostrato: un pezzo per zona, come i segni, così un
  /// lampo a cavallo del blocco si vede intero. Un foglio cambiato mentre il
  /// lampo si spegne se lo porta via.
  _flashSelection(this: GridEngine, selection: GridCommandSelection): void {
    const shown = () => this._workbook?.sheets[this._sheetIndex]?.id === selection.sheet;
    if (!shown()) return;
    const bands = this._bands();
    const areas = areasOf(selection).slice(0, FLASH_MAX_AREAS).map((area) => {
      const first = this._clampedPosition({ row: area.rowStart, column: area.columnStart });
      const end = this._clampedPosition({ row: area.rowEnd, column: area.columnEnd });
      return expandToMerges({ rowStart: first.row, columnStart: first.column, rowEnd: end.row, columnEnd: end.column }, this._merges());
    });
    const pieces = areas.flatMap((range) => {
      const box = this._rangeBox(range);
      return box ? rectPieces({ x: box.left - 1, y: box.top - 1, w: box.width + 1, h: box.height + 1 }, bands) : [];
    });
    for (const zone of ZONES) {
      const rects = pieces.filter((piece) => piece.zone === zone).map((piece) => piece.rect);
      flashAreas(this._layers[zone], rects, this._life, shown);
    }
  },

  /// La selezione che un comando ha lasciato: il foglio, l'intervallo che
  /// contiene la cella attiva e la cella attiva, che è l'àncora quando è un
  /// angolo dell'intervallo. Di solito i segni ci saltano; con `glide` ci
  /// scivolano.
  _adoptSelection(this: GridEngine, selection: GridCommandSelection, glide = false): void {
    const indexOf = () => this._workbook?.sheets.findIndex((sheet) => sheet.id === selection.sheet) ?? -1;
    let index = indexOf();
    // Un comando che ha aggiunto il foglio (Inserisci foglio) lo lascia
    // attivo: la cartella mostrata lo conosce dopo essersi riletta dalla
    // sessione del provider, che lo ha già.
    if (index < 0 && this._shownSession?.sheets.some((sheet) => sheet.id === selection.sheet)) {
      this._showView(this._sheet().id, false);
      index = indexOf();
    }
    const active = parseCellA1(selection.active);
    if (index < 0 || !active) return;
    // Portare su un altro foglio chiude la cella aperta: la sua formula prima si prova.
    if (index !== this._sheetIndex && this._triedFirst(() => this._adoptSelection(selection, glide), { moves: true })) return;
    // Un salto che aspetta ancora era dell'altro foglio: qui non porta più, e
    // ciò che si è premuto dopo di lui vale da qui.
    if (this._leaping && index !== this._sheetIndex) this._leaping.lost = true;
    this._marksJump = !glide;
    const areas = areasOf(selection);
    const area = areas.find((candidate) =>
      active.row >= candidate.rowStart && active.row <= candidate.rowEnd
      && active.column >= candidate.columnStart && active.column <= candidate.columnEnd);
    // Gli altri intervalli restano scelti, come li ha lasciati il comando.
    this._others = areas.filter((candidate) => candidate !== area);
    let next: GridSelection = { anchor: active, focus: active };
    if (area) {
      const row = active.row === area.rowStart ? area.rowEnd : area.rowStart;
      const column = active.column === area.columnStart ? area.columnEnd : area.columnStart;
      const corner = (active.row === area.rowStart || active.row === area.rowEnd)
        && (active.column === area.columnStart || active.column === area.columnEnd);
      next = corner
        ? { anchor: active, focus: { row, column } }
        : { anchor: { row: area.rowStart, column: area.columnStart }, focus: { row: area.rowEnd, column: area.columnEnd }, active };
    }
    const sameSheet = index === this._sheetIndex;
    if (
      sameSheet
      && samePosition(next.anchor, this._selection.anchor)
      && samePosition(next.focus, this._selection.focus)
      && samePosition(next.active ?? next.anchor, this._active())
    ) return;
    if (!sameSheet) {
      // Ciò che si sta scrivendo resta nella sua cella, sul foglio di prima.
      this._closeWriting();
      // La chiave di un oggetto vale per il suo foglio.
      this._selectedObject = null;
      this._sheetIndex = index;
      this._selection = next;
      this._showSheet(true);
      this._sheetTabs?.footer.select(selection.sheet);
      void this._loadViewport();
      this._refreshFilter();
    }
    this._selection = this._clampedSelection(next);
    // Righe o colonne intere (Inserisci o Elimina righe, e il loro annulla:
    // UX-6402): la vista porta in vista la riga o la colonna, non l'altro
    // capo della selezione, che sta all'ultima colonna o all'ultima riga.
    const sheet = this._sheet();
    const whole = area ?? { rowStart: active.row, rowEnd: active.row, columnStart: active.column, columnEnd: active.column };
    this._ensureVisible(this._selection.focus, {
      columns: !(whole.columnStart === 0 && whole.columnEnd >= sheet.columns.length - 1),
      rows: !(whole.rowStart === 0 && whole.rowEnd >= sheet.rows.length - 1),
    });
    if (!this._editing) this._syncFormulaBar();
    this._render();
    this._options.onSelectionChange();
    this._footerSelection();
  },

  /// Rilegge il catalogo sulla selezione, una richiesta alla volta: chi
  /// arriva mentre una è in volo la rifà dopo.
  _loadCommands(this: GridEngine): Promise<void> {
    const state = this._bytes;
    if (!state || !this._commands.length || !this._options.onCommands || this._destroyed) return Promise.resolve();
    if (this._commandsLoad) {
      this._commandsQueued = true;
      return this._commandsLoad;
    }
    const epoch = this._bytesEpoch;
    const load = (async () => {
      try {
        const commands = await this._options.grid!.gridBytesCommands(state.surface, state.instance, this._commandSelection());
        if (this._destroyed || epoch !== this._bytesEpoch || this._bytes !== state) return;
        this._commands = [...commands];
        this._options.onCommands?.();
      } catch {
        // Un catalogo che non si rilegge resta quello di prima.
      }
    })().finally(() => {
      this._commandsLoad = null;
      if (this._commandsQueued) {
        this._commandsQueued = false;
        void this._loadCommands();
      }
    });
    this._commandsLoad = load;
    return load;
  },

  /// Se la sessione è a comandi, o lo sarà quando la coda arriva al provider.
  _commandMode(this: GridEngine): boolean {
    // Ciò che una riapertura riporta va al provider come comando.
    return this._confirmedCommands || this._pendingCommandMode > 0 || this._carried.length > 0;
  },

  /// Se il comando `id` può cambiare la cartella: chi non si sa, sì.
  _writes(this: GridEngine, id: string): boolean {
    const effect = this._effectOf(id);
    return effect !== "legge" && effect !== "mostra";
  },

  /// Se il catalogo serve il comando `id`.
  _serves(this: GridEngine, id: string): boolean {
    return this._commands.some((command) => command.id === id);
  },

  /// La selezione come la nomina un comando.
  _commandSelection(this: GridEngine): GridCommandSelection {
    return {
      sheet: this._sheet().id,
      selection: [...this._others, this._selectedRange()].map(rangeA1).join(","),
      active: cellA1(this._active()),
    };
  },

  /// Le richieste che cambiano lo stato del provider, una dopo l'altra:
  /// ognuna parte da ciò che ha lasciato la precedente, ed è ciò che rende
  /// [`_confirmedJournal`] la base giusta del diff successivo.
  ///
  /// `writes` se il passo porta ciò che la persona ha scritto e la sessione non
  /// ha ancora: finché non è finito è in viaggio (`inFlight`).
  _enqueueProtocol(this: GridEngine, step: () => Promise<void>, writes = false): void {
    if (writes) this._writesQueued += 1;
    this._providerCommitTail = this._providerCommitTail
      .catch(() => {})
      .then(step)
      .catch(() => {})
      .finally(() => {
        if (writes) this._writesQueued -= 1;
      });
  },

  /// Il giornale confermato va alla sessione, se `ticket` è l'ultimo dato: con
  /// altre scritture in coda lo pubblica la loro risposta.
  _publishConfirmed(this: GridEngine, ticket: number, origin: EditorChangeOrigin): boolean {
    if (ticket !== this._bytesTickets) return false;
    this._unpublished = [];
    this._publishJournal(this._confirmedJournal, origin);
    return true;
  },

  /// Una scrittura che non parte, perché una prima di lei non è entrata: se è
  /// l'ultima data, ciò che il provider ha già confermato va al documento lo
  /// stesso.
  _publishSkipped(this: GridEngine, epoch: number, ticket: number): void {
    if (!this._destroyed && epoch === this._bytesEpoch && this._bytes) this._publishConfirmed(ticket, "input");
  },
};
export type CommandsMethods = typeof commandsMethods;
