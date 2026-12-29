// La cella aperta della cornice (`frame.ts`): il suo stato, il completamento
// dalla colonna, e dove finisce quando la tabella cambia sotto di lei (il file
// sul disco, un altro riquadro). Un ridisegno arriva dentro l'aggiornamento di
// chi ospita la tabella, dove scrivere non si può: qui si ritrova la cella e
// si tiene il suo campo al posto giusto, senza mai scrivere.

import { t } from "../../i18n/strings";
import { openLifetime, type Lifetime } from "../../ui/lifetime";
import type { TableCaps, TableEdit, TableSize } from "../adapter";
import { columnCompletion, type ColumnCompletion } from "../completion";
import { editingIntent, type TableIntent } from "../keys";
import type { Cell } from "../navigation";
import { columnName } from "./pieces";

export interface Editing {
  /// Dove sta la cella adesso: la segue se la tabella cambia da fuori.
  row: number;
  column: number;
  readonly input: HTMLInputElement;
  /// `replace`: aperta da un carattere, le frecce laterali confermano.
  /// `edit`: aperta con Invio, F2 o il doppio clic.
  readonly mode: "replace" | "edit";
  /// Il testo che Esc rimette: quello di quando la cella si è aperta o, se
  /// poi è cambiata da fuori, quello di fuori.
  original: string;
  /// Il testo che l'ospite dà per la cella dopo l'ultima battuta portata a
  /// lui: se ne dà un altro, la cella è cambiata da fuori.
  seen: string;
  /// Il testo del campo che l'ospite ha già, o che non è di chi scrive (la
  /// proposta del completamento).
  settled: string;
  /// Vero mentre l'IME compone: il testo del campo non è ancora dell'ospite.
  composing: boolean;
  /// Gli ascoltatori del campo, chiusi con la modifica.
  readonly life: Lifetime;
  /// Il completamento dalla colonna, letta all'apertura della cella; `null`
  /// nell'intestazione.
  readonly completion: ColumnCompletion | null;
  /// Il valore della colonna proposto adesso, scritto come nella colonna:
  /// se la cella si conferma con quel testo (le maiuscole non contano), la
  /// cella prende il valore della colonna. `null` senza proposta.
  proposal: string | null;
  /// Vero mentre il campo scrive la proposta: l'evento `input` che ne nasce
  /// non è una battuta, e non completa di nuovo.
  proposing: boolean;
  /// Vero se il testo del campo è già andato all'ospite con `draft`: chi
  /// annulla la modifica deve rimettere `original` anche lì.
  drafted: boolean;
  /// Vero se chi scrive ha messo del testo nel campo.
  typed: boolean;
  /// Vero dall'apertura per un tasto che il browser deve ancora scrivere (un
  /// carattere, un accento, una composizione) al primo testo arrivato davvero:
  /// fin lì il campo vuoto non è una cella svuotata.
  awaiting: boolean;
  /// Vero se in questa apertura si è già dato l'avviso `table.cell.outside`.
  toldOutside: boolean;
}

/// I gesti da tastiera che scrivono o agiscono sulla cella scelta: fermi
/// mentre nessuna cella è scelta dopo che quella aperta è sparita.
export const NEEDS_CHOSEN: ReadonlySet<TableIntent["kind"]> = new Set<TableIntent["kind"]>([
  "type", "clear", "fill", "structure", "shift-lines", "sum", "today", "format", "menu", "enter", "tab", "edit", "add-ranges",
]);

/// La classe del campo mentre il resto proposto è selezionato: solo lì la
/// selezione si colora con l'accento.
export const PROPOSAL = "is-proposal";

/// Il campo di una cella che si apre, col testo di `initial` o con quello che
/// la cella ha già (`original`).
export function openField(at: Cell, mode: Editing["mode"], original: string, initial: string | undefined, completion: ColumnCompletion | null): Editing {
  const input = document.createElement("input");
  input.type = "text";
  input.className = "tb-input";
  input.spellcheck = true;
  input.value = initial ?? original;
  const life = openLifetime();
  const awaiting = initial === "" && original !== "";
  const editing: Editing = {
    row: at.row, column: at.column, input, mode, original, seen: original, settled: awaiting ? "" : original, composing: false,
    life, completion, proposal: null, proposing: false, drafted: false,
    typed: !awaiting && initial !== undefined && initial !== original, awaiting, toldOutside: false,
  };
  nameField(editing);
  life.listen(input, "compositionstart", () => { editing.composing = true; });
  life.listen(input, "compositionend", () => {
    editing.composing = false;
    if (input.value !== "") editing.awaiting = false;
  });
  life.listen(input, "input", (event) => {
    if (editing.proposing) return;
    if (input.value !== "" && !editing.composing && !(event as InputEvent).isComposing) editing.awaiting = false;
    if (!stillEmpty(editing)) editing.typed = true;
  });
  return editing;
}

/// Il nome del campo per chi usa un lettore di schermo: la sua cella.
export function nameField({ input, row, column }: Editing): void {
  input.setAttribute("aria-label", t("table.grid.cell", { cell: `${columnName(column)}${row + 1}` }));
}

/// Il completamento per la cella `row`, `column`: i valori delle altre celle
/// del corpo nella stessa colonna.
export function completionAt(
  host: { size(): TableSize; caps(): TableCaps; cellText(row: number, column: number): string },
  row: number,
  column: number,
): ColumnCompletion {
  const { rows } = host.size();
  const values: string[] = [];
  for (let r = host.caps().headerRows; r < rows; r++) if (r !== row) values.push(host.cellText(r, column));
  return columnCompletion(values);
}

/// Il testo del campo come lo scriverebbe la conferma, senza la proposta.
export function typedText(editing: Editing): string {
  return editing.input.value.replace(/\r?\n/g, " ");
}

/// Se il campo è vuoto perché il tasto che l'ha aperto non ha scritto niente
/// (un accento o una composizione annullati): la cella tiene il suo testo.
export function stillEmpty(editing: Editing): boolean {
  return editing.awaiting && editing.input.value === "";
}

/// Se il campo ha testo di chi scrive che l'ospite non ha ancora.
export function unsettled(editing: Editing): boolean {
  return editing.composing || typedText(editing) !== editing.settled;
}

/// Il testo dell'avviso `table.cell.gone` quando una cella aperta si chiude
/// senza scrivere (`gone` se la cella è sparita, falso allo smontaggio), o
/// `null` se non c'è nulla da dire.
export function lostText(editing: Editing, gone: boolean): string | null {
  const text = typedText(editing);
  if (gone) return (editing.typed || unsettled(editing)) && text.trim() !== "" ? text : null;
  return unsettled(editing) ? text : null;
}

/// Se la cella aperta si chiude in sola lettura con testo non ancora nella
/// nota, manda l'avviso `table.cell.readonly`.
export function tellReadOnly(editing: Editing, notice: ((text: string) => void) | undefined): void {
  const text = typedText(editing);
  if (text !== editing.settled) notice?.(t("table.cell.readonly", { text }));
}

/// Applica `change` al campo aperto (senza evento `input`, come grassetto e
/// data) e segna `typed` soltanto se il valore è cambiato davvero.
export function mutateField(editing: Editing, change: (input: HTMLInputElement) => void): void {
  const before = editing.input.value;
  change(editing.input);
  if (editing.input.value === before) return;
  editing.typed = true;
  editing.awaiting = false;
}

/// Scrive `text` al posto della selezione del campo aperto e segna `typed` se
/// il valore è cambiato.
export function insertIntoField(editing: Editing, text: string): void {
  mutateField(editing, (input) => {
    const start = input.selectionStart ?? input.value.length;
    input.setRangeText(text, start, input.selectionEnd ?? start, "end");
  });
}

/// Lascia al campo un tasto che la cella non usa: chiede all'ospite, che
/// conosce i tasti e la pila del campo, l'annulla e il ripeti, e ferma la
/// salita perché nessuna scorciatoia dell'app scatti mentre si scrive.
export function fieldKey(event: KeyboardEvent, host: { fieldHistory?(event: KeyboardEvent): boolean }): void {
  if (host.fieldHistory?.(event)) event.preventDefault();
  event.stopPropagation();
}

/// Alla fine di una composizione IME (`composing` è già tornato falso): `true`
/// se ha aggiunto o cambiato testo (da portare a `draft`). Se è stata
/// annullata, non scrive nulla: con un cambio arrivato da fuori il campo
/// prende `editing.seen`, altrimenti resta com'è col suo cursore. Un campo
/// ancora in attesa del suo primo testo resta vuoto.
export function endComposition(editing: Editing): boolean {
  if (stillEmpty(editing)) return false;
  if (typedText(editing) !== editing.settled) return true;
  if (editing.seen.trim() !== editing.settled.trim()) takeOutside(editing, editing.seen);
  return false;
}

/// Il cambio da scrivere alla chiusura di `editing` (`commit` per confermare,
/// falso per annullare), e se la formula scritta va segnalata con
/// `table.formula.text`; `null` se non c'è nulla da scrivere.
export function closingEdit(editing: Editing, commit: boolean): { readonly edit: TableEdit; readonly formula: boolean } | null {
  if (stillEmpty(editing)) return null;
  const typed = typedText(editing);
  // La proposta accettata scrive il valore della colonna com'è scritto lì:
  // «r» e Invio dà «Roma», come in Excel.
  const { proposal } = editing;
  const value = proposal !== null && typed.toLocaleLowerCase() === proposal.toLocaleLowerCase() ? proposal : typed;
  // Le battute erano già nel documento: annullare rimette il testo di prima
  // anche lì.
  if (!commit && !editing.drafted) return null;
  if (commit && value === editing.original && !editing.drafted) return null;
  const text = commit ? value : editing.original;
  // Chi scrive una formula la vede restare testo: lo si dice una volta.
  // Non per «==» (un segno scritto, non una formula) né per un «=» che
  // non sta in testa.
  return {
    edit: { kind: "set", blocks: [{ row: editing.row, column: editing.column, rows: [[text]] }] },
    formula: commit && value.startsWith("=") && !value.startsWith("=="),
  };
}

/// Dove sta, nella tabella di dopo, la cella `at` di quella di prima; `null`
/// se non c'è più o non si riconosce con certezza: chiudere la cella è meglio
/// che scrivere in un'altra.
///
/// Se cambiano insieme il numero di righe e quello di colonne, rinuncia. Con
/// le stesse righe e un cambio solo di colonne (aggiunte, tolte o spostate),
/// segue la colonna esatta e tiene la riga. Altrimenti, con le stesse colonne,
/// segue la riga (anche se è cambiata lei, finché i suoi due vicini restano
/// esatti con una sola riga in mezzo) e tiene la colonna; se passa fra
/// intestazione e corpo, rinuncia.
export function followCell(
  before: readonly (readonly string[])[],
  after: readonly (readonly string[])[],
  at: Cell,
  headerRows: number,
): Cell | null {
  const oldColumns = before[0]?.length ?? 0;
  const newColumns = after[0]?.length ?? 0;
  if (before.length !== after.length && oldColumns !== newColumns) return null;
  if (before.length === after.length) {
    const fromColumns = columnKeys(before, oldColumns);
    const toColumns = columnKeys(after, newColumns);
    const differed = fromColumns.length !== toColumns.length || fromColumns.some((key, index) => key !== toColumns[index]);
    if (differed && onlyColumns(fromColumns, toColumns)) {
      const column = exactLine(fromColumns, toColumns, at.column);
      return column === null ? null : { row: at.row, column };
    }
  }
  if (oldColumns === newColumns) {
    const row = followLine(rowKeys(before), rowKeys(after), at.row);
    // Fra intestazione e corpo la cella è un altro elemento.
    if (row === null || (row < headerRows) !== (at.row < headerRows)) return null;
    return { row, column: at.column };
  }
  return null;
}

function rowKeys(rows: readonly (readonly string[])[]): string[] {
  return rows.map((row) => JSON.stringify(row));
}

function columnKeys(rows: readonly (readonly string[])[], width: number): string[] {
  return Array.from({ length: width }, (_, column) => JSON.stringify(rows.map((row) => row[column] ?? "")));
}

/// Vero se ogni chiave della lista più corta (o di una delle due, a pari
/// lunghezza) sta nell'altra, contando le ripetizioni.
function onlyColumns(from: readonly string[], to: readonly string[]): boolean {
  const [shorter, longer] = from.length <= to.length ? [from, to] : [to, from];
  const counts = new Map<string, number>();
  for (const key of longer) counts.set(key, (counts.get(key) ?? 0) + 1);
  for (const key of shorter) {
    const left = counts.get(key) ?? 0;
    if (left === 0) return false;
    counts.set(key, left - 1);
  }
  return true;
}

/// Ritrova la riga o colonna `index` quando la sua chiave non è cambiata:
/// prima nel prefisso e nel suffisso uguali, poi nel mezzo solo se ricorre
/// lo stesso numero di volte (stesso ordine); altrimenti `null`.
function exactLine(from: readonly string[], to: readonly string[], index: number): number | null {
  if (index < 0 || index >= from.length) return null;
  const limit = Math.min(from.length, to.length);
  let head = 0;
  while (head < limit && from[head] === to[head]) head++;
  let tail = 0;
  while (tail < limit - head && from[from.length - 1 - tail] === to[to.length - 1 - tail]) tail++;
  if (index < head) return index;
  if (index >= from.length - tail) return index + to.length - from.length;
  const key = from[index]!;
  let seen = 0;
  let ordinal = 0;
  for (let i = head; i < from.length - tail; i++) {
    if (from[i] !== key) continue;
    if (i === index) ordinal = seen;
    seen++;
  }
  const matches: number[] = [];
  for (let i = head; i < to.length - tail; i++) {
    if (to[i] === key) matches.push(i);
  }
  return matches.length === seen ? matches[ordinal]! : null;
}

/// Ritrova la riga `index`: prima per chiave esatta, poi dai suoi due vicini
/// se sono rimasti esatti con una sola riga in mezzo.
function followLine(from: readonly string[], to: readonly string[], index: number): number | null {
  if (index < 0 || index >= from.length) return null;
  const exact = exactLine(from, to, index);
  if (exact !== null) return exact;
  const up = index === 0 ? -1 : exactLine(from, to, index - 1);
  const down = index === from.length - 1 ? to.length : exactLine(from, to, index + 1);
  if (up === null || down === null) return null;
  return down === up + 2 ? up + 1 : null;
}

/// La cella è cambiata da fuori e adesso dice `text`, che da qui è il testo
/// di Esc. Se chi scrive non ha altro nel campo, il campo lo prende; se ha
/// testo non ancora portato all'ospite resta il suo, e si ridà `false`: chi
/// chiama lo dice.
export function takeOutside(editing: Editing, text: string): boolean {
  editing.original = editing.seen = text;
  if (stillEmpty(editing)) return true;
  if (unsettled(editing)) return false;
  const { input } = editing;
  const caret = input.selectionStart === input.value.length ? text.length : Math.min(input.selectionStart ?? text.length, text.length);
  dropProposal(editing);
  input.value = text;
  input.setSelectionRange(caret, caret);
  editing.settled = typedText(editing);
  editing.typed = false;
  return true;
}

/// La cella aperta è cambiata per un annulla o un ripeti di questa stessa
/// vista: il campo segue il testo senza avvisi e, finché ci sono battute di
/// questa apertura da rimettere, Esc resta sul testo dell'apertura.
export function takeUndo(editing: Editing, text: string): void {
  if (text === editing.seen) return;
  if (stillEmpty(editing)) {
    editing.original = editing.seen = text;
    return;
  }
  if (editing.composing) {
    editing.seen = text;
    return;
  }
  const { input } = editing;
  dropProposal(editing);
  input.value = text;
  input.setSelectionRange(input.value.length, input.value.length);
  editing.seen = text;
  editing.settled = typedText(editing);
  if (editing.drafted) {
    if (text === editing.original) editing.drafted = false;
  } else {
    editing.original = text;
  }
  editing.typed = text !== editing.original;
}

/// L'avviso da dare quando la cella aperta cambia da fuori.
export type OutsideNotice = { readonly key: "table.cell.outside" | "table.cell.replaced"; readonly text: string };

/// La cella aperta ha `text` nell'ospite dopo un cambio da fuori: se diverso
/// da `editing.seen`, aggiorna il campo con `takeOutside` e dà l'avviso da
/// mostrare, o `null`. `table.cell.outside` al più una volta per apertura;
/// `table.cell.replaced` ogni volta che viene sostituito del testo scritto
/// dopo l'ultimo cambio da fuori.
export function outsideText(editing: Editing, text: string): OutsideNotice | null {
  if (text === editing.seen) return null;
  const before = typedText(editing);
  const typed = editing.typed;
  if (!takeOutside(editing, text)) {
    if (editing.toldOutside) return null;
    editing.toldOutside = true;
    return { key: "table.cell.outside", text };
  }
  if (!typed || before.trim() === "" || before.trim() === text.trim()) return null;
  return { key: "table.cell.replaced", text: before };
}

/// Mette la struttura nuova (`table`) attorno alla cella aperta `cell`, che
/// prende il posto di quella in `row`, `column`, senza staccarla dal
/// documento: staccarla toglierebbe il fuoco e la composizione dell'IME.
export function graftCell(table: HTMLTableElement, cell: HTMLElement, fresh: HTMLElement): void {
  const line = cell.parentElement!;
  const body = line.parentElement!;
  const newLine = fresh.parentElement!;
  cell.id = fresh.id;
  cell.dataset.row = fresh.dataset.row;
  cell.dataset.col = fresh.dataset.col;
  body.parentElement!.querySelector("thead")!.replaceWith(table.querySelector("thead")!);
  surround(line, newLine);
  surround(cell, fresh);
}

/// I fratelli di `twin` al posto di quelli di `kept`.
function surround(kept: Element, twin: Element): void {
  const siblings = [...twin.parentElement!.children];
  const index = siblings.indexOf(twin);
  for (const old of [...kept.parentElement!.children]) if (old !== kept) old.remove();
  kept.before(...siblings.slice(0, index));
  kept.after(...siblings.slice(index + 1));
}

/// Propone il resto di un valore della colonna, selezionato, se il cursore
/// è in fondo a ciò che si è scritto: `true` se l'ha proposto.
///
/// Il resto entra come una scrittura del campo (`insertText`), non
/// riscrivendo il valore: così l'annulla del campo lo conosce, e Ctrl+Z
/// torna a ciò che si era scritto. Dove il browser non lo sa fare, il resto
/// entra con `setRangeText`.
export function propose(editing: Editing): boolean {
  const { input, completion } = editing;
  const typed = input.value;
  if (!completion || input.selectionStart !== typed.length || input.selectionEnd !== typed.length) return false;
  const proposal = completion.suggest(typed);
  if (proposal === null) return false;
  const pending = unsettled(editing);
  const rest = proposal.slice(typed.length);
  editing.proposing = true;
  let inserted = false;
  try {
    inserted = input.ownerDocument.execCommand("insertText", false, rest);
  } catch {
    inserted = false;
  } finally {
    editing.proposing = false;
  }
  if (!inserted && input.value === typed) input.setRangeText(rest, typed.length, typed.length, "end");
  if (input.value !== typed + rest) return false;
  input.setSelectionRange(typed.length, input.value.length);
  editing.proposal = proposal;
  if (!pending) editing.settled = typedText(editing);
  input.classList.add(PROPOSAL);
  return true;
}

/// Toglie la proposta: il testo del campo resta com'è.
export function dropProposal(editing: Editing): void {
  editing.proposal = null;
  editing.input.classList.remove(PROPOSAL);
}

/// Scarta il resto proposto se è ancora selezionato, tenendo soltanto ciò che
/// si è scritto: chi formatta o lancia un comando dalla barra non accetta la
/// proposta.
export function keepTyped(editing: Editing): void {
  const { input } = editing;
  if (!input.classList.contains(PROPOSAL)) return;
  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? start;
  if (end > start) {
    input.value = `${input.value.slice(0, start)}${input.value.slice(end)}`;
    input.setSelectionRange(start, start);
  }
  dropProposal(editing);
}

/// I tasti che da soli non scrivono e non spostano il cursore: tenerli non
/// toglie il colore della proposta.
const MODIFIERS = new Set(["Shift", "Control", "Alt", "Meta", "AltGraph", "CapsLock"]);

/// Ascolta le battute sul campo per proporre e togliere il completamento
/// dalla colonna. Senza completamento (`editing.completion === null`) non fa
/// nulla.
export function listenCompletion(editing: Editing, isOpen: () => boolean, complete: () => void): void {
  if (editing.completion === null) return;
  const { input, life } = editing;
  // Si completa a ogni lettera scritta, non mentre l'IME compone: lì si
  // completa quando la composizione finisce. Cancellare non completa, così
  // Canc toglie la proposta. Ogni testo nuovo toglie la proposta di prima.
  life.listen(input, "input", (event) => {
    if (editing.proposing || !isOpen()) return;
    dropProposal(editing);
    const typed = event as InputEvent;
    if (!typed.isComposing && (typed.inputType === "insertText" || typed.inputType === "insertCompositionText")) complete();
  });
  // Il colore della proposta vale finché il resto è selezionato: un tasto
  // o un clic nel campo lo toglie, anche quando la proposta resta (una
  // freccia che porta il cursore in fondo). Un comando di formato (Mod+B)
  // la lascia a `keepTyped`, che la scarta prima di formattare.
  life.listen(input, "keydown", (event) => {
    const key = event as KeyboardEvent;
    if (!MODIFIERS.has(key.key) && editingIntent(key, editing.mode)?.kind !== "format") input.classList.remove(PROPOSAL);
  });
  life.listen(input, "pointerdown", () => input.classList.remove(PROPOSAL));
  let composed: ReturnType<typeof setTimeout> | null = null;
  life.listen(input, "compositionend", () => {
    if (!isOpen()) return;
    if (composed !== null) clearTimeout(composed);
    composed = setTimeout(() => {
      composed = null;
      if (isOpen()) complete();
    }, 0);
  });
  life.add(() => {
    if (composed !== null) clearTimeout(composed);
  });
}
