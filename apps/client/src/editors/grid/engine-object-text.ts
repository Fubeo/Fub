// Il motore della griglia: il testo di una casella di testo mentre si scrive.
// Metodi della classe `GridEngine`, montati sul suo prototipo da `engine.ts`
// (`editors/core/mix-methods.ts`).
//
// La casella aperta fa la strada della cella aperta: la chiude chi chiude la
// cella (`_closeWriting`), chi salva la conferma (`commitPending`), una
// riapertura della cartella la tiene o la riporta. Una cosa cambia: la cella ha
// un indirizzo, la casella no. Il suo numero vale soltanto nella sessione che
// l'ha dato, perché a ogni apertura il lettore del file li ridà da uno, e un
// Annulla oltre un salvataggio rimette quelli di prima. Dopo, si scrive solo
// dove è certo che è lei (`_sameBox`); se no il testo si ridice.

import { MAX_GRID_COMMAND_PARAMS_BYTES } from "../../state/grid-journal";
import { MAX_GRID_SHAPE_TEXT_CHARS, type GridBytesWindow, type GridObject } from "../../host/contract";
import { errorText } from "../../host/errors";
import { t } from "../../i18n/strings";
import { composingKey } from "../../kit";
import { writeClipboardText } from "../../platform/clipboard";
import { letterAt } from "../../ui/letter-at";
import { cellA1 } from "./merges";
import { objectLabel } from "./objects";
import { objectKey, shownText, validateBytesWindow, WORKBOOK_SCALE } from "./workbook";
import type { BytesState } from "./engine-host";
import type { ObjectFile } from "./engine-moves";
import { GRID_WINDOW_COLUMNS, GRID_WINDOW_ROWS, joinNotices } from "./engine-parts";
import type { GridEngine } from "./engine";

const SET_TEXT = "shape.setText";

/// Dove si è vista una casella: basta a dire se dopo è ancora lei.
interface Seen {
  readonly instance: string;
  readonly file: ObjectFile;
  /// Gli oggetti della finestra dov'è ancorata, lei compresa; `null` se non era
  /// letta.
  readonly near: readonly GridObject[] | null;
}

/// Il testo di una casella che si scrive.
export interface OpenObjectText {
  readonly sheet: string;
  readonly field: HTMLTextAreaElement;
  /// La sua chiave (`objectKey`) dove si è vista (`seen`).
  key: string;
  seen: Seen;
  /// La casella com'era l'ultima volta che si è vista, col testo da cui si è
  /// partiti: è ciò che la fa ritrovare.
  box: GridObject;
  /// Ciò che il campo mostrava prima di scrivere.
  original: string;
  /// Il testo che la casella ha preso da altri mentre si scriveva, finché non
  /// si sceglie quale tenere.
  theirs: string | null;
  /// Lo zoom con cui il campo è vestito.
  zoom: number;
}

/// Il testo confermato di una casella che il provider non ha ancora, o che il
/// documento non ha ancora: come le celle di `_unpublished`.
export interface ObjectWrite {
  readonly sheet: string;
  readonly seen: Seen;
  readonly box: GridObject;
  readonly after: string;
  /// Il provider l'ha confermata, nella sessione di adesso: il documento la
  /// prende con la prossima pubblicazione. Una riapertura la rifà da capo.
  entered: boolean;
  /// Il biglietto con cui si è data.
  readonly ticket: number;
  /// Il testo si ridice com'è: non è l'input di una cella.
  readonly verbatim: true;
}

export const isObjectWrite = (write: object): write is ObjectWrite => "box" in write;

/// Un testo non entrato: intero, e come l'avviso lo mostra.
interface RefusedPart {
  readonly reason: string;
  readonly text: string;
  readonly shown: string;
  /// Di una casella, non di una cella.
  readonly box: boolean;
}

/// I testi non entrati insieme, e come sono detti.
export interface RefusedTexts {
  /// L'ultima scrittura già data quando il primo non è entrato: fino a lei
  /// sono insieme.
  readonly upTo: number;
  readonly given: number;
  readonly parts: readonly RefusedPart[];
}

/// Una casella ritrovata; `changed` se il suo testo non è più quello.
interface Found {
  readonly object: GridObject;
  readonly changed: boolean;
  /// Gli oggetti della finestra dove la si è trovata.
  readonly near: readonly GridObject[];
}

/// Perché una casella non è ritrovata: non c'è più (o ce n'è più di una), o
/// qualcosa le si è mosso attorno e non è certo che sia lei.
type Missed = "gone" | "unsure";

/// Dove sta la casella aperta dopo una riapertura; `unread` se la sua finestra
/// non si è letta.
type Followed = Found | Missed | "unread";

const MISSED = { gone: "grid.box.gone", unsure: "grid.box.unsure" } as const;

/// Il testo come lo tiene un campo: i ritorni a capo sono uno solo.
const fieldText = (text: string): string => text.replace(/\r\n?/gu, "\n");

const boxText = (object: GridObject): string => object.shape?.text ?? "";

const withText = (object: GridObject, text: string): GridObject =>
  object.shape ? { ...object, shape: { ...object.shape, text } } : object;

/// Lo stesso posto e la stessa misura, a meno di un pixel: il file li scrive in
/// un'altra unità, e riletti si arrotondano.
function samePlace(left: GridObject, right: GridObject): boolean {
  const near = (a: number, b: number) => Math.abs(a - b) <= 1;
  return left.kind === right.kind && left.row === right.row && left.column === right.column
    && near(left.dx, right.dx) && near(left.dy, right.dy)
    && near(left.width, right.width) && near(left.height, right.height);
}

/// Quanti oggetti di `objects` stanno dove sta `box`, come lei.
const twins = (objects: readonly GridObject[], box: GridObject): readonly GridObject[] =>
  objects.filter((object) => samePlace(object, box) && object.shape?.kind === box.shape?.kind);

/// Gli stessi oggetti negli stessi posti, nell'ordine in cui si disegnano.
const samePlaces = (before: readonly GridObject[], after: readonly GridObject[]): boolean =>
  before.length === after.length && before.every((object, index) => samePlace(object, after[index]!));

/// Più caratteri di quanti il motore ne scrive: la lettura ne dà uno in più, e
/// il resto non si vede (`objects.rs`).
function tooLong(text: string): boolean {
  if (text.length <= MAX_GRID_SHAPE_TEXT_CHARS) return false;
  let count = 0;
  for (const _ of text) count += 1;
  return count > MAX_GRID_SHAPE_TEXT_CHARS;
}

const holds = (window: GridBytesWindow, sheet: string, { row, column }: GridObject): boolean =>
  window.sheet === sheet
  && row >= window.row_start && row < window.row_start + window.rows.length
  && column >= window.column_start && column < window.column_start + window.columns.length;

export const objectTextMethods = {
  /// Conferma ciò che si sta scrivendo, la casella o la cella aperta (mai
  /// tutte e due), prima di fare altro. Una formula l'ha già provata chi
  /// chiama (`_triedFirst`).
  _closeWriting(this: GridEngine): void {
    this._finishObjectText(true);
    this._finishEditing(true, "input", false);
  },

  /// Dove si vede adesso `box`; con `state`, in quella cartella appena letta.
  _seenBox(this: GridEngine, sheet: string, box: GridObject, state?: { readonly instance: string; readonly windows: readonly GridBytesWindow[] }): Seen {
    const window = (state?.windows ?? this._windows).find((candidate) => holds(candidate, sheet, box));
    return {
      instance: state?.instance ?? this._shownSession!.instance,
      file: this._layout.sight(state !== undefined),
      near: window?.objects ?? null,
    };
  },

  /// Vero se il numero letto in `seen` è ancora il suo sullo schermo.
  _sameSight(this: GridEngine, seen: Seen): boolean {
    return seen.instance === this._shownSession?.instance && this._layout.sameNumbers(seen.file, true);
  },

  /// La casella `box`, vista in `seen`, fra gli oggetti `objects` della cartella
  /// di adesso: soltanto se è certo che è lei. Le celle non possono essersi
  /// spostate, come per una cella; al suo posto non ce n'erano due, e ce n'è
  /// una. Con gli stessi byte e gli stessi comandi basta: il suo testo può
  /// essere cambiato, ed è `changed`. Un file cambiato da fuori non dice se è
  /// lei o un'altra: tutto ciò che le sta attorno dev'essere al suo posto, e il
  /// suo testo quello di prima.
  _sameBox(this: GridEngine, seen: Seen, box: GridObject, objects: readonly GridObject[]): Found | Missed {
    if (this._layout.stale(seen.file)) return "unsure";
    const there = twins(objects, box);
    if (there.length !== 1 || (seen.near && twins(seen.near, box).length > 1)) return "gone";
    const object = there[0]!;
    const changed = fieldText(boxText(object)) !== fieldText(boxText(box));
    if (this._layout.otherFile(seen.file) && (changed || !seen.near || !samePlaces(seen.near, objects))) return "unsure";
    return { object, changed, near: objects };
  },

  /// Apre il testo di una casella sul posto: Invio con Ctrl, o uscire, lo
  /// scrive; Esc lo lascia com'era.
  _beginObjectText(this: GridEngine, key: string, point: { readonly x: number; readonly y: number } | null = null): void {
    if (this._objectByKey(key)?.shape?.kind !== "text_box") return;
    // Mentre la cartella si riapre si apre lo stesso, come una cella: la
    // riapertura la ritrova (`_followObjectText`).
    if (this._readOnly) this._noticeReadOnly();
    if (this._readOnly || !(this.commandable() || (this._bytesOpening && this._shownSession))) return;
    if (this._objectText?.key === key) {
      this._objectText.field.focus();
      return;
    }
    if (this._triedFirst(() => this._beginObjectText(key, point), { moves: true })) return;
    this._closeWriting();
    const box = this._objectByKey(key);
    if (!box?.shape || !this._shownSession) return;
    if (tooLong(box.shape.text)) {
      this._refuse(t("grid.box.too_long"));
      return;
    }
    this._forgetLeapNotice();
    this._selectedObject = key;
    const { signal } = this._abort;
    const field = document.createElement("textarea");
    field.className = "grid-object-text-editor";
    field.value = box.shape.text;
    field.setAttribute("aria-label", objectLabel(box));
    const open: OpenObjectText = { sheet: this._sheet().id, field, key, seen: this._seenBox(this._sheet().id, box), box, original: field.value, theirs: null, zoom: NaN };
    const label = this._objectLabel(key);
    const at = label && point ? letterAt(label, point) : null;
    field.addEventListener("input", () => {
      this._settleObjectField(open);
      this._countGiven();
      this._pendingChanged();
    }, { signal });
    field.addEventListener("keydown", (event) => {
      // Esc e Ctrl+Invio a metà di una composizione sono del metodo
      // d'immissione: scartano o confermano il candidato, non il testo.
      if (composingKey(event)) return;
      const enters = event.key === "Enter" && (event.ctrlKey || event.metaKey);
      if (event.key !== "Escape" && !enters) return;
      event.preventDefault();
      event.stopPropagation();
      this._finishObjectText(enters);
      this._viewport.focus();
    }, { signal });
    // Come la cella: il fuoco che va altrove la conferma, non la finestra che
    // lo perde né la domanda su quale testo tenere.
    field.addEventListener("blur", (event) => {
      if (event.relatedTarget instanceof Node && this._draftNotice.contains(event.relatedTarget)) return;
      queueMicrotask(() => {
        if (this._objectText?.field === field && document.activeElement !== field) this._finishObjectText(true);
      });
    }, { signal });
    this._objectText = open;
    this._render();
    // La casella può uscire dal riquadro: aprirla non fa scorrere il foglio.
    field.focus({ preventScroll: true });
    if (at !== null) field.setSelectionRange(at, at);
  },

  /// Il testo disegnato dell'oggetto `key`, se si vede.
  _objectLabel(this: GridEngine, key: string): HTMLElement | null {
    return [...this._viewport.querySelectorAll<HTMLElement>(".grid-object")]
      .find((candidate) => candidate.dataset.object === key)?.querySelector<HTMLElement>(".grid-object-text") ?? null;
  },

  /// La chiave dell'oggetto sotto `element`: il campo di una casella sta sopra
  /// di lei, non dentro.
  _objectKeyAt(this: GridEngine, element: Element): string | null {
    if (element.closest(".grid-object-text-editor")) return this._objectText?.key ?? null;
    return element.closest<HTMLElement>(".grid-object")?.dataset.object ?? null;
  },

  /// Mette il campo sulla casella, a ogni disegno. Sta nel livello della sua
  /// zona accanto agli oggetti, che si rifanno: lui si sposta soltanto, anche
  /// quando la casella esce dalla vista, perché staccato perderebbe il fuoco e
  /// una composizione a metà. Cambia livello solo se cambia la zona.
  _placeObjectField(this: GridEngine): void {
    const open = this._objectText;
    if (!open || open.sheet !== this._sheet().id) return;
    if (this._sameSight(open.seen)) {
      const object = this._objectByKey(open.key);
      if (object) {
        open.box = withText(object, boxText(open.box));
        open.seen = this._seenBox(open.sheet, open.box);
      }
    }
    const rect = this._objectRect(open.box);
    if (!rect) return;
    const { field } = open;
    const zone = this._objectZone(open.box);
    const lift = this._lifts[zone];
    if (field.parentElement !== lift) {
      const focused = field === document.activeElement;
      if (field.parentElement) field.parentElement.setAttribute("aria-hidden", "true");
      lift.append(field);
      if (focused) field.focus({ preventScroll: true });
    }
    // Un campo col fuoco dentro un `aria-hidden` sparisce per chi legge, come
    // la cella aperta (`_editorForReaders`).
    lift.removeAttribute("aria-hidden");
    this._placeObjectElement(field, zone, rect);
    if (open.zoom !== this._frame.zoom) this._dressObjectField(open);
  },

  /// Il testo si scrive com'è disegnato (`objects.ts`): stessa voce, stesso
  /// margine, stessa altezza nella casella. Senza testo non c'è un'etichetta
  /// da imitare, e resta la misura del carattere.
  _dressObjectField(this: GridEngine, open: OpenObjectText): void {
    const { field, box } = open;
    const zoom = this._frame.zoom;
    const label = this._objectLabel(open.key);
    // Fuori vista l'etichetta non c'è: chi è già vestito aspetta che torni.
    if (!label && boxText(box) && !Number.isNaN(open.zoom)) return;
    open.zoom = zoom;
    field.style.fontSize = `${((box.shape?.font_size ?? 11) * (96 / 72) * WORKBOOK_SCALE * zoom).toFixed(2)}px`;
    if (label) {
      for (const name of ["color", "fontFamily", "fontSize", "fontWeight", "fontStyle", "textAlign", "padding"] as const) field.style[name] = label.style[name];
      field.dir = label.dir;
    }
    field.dataset.pad = String(label ? parseFloat(getComputedStyle(label).paddingTop) || 0 : 0);
    this._settleObjectField(open);
  },

  /// Una textarea scrive dall'alto: in mezzo o in basso ce la porta il margine.
  _settleObjectField(this: GridEngine, { field, box }: OpenObjectText): void {
    const anchor = box.shape?.anchor ?? "top";
    if (anchor === "top") return;
    const pad = Number(field.dataset.pad) || 0;
    const { height } = field.style;
    field.style.paddingTop = `${pad}px`;
    field.style.height = "0";
    const text = field.scrollHeight - 2 * pad;
    field.style.height = height;
    const free = Math.max(0, field.clientHeight - 2 * pad - text);
    field.style.paddingTop = `${pad + (anchor === "bottom" ? free : free / 2)}px`;
  },

  /// Il testo battuto nella casella aperta e non ancora confermato, o `null`.
  _objectDraft(this: GridEngine): string | null {
    const open = this._objectText;
    return open && open.field.value !== open.original ? open.field.value : null;
  },

  /// Chiude la casella aperta: con `commit` il testo si scrive.
  _finishObjectText(this: GridEngine, commit: boolean): void {
    const open = this._objectText;
    if (!open) return;
    const draft = this._objectDraft();
    const { field } = open;
    const focused = field === document.activeElement;
    this._objectText = null;
    field.parentElement?.setAttribute("aria-hidden", "true");
    field.remove();
    this._draftNotice.hidden = true;
    if (commit && draft !== null) this._writeObjectText(open, draft);
    this._pendingChanged();
    this._render();
    // Chi la chiude da fuori (Salva, un comando) non lascia la tastiera a
    // nessuno. Chi la chiude scegliendo altro il fuoco l'ha già spostato.
    if (focused && !this._destroyed && document.activeElement !== this._viewport) this._viewport.focus({ preventScroll: true });
  },

  /// La casella non si può più scrivere: si chiude, e il testo si ridice.
  _loseObjectText(this: GridEngine, reason: string): void {
    const draft = this._objectDraft();
    this._finishObjectText(false);
    if (draft !== null) this._refuseObjectText(reason, draft);
  },

  /// Il testo di una casella non è entrato (`ticket`, il suo biglietto se si era
  /// dato): lo dice l'avviso, che ne mostra l'inizio, e va intero negli appunti.
  _refuseObjectText(this: GridEngine, reason: string, text: string, ticket?: number): void {
    const shown = shownText(text);
    this._tellRefused(reason, text === "" ? null : shown);
    this._refuse(this._sayRefused({ reason, text, shown, box: true }, ticket));
  },

  /// La frase di un testo non entrato. Se fra quelli non entrati con lui c'è una
  /// casella si dicono insieme, le celle in mezzo comprese, e negli appunti
  /// vanno tutti. Sono insieme quelli già dati quando il primo non è entrato
  /// (`ticket`), o senza altre battute in mezzo.
  _sayRefused(this: GridEngine, part: RefusedPart, ticket?: number): string {
    const last = this._refusedTexts;
    const boxes = part.box || last?.parts.some(({ box }) => box);
    const together = last && boxes && (last.given === this._given || (ticket !== undefined && ticket <= last.upTo)) ? last : null;
    if (!part.box && !part.text && !together) return part.reason;
    const parts = [...(together?.parts ?? []), part];
    const message = joinNotices(...[...new Set(parts.map(({ reason }) => reason))].map((reason) => {
      const texts = parts.filter((each) => each.reason === reason && each.text).map(({ shown }) => shown);
      return joinNotices(reason, texts.length ? t("grid.workbook.refused_text", { text: texts.join("; ") }) : null);
    }));
    this._refusedSaid = { message, given: this._given };
    const said: RefusedTexts = { upTo: together?.upTo ?? this._bytesTickets, given: this._given, parts };
    this._refusedTexts = said;
    const all = boxes ? parts.flatMap(({ text }) => (text ? [text] : [])) : [];
    if (all.length) writeClipboardText(all.join("\n")).then(() => { if (this._refusedTexts === said) this._addNotice(t("grid.draft.copied")); }, () => {});
    return message;
  },

  /// Dà alla coda il testo confermato di `open`. Il comando nomina il foglio
  /// della casella e la cella dov'è ancorata, non la selezione: chi intanto si
  /// è spostato resta dov'è, e un Annulla porta alla casella.
  _writeObjectText(this: GridEngine, open: OpenObjectText, after: string): void {
    if (this._readOnly) {
      this._refuseObjectText(t("grid.draft.locked"), after);
      return;
    }
    const write: ObjectWrite = {
      ticket: this._bytesTickets + 1,
      sheet: open.sheet,
      seen: open.seen,
      box: open.theirs === null ? open.box : withText(open.box, open.theirs),
      after,
      entered: false,
      verbatim: true,
    };
    // Come ogni comando: ciò che si è copiato non vale più, e i passi li
    // annulla il provider.
    this._cutMark = null;
    this._copied = null;
    this._copyMark = null;
    this._undo = [];
    this._redo = [];
    if (this._bytes) this._bytesMessage = null;
    this._pendingCommandMode += 1;
    const epoch = this._bytesEpoch;
    const ticket = ++this._bytesTickets;
    this._countGiven();
    this._unpublished.push(write);
    if (this._sameSight(open.seen)) this._showObjectText(open.sheet, open.key, after);
    this._enqueueProtocol(() => this._writeObject(write, epoch, ticket), true);
  },

  /// Mostra subito `text` nella casella `key`: la finestra riletta lo conferma,
  /// o rimette quello di prima.
  _showObjectText(this: GridEngine, sheet: string, key: string, text: string): void {
    this._windows = this._windows.map((window) => (window.sheet !== sheet ? window : {
      ...window,
      objects: window.objects.map((object) => (objectKey(object) === key ? withText(object, text) : object)),
    }));
    this._showView(this._sheet().id, false);
  },

  /// Il passo di `write` nella coda del provider. Se la cartella si è riaperta
  /// da quando la casella si è vista, prima la ritrova.
  async _writeObject(this: GridEngine, write: ObjectWrite, epoch: number, ticket: number): Promise<void> {
    // La riapertura l'ha già preso (`_carried`), e lo riporta lei.
    if (this._destroyed || epoch !== this._bytesEpoch) return;
    try {
      await this._writeObjectNow(write, epoch, ticket);
    } finally {
      if (epoch === this._bytesEpoch) this._pendingCommandMode = Math.max(0, this._pendingCommandMode - 1);
    }
  },

  async _writeObjectNow(this: GridEngine, write: ObjectWrite, epoch: number, ticket: number): Promise<void> {
    const state = this._bytes;
    if (!state) {
      // La cartella non si è aperta: il testo resta fuori, in viaggio, finché
      // un'altra apertura non riesce (`_openFailed`).
      if (!this._lost) this._countRefusal(this._bytesMessage ?? t("grid.workbook.unavailable"));
      this._lost = true;
      return;
    }
    const current = () => !this._destroyed && epoch === this._bytesEpoch && this._bytes === state;
    const forget = (): void => { this._unpublished = this._unpublished.filter((candidate) => candidate !== write); };
    const refuse = async (reason: string): Promise<void> => {
      const later = this._unpublished.slice(this._unpublished.indexOf(write) + 1);
      forget();
      this._publishConfirmed(ticket, "input");
      // La stessa casella ha già un testo più nuovo, che entra o si ridice lui.
      if (later.some((next) => isObjectWrite(next) && this._ofBox(next, write.sheet, write.seen, write.box))) return;
      this._refuseObjectText(reason, write.after, write.ticket);
      this._windows = [];
      await this._refreshBytes(state, epoch);
    };
    write.entered = false;
    let { id } = write.box;
    if (state.instance !== write.seen.instance || !this._layout.sameNumbers(write.seen.file)) {
      let found: Found | Missed;
      try {
        found = await this._locateObject(state, write.sheet, write.seen, write.box);
      } catch (error) {
        if (current()) await refuse(t("grid.workbook.read_failed", { error: errorText(error) }));
        return;
      }
      if (!current()) return;
      if (typeof found !== "string" && fieldText(boxText(found.object)) === write.after) {
        // Il file ce l'ha già: lo ha portato la scrittura che ha riaperto.
        forget();
        this._publishConfirmed(ticket, "input");
        return;
      }
      if (typeof found === "string" || found.changed) {
        await refuse(t(typeof found === "string" ? MISSED[found] : "grid.box.changed_since"));
        return;
      }
      ({ id } = found.object);
      this._showObjectText(write.sheet, objectKey(found.object), write.after);
    }
    const cell = cellA1(write.box);
    const command = { id: SET_TEXT, params: JSON.stringify({ id, text: write.after }), sheet: write.sheet, selection: cell, active: cell };
    if (new TextEncoder().encode(command.params).length > MAX_GRID_COMMAND_PARAMS_BYTES) {
      await refuse(t("grid.box.too_heavy"));
      return;
    }
    // Il numero dice la casella anche dove le celle si sono spostate.
    this._layout.settle(command);
    let refused: string | null = null;
    // Nessuno si è mosso con lui (`NaN`): la selezione resta di chi scrive.
    await this._giveNow(command, false, epoch, this._editEpoch, ticket, NaN, undefined, false, (reason) => { refused = reason; });
    if (!current()) return;
    if (refused !== null) await refuse(t("grid.workbook.command_failed", { error: refused }));
    else {
      write.entered = true;
      // Il catalogo che ha reso è della cella della casella.
      void this._loadCommands();
    }
  },

  /// La casella `box`, vista in `seen`, nella sessione `state`, fra `known` o leggendo la
  /// finestra della sua cella: fuori vista non vuol dire sparita.
  async _locateObject(this: GridEngine, state: BytesState, sheet: string, seen: Seen, box: GridObject, known: readonly GridBytesWindow[] = []): Promise<Found | Missed> {
    if (this._layout.stale(seen.file)) return "unsure";
    const { session } = state;
    const named = session.sheets.find((candidate) => candidate.id === sheet);
    if (!named || box.row >= named.row_count || box.column >= named.column_count) return "gone";
    const row = Math.floor(box.row / GRID_WINDOW_ROWS) * GRID_WINDOW_ROWS;
    const column = Math.floor(box.column / GRID_WINDOW_COLUMNS) * GRID_WINDOW_COLUMNS;
    let window = known.find((candidate) => candidate.sheet === sheet && candidate.row_start === row && candidate.column_start === column);
    if (!window) {
      window = await this._options.grid!.gridBytesWindow(state.surface, state.instance, {
        revision: session.revision,
        sheet,
        row_start: row,
        row_count: Math.min(GRID_WINDOW_ROWS, named.row_count - row),
        column_start: column,
        column_count: Math.min(GRID_WINDOW_COLUMNS, named.column_count - column),
        known_media: this._media.known(),
      });
      validateBytesWindow(window, session);
    }
    return this._sameBox(seen, box, window.objects);
  },

  /// Se `write` è della casella `box`, vista in `seen`. Con numeri di due
  /// aperture, due caselle allo stesso posto non si distinguono.
  _ofBox(this: GridEngine, write: ObjectWrite, sheet: string, seen: Seen, box: GridObject): boolean {
    if (write.sheet !== sheet) return false;
    if (write.seen.instance === seen.instance && write.seen.file.numbers === seen.file.numbers) return write.box.id === box.id;
    return samePlace(write.box, box) && ![write.seen, seen].some(({ near }) => near && twins(near, box).length > 1);
  },

  /// Le scritture di una casella che il documento non ha ancora, dalla prima.
  _objectWrites(this: GridEngine, { sheet, seen, box }: OpenObjectText): readonly ObjectWrite[] {
    return [...this._carried, ...this._unpublished].filter((write): write is ObjectWrite => isObjectWrite(write) && this._ofBox(write, sheet, seen, box));
  },

  /// Dove sta la casella aperta nella cartella appena letta, prima che si
  /// mostri. Il file ha il testo di prima delle scritture ancora in viaggio:
  /// la si cerca con quello. Una lettura che non riesce la lascia aperta: la si
  /// cerca ancora quando si conferma.
  async _followObjectText(this: GridEngine, state: BytesState, windows: readonly GridBytesWindow[]): Promise<Followed> {
    const open = this._objectText;
    if (!open) return "gone";
    let text = boxText(open.box);
    for (const write of [...this._objectWrites(open)].reverse()) if (write.after === fieldText(text)) text = boxText(write.box);
    let followed: Followed;
    try {
      followed = await this._locateObject(state, open.sheet, open.seen, withText(open.box, text), windows);
    } catch (error) {
      console.error(error);
      followed = "unread";
    }
    // Intanto se ne può aver aperta un'altra: si cerca quella.
    return this._objectText === open ? followed : this._followObjectText(state, windows);
  },

  /// La cartella riaperta si sta per mostrare: gli oggetti hanno numeri nuovi, e
  /// quello scelto, quello che si trascina e la casella che si scrive li
  /// prendono. `followed` è la casella aperta, `shown` le finestre di prima.
  _renumberObjects(this: GridEngine, followed: Followed, shown: readonly GridBytesWindow[], instance: string): void {
    const chosen = this._selectedObject;
    const before = this._objectByKey(chosen);
    const sheet = this._sheet().id;
    const windowOf = (windows: readonly GridBytesWindow[]) => before && windows.find((window) => holds(window, sheet, before));
    const now = windowOf(this._windows);
    const again = before && now && this._sameBox({ ...this._seenBox(sheet, before), near: windowOf(shown)?.objects ?? null }, before, now.objects);
    const same = again && typeof again !== "string" ? again : null;
    const open = this._objectText;
    const found = typeof followed === "string" ? null : followed;
    if (open) {
      open.key = found ? objectKey(found.object) : "";
      if (found) {
        open.box = withText(found.object, boxText(open.box));
        // Fuori dalle finestre mostrate, la sua l'ha appena letta chi l'ha trovata.
        const seen = this._seenBox(open.sheet, open.box, { instance, windows: this._windows });
        open.seen = { ...seen, near: seen.near ?? found.near };
      }
      this._selectedObject = open.key;
    } else this._selectedObject = same ? objectKey(same.object) : null;
    const gesture = this._objectGesture;
    if (gesture) this._objectGesture = same && gesture.key === chosen ? { ...gesture, key: objectKey(same.object) } : null;
  },

  /// Un Annulla ha rimesso altri numeri: quello dell'oggetto scelto, o che si
  /// trascina, può essere di un altro. La casella aperta la guarda
  /// `_checkObjectText`.
  _forgetObject(this: GridEngine): void {
    this._selectedObject = this._objectText?.key ?? null;
    this._objectGesture = null;
  },

  /// Dopo una riapertura, la casella che si scriveva: se non si trova il testo
  /// si ridice; se il suo testo è cambiato si chiede quale tenere.
  _afterReopenObjectText(this: GridEngine, found: Followed): void {
    const open = this._objectText;
    if (!open || found === "unread") return;
    if (typeof found === "string") this._loseObjectText(t(MISSED[found]));
    else if (open.sheet !== this._sheet().id) this._loseObjectText(t("grid.box.gone"));
    else if (found.changed) this._objectTextChanged(open, boxText(found.object));
  },

  /// La casella aperta e il foglio appena riletto: il suo testo può essere
  /// cambiato sotto. Non finché una scrittura sua è in viaggio, che lo cambia
  /// lei.
  _checkObjectText(this: GridEngine): void {
    const open = this._objectText;
    if (!open || open.seen.instance !== this._shownSession?.instance || open.sheet !== this._sheet().id) return;
    if (!this._sameSight(open.seen)) {
      this._selectedObject = null;
      this._loseObjectText(t("grid.box.unsure"));
      return;
    }
    const object = this._objectByKey(open.key);
    if (object && !this._objectWrites(open).length) this._objectTextChanged(open, boxText(object));
  },

  /// La casella aperta ha adesso il testo `now`: se non è quello da cui si è
  /// partiti si chiede quale tenere, come per una cella (`_checkDraft`).
  _objectTextChanged(this: GridEngine, open: OpenObjectText, now: string): void {
    const text = fieldText(now);
    if (text === open.original) {
      // Chi l'aveva cambiato lo ha rimesso: non c'è più niente da scegliere.
      if (open.theirs !== null) this._takeObjectText(open, now);
      return;
    }
    if (text === open.theirs) return;
    if (text === open.field.value || open.field.value === open.original) {
      // Le due mani hanno scritto lo stesso, o qui non si è scritto niente.
      open.field.value = text;
      this._takeObjectText(open, now);
      return;
    }
    open.theirs = text;
    this._draftText.textContent = t("grid.box.changed", { theirs: shownText(text) });
    this._draftNotice.hidden = false;
  },

  /// Il campo parte adesso da `text`, e non c'è niente da scegliere.
  _takeObjectText(this: GridEngine, open: OpenObjectText, text: string): void {
    open.box = withText(open.box, text);
    open.original = fieldText(text);
    open.theirs = null;
    this._draftNotice.hidden = true;
    this._settleObjectField(open);
    this._pendingChanged();
  },
};
export type ObjectTextMethods = typeof objectTextMethods;
