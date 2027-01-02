// Il modello di una tabella GFM per la griglia della Live: leggerla dalla
// sorgente, cambiarla come un foglio di calcolo, riscriverla.
//
// Qui non c'è DOM né CodeMirror: soltanto testo in entrata e modifiche in
// uscita, con offset relativi all'inizio della tabella (code unit UTF-16 del
// documento normalizzato LF, come ogni offset dell'editor).
//
// # Chi riscrive cosa
//
// Cambiare il contenuto di una cella tocca soltanto quella cella: gli spazi
// intorno, il resto della riga e le altre righe restano come l'autore li ha
// scritti. Cambiare la forma — una riga o una colonna in più o in meno, un
// ordinamento, un allineamento — riscrive la tabella intera incolonnata
// (`serializeTable`), perché lì ogni riga cambia comunque. Una tabella che
// sul disco è già incolonnata così resta incolonnata anche quando cambia una
// cella sola.
//
// Le pipe dentro una cella sono dati: nel testo sono `\|`, nel modello `|`.
// L'a capo dentro una cella si scrive `<br>`; un `<br>` letto resta testo
// della cella, che la Live mostra come a capo.

import { sortOrder } from "../../../../tabella/sort";
import { parseTsv as parseSheetTsv, tsvRows } from "../../../core/tsv";

export type TableAlign = "left" | "center" | "right" | null;

/// Una tabella come la vede la griglia: righe di testo, la prima è
/// l'intestazione, tutte lunghe quanto `aligns`.
export interface TableData {
  readonly rows: readonly (readonly string[])[];
  readonly aligns: readonly TableAlign[];
}

/// Una cella nella sorgente: l'intervallo fra le sue pipe, spazi compresi.
export interface CellSpan {
  readonly from: number;
  readonly to: number;
}

/// Una riga della sorgente.
export interface SourceLine {
  readonly from: number;
  readonly to: number;
  /// Il rientro prima della prima pipe.
  readonly prefix: string;
  readonly cells: readonly CellSpan[];
}

/// La tabella letta, con le coordinate da cui è stata letta.
export interface ParsedTable extends TableData {
  readonly source: string;
  /// Le righe della sorgente: intestazione, delimitatore, corpo.
  readonly lines: readonly SourceLine[];
}

/// Una posizione della griglia: `row` 0 è l'intestazione.
export interface GridPosition {
  readonly row: number;
  readonly col: number;
}

/// Un rettangolo di celle, estremi compresi.
export interface GridRange {
  readonly top: number;
  readonly left: number;
  readonly bottom: number;
  readonly right: number;
}

export interface TableChange {
  readonly from: number;
  readonly to: number;
  readonly insert: string;
}

// ── Lettura ──────────────────────────────────────────────────────────────────

/// Le celle di una riga, divise alle pipe che non sono precedute da un numero
/// dispari di backslash. La pipe iniziale e quella finale sono bordi, non
/// separatori di una cella vuota.
function splitLine(text: string, from: number): SourceLine {
  const prefix = /^[ \t]*/.exec(text)![0];
  const pipes: number[] = [];
  for (let i = prefix.length; i < text.length; i++) {
    if (text[i] !== "|") continue;
    let slashes = 0;
    for (let j = i - 1; j >= prefix.length && text[j] === "\\"; j--) slashes++;
    if (slashes % 2 === 0) pipes.push(i);
  }
  const bounds = [prefix.length - 1, ...pipes, text.length];
  const segments: CellSpan[] = [];
  for (let i = 0; i + 1 < bounds.length; i++) {
    segments.push({ from: bounds[i]! + 1, to: bounds[i + 1]! });
  }
  const blank = (span: CellSpan) => text.slice(span.from, span.to).trim() === "";
  if (pipes.length > 0 && segments.length > 0 && blank(segments[0]!) && pipes[0] === segments[0]!.to) segments.shift();
  if (pipes.length > 0 && segments.length > 0 && blank(segments[segments.length - 1]!)
    && pipes[pipes.length - 1] === segments[segments.length - 1]!.from - 1) segments.pop();
  return {
    from,
    to: from + text.length,
    prefix,
    cells: segments.map((span) => ({ from: from + span.from, to: from + span.to })),
  };
}

function cellText(source: string, span: CellSpan): string {
  return source.slice(span.from, span.to).trim().replace(/\\\|/g, "|");
}

const DELIMITER = /^(:?)-+(:?)$/;

/// Legge una tabella dal suo testo, o `null` se non lo è: servono
/// un'intestazione e una riga di delimitatori.
export function parseTable(source: string): ParsedTable | null {
  const texts = source.split("\n");
  if (texts.length < 2) return null;
  const lines: SourceLine[] = [];
  let offset = 0;
  for (const text of texts) {
    lines.push(splitLine(text, offset));
    offset += text.length + 1;
  }
  const delimiter = lines[1]!;
  const aligns: TableAlign[] = [];
  for (const span of delimiter.cells) {
    const match = DELIMITER.exec(source.slice(span.from, span.to).trim());
    if (!match) return null;
    aligns.push(match[1] && match[2] ? "center" : match[1] ? "left" : match[2] ? "right" : null);
  }
  if (aligns.length === 0) return null;
  const content = [lines[0]!, ...lines.slice(2)];
  const width = Math.max(aligns.length, ...content.map((line) => line.cells.length));
  while (aligns.length < width) aligns.push(null);
  const rows = content.map((line) => {
    const row = line.cells.map((span) => cellText(source, span));
    while (row.length < width) row.push("");
    return row;
  });
  return { rows, aligns, source, lines };
}

/// La riga della sorgente che porta la riga `row` della griglia.
export function sourceLineOf(parsed: ParsedTable, row: number): SourceLine | undefined {
  return parsed.lines[row === 0 ? 0 : row + 1];
}

/// Dove comincia il testo di una cella nella sorgente, spazi esclusi; `null`
/// per una cella vuota o che la riga non scrive.
export function cellContentStart(parsed: ParsedTable, row: number, col: number): number | null {
  const span = sourceLineOf(parsed, row)?.cells[col];
  if (!span) return null;
  const segment = parsed.source.slice(span.from, span.to);
  if (segment.trim() === "") return null;
  return span.from + /^\s*/.exec(segment)![0].length;
}

/// La cella che contiene un offset della sorgente, se c'è.
export function cellAtOffset(parsed: ParsedTable, offset: number): GridPosition | null {
  for (let index = 0; index < parsed.lines.length; index++) {
    if (index === 1) continue;
    const line = parsed.lines[index]!;
    if (offset < line.from || offset > line.to) continue;
    const row = index === 0 ? 0 : index - 1;
    const col = line.cells.findIndex((span) => offset >= span.from && offset <= span.to);
    return { row, col: Math.max(0, col) };
  }
  return null;
}

// ── Scrittura ────────────────────────────────────────────────────────────────

/// Le `|` di un testo protette con `\|`: una preceduta da un numero dispari di
/// `\` lo è già, e un'altra `\` la scoprirebbe.
export function escapePipes(text: string): string {
  return text.replace(/(\\*)\|/g, (run, slashes: string) => (slashes.length % 2 === 0 ? `${slashes}\\|` : run));
}

/// Il testo di una cella com'è nella sorgente: pipe protette, l'a capo come
/// `<br>` (GFM non ha righe dentro una cella).
export function escapeCell(text: string): string {
  return escapePipes(text.replace(/\r?\n/g, "<br>"));
}

/// Quante colonne occupa un testo in un carattere a larghezza fissa: i
/// caratteri larghi dell'Asia orientale e gli emoji ne prendono due, i segni
/// che si combinano nessuna. Basta perché le pipe tornino in colonna negli
/// editor di testo.
export function textWidth(text: string): number {
  let width = 0;
  for (const char of text) {
    const code = char.codePointAt(0)!;
    if (/\p{M}/u.test(char) || code === 0x200d || (code >= 0xfe00 && code <= 0xfe0f)) continue;
    const wide = (code >= 0x1100 && code <= 0x115f) || (code >= 0x2e80 && code <= 0xa4cf) || (code >= 0xac00 && code <= 0xd7a3)
      || (code >= 0xf900 && code <= 0xfaff) || (code >= 0xfe30 && code <= 0xfe4f) || (code >= 0xff00 && code <= 0xff60)
      || (code >= 0xffe0 && code <= 0xffe6) || (code >= 0x1f300 && code <= 0x1faff) || (code >= 0x20000 && code <= 0x3fffd);
    width += wide ? 2 : 1;
  }
  return width;
}

/// `text` portato a `width` colonne secondo l'allineamento della colonna.
function pad(text: string, width: number, align: TableAlign): string {
  const room = Math.max(0, width - textWidth(text));
  if (align === "right") return " ".repeat(room) + text;
  if (align === "center") return " ".repeat(Math.floor(room / 2)) + text + " ".repeat(room - Math.floor(room / 2));
  return text + " ".repeat(room);
}

/// La cella del delimitatore, lunga `width` (almeno tre trattini).
function delimiterCell(align: TableAlign, width = 3): string {
  const dashes = (count: number) => "-".repeat(Math.max(1, count));
  if (align === "center") return `:${dashes(width - 2)}:`;
  if (align === "left") return `:${dashes(width - 1)}`;
  if (align === "right") return `${dashes(width - 1)}:`;
  return dashes(width);
}

function rowLine(cells: readonly string[], prefix: string): string {
  return `${prefix}| ${cells.map(escapeCell).join(" | ")} |`;
}

/// La tabella incolonnata: ogni colonna larga quanto la sua cella più
/// lunga (almeno tre), le celle allineate come dice il delimitatore.
export function serializeTable(data: TableData, prefix = ""): string {
  const escaped = data.rows.map((row) => data.aligns.map((_, c) => escapeCell(row[c] ?? "")));
  const widths = data.aligns.map((_, c) => Math.max(3, ...escaped.map((row) => textWidth(row[c]!))));
  const line = (cells: readonly string[]) => `${prefix}| ${cells.map((cell, c) => pad(cell, widths[c]!, data.aligns[c] ?? null)).join(" | ")} |`;
  const lines = [
    line(escaped[0] ?? data.aligns.map(() => "")),
    `${prefix}| ${data.aligns.map((align, c) => delimiterCell(align, widths[c])).join(" | ")} |`,
    ...escaped.slice(1).map(line),
  ];
  return lines.join("\n");
}

/// Il cambio più piccolo da `before` a `after` dentro `[from, to)`: si
/// tolgono i caratteri uguali in testa e in coda.
function trimmed(before: string, after: string, from: number): TableChange | null {
  if (before === after) return null;
  let head = 0;
  const most = Math.min(before.length, after.length);
  while (head < most && before[head] === after[head]) head++;
  let tail = 0;
  while (tail < most - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++;
  return { from: from + head, to: from + before.length - tail, insert: after.slice(head, after.length - tail) };
}

/// Le modifiche più piccole che portano `before` a `after`. Con tante righe
/// quante prima ogni riga cambia soltanto dove cambia, e le righe uguali non
/// si toccano; così una tabella incolonnata riscritta non porta il cursore
/// degli altri riquadri fuori dal suo posto, perché i cambi si mappano.
function smallestChanges(before: string, after: string): TableChange[] {
  if (before === after) return [];
  const old = before.split("\n");
  const now = after.split("\n");
  if (old.length === now.length) {
    const changes: TableChange[] = [];
    let start = 0;
    for (let index = 0; index < old.length; start += old[index]!.length + 1, index++) {
      const change = trimmed(old[index]!, now[index]!, start);
      if (change) changes.push(change);
    }
    return changes;
  }
  // Righe aggiunte o tolte: un cambio solo, fra i caratteri uguali in testa e
  // in coda (che comprendono le righe uguali).
  const change = trimmed(before, after, 0);
  return change ? [change] : [];
}

function sameShape(parsed: TableData, next: TableData): boolean {
  if (parsed.rows.length !== next.rows.length || parsed.aligns.length !== next.aligns.length) return false;
  return parsed.aligns.every((align, index) => align === next.aligns[index]);
}

/// Un testo che, primo sulla riga senza una pipe davanti, aprirebbe un altro
/// blocco (una voce, un titolo, una citazione, un recinto, un blocco HTML) o
/// non si vedrebbe.
const NEEDS_BORDER = /^(?:$|>|#{1,6}(?:\s|$)|[-+*](?:\s|$)|\d{1,9}[.)](?:\s|$)|`{3}|~{3}|<[A-Za-z/!?])/;
/// Quattro spazi o una tabulazione in testa alla riga: in Markdown apre un
/// blocco di codice rientrato.
const INDENTED_CODE = /^(?: {4}| {0,3}\t)/;
/// Su una riga di una cella sola senza nessuna pipe, un separatore o la
/// sottolineatura di un titolo setext rompe la tabella.
const LONE_RULE = /^(?:=+|-+|([-_*])(?:[ \t]*\1){2,})$/;

/// Le modifiche che portano la sorgente da `parsed` a `next`, relative
/// all'inizio della tabella, in ordine e senza sovrapposizioni.
export function tableChanges(parsed: ParsedTable, next: TableData): TableChange[] {
  const prefix = parsed.lines[0]?.prefix ?? "";
  // Una tabella incolonnata come la scrive Fub resta incolonnata.
  if (!sameShape(parsed, next) || parsed.source === serializeTable(parsed, prefix)) {
    return smallestChanges(parsed.source, serializeTable(next, prefix));
  }
  const changes: TableChange[] = [];
  next.rows.forEach((row, r) => {
    const line = sourceLineOf(parsed, r)!;
    const changed = row.map((text, c) => text !== parsed.rows[r]![c]);
    if (!changed.some(Boolean)) return;
    // Una riga più corta dell'intestazione non ha dove scrivere la cella che
    // le manca: si riscrive la riga, e soltanto lei.
    if (changed.some((dirty, c) => dirty && c >= line.cells.length)) {
      changes.push({ from: line.from, to: line.to, insert: rowLine(row, line.prefix) });
      // Un'intestazione e un delimitatore di lunghezze diverse non sono più
      // una tabella.
      if (r === 0) {
        const { from, to, prefix: indent } = parsed.lines[1]!;
        changes.push({ from, to, insert: `${indent}| ${next.aligns.map((align) => delimiterCell(align)).join(" | ")} |` });
      }
      return;
    }
    // Senza la pipe di bordo una cella vuota all'estremo della riga non c'è: la
    // riga prende le sue pipe.
    const last = line.cells.length - 1;
    const bareStart = line.cells[0]!.from === line.from + line.prefix.length;
    const bareEnd = line.cells[last]!.to === line.to;
    const first = row[0]!;
    const firstNeedsBorder = bareStart && changed[0] && (
      NEEDS_BORDER.test(first.trim())
      || INDENTED_CODE.test(line.prefix + first)
      || (bareEnd && line.cells.length === 1 && LONE_RULE.test(first.trim()))
    );
    if (firstNeedsBorder || (bareEnd && changed[last] && row[last]!.trim() === "")) {
      changes.push({ from: line.from, to: line.to, insert: rowLine(row.slice(0, last + 1), line.prefix) });
      return;
    }
    changed.forEach((dirty, c) => {
      if (!dirty) return;
      const span = line.cells[c]!;
      const segment = parsed.source.slice(span.from, span.to);
      const content = escapeCell(row[c]!);
      const lead = segment.trim() === "" ? " " : /^\s*/.exec(segment)![0] || (c === 0 && bareStart ? "" : " ");
      const trail = segment.trim() === "" ? " " : /\s*$/.exec(segment)![0] || (c === last && bareEnd ? "" : " ");
      changes.push({ from: span.from, to: span.to, insert: content === "" ? " " : `${lead}${content}${trail}` });
    });
  });
  return changes;
}

/// Come `tableChanges`, ma la tabella da scrivere si calcola da `base`, una
/// sorgente di prima, e i cambi portano lì da `current`, la sorgente di
/// adesso. Le battute di una cella aperta passano da qui: ognuna riscrive la
/// cella come la scriverebbe la conferma partendo da prima della cella, così
/// gli spazi di un valore a metà («Prova ») non restano come imbottitura.
export function tableChangesSince(base: ParsedTable, current: string, next: TableData): TableChange[] {
  let target = base.source;
  for (const change of [...tableChanges(base, next)].sort((a, b) => b.from - a.from)) {
    target = `${target.slice(0, change.from)}${change.insert}${target.slice(change.to)}`;
  }
  return smallestChanges(current, target);
}

// ── Operazioni ───────────────────────────────────────────────────────────────

export function tableWidth(data: TableData): number {
  return data.aligns.length;
}

export function normalizeRange(anchor: GridPosition, focus: GridPosition): GridRange {
  return {
    top: Math.min(anchor.row, focus.row),
    bottom: Math.max(anchor.row, focus.row),
    left: Math.min(anchor.col, focus.col),
    right: Math.max(anchor.col, focus.col),
  };
}

export function inRange(range: GridRange, row: number, col: number): boolean {
  return row >= range.top && row <= range.bottom && col >= range.left && col <= range.right;
}

function emptyRow(width: number): string[] {
  return Array.from({ length: width }, () => "");
}

function mutable(data: TableData): string[][] {
  return data.rows.map((row) => [...row]);
}

/// Righe vuote nel corpo, a partire da `at` (mai sopra l'intestazione).
export function insertRows(data: TableData, at: number, count = 1): TableData {
  const rows = mutable(data);
  const index = Math.max(1, Math.min(rows.length, at));
  rows.splice(index, 0, ...Array.from({ length: count }, () => emptyRow(tableWidth(data))));
  return { rows, aligns: data.aligns };
}

/// Toglie le righe del corpo fra `from` e `to`; l'intestazione resta.
export function deleteRows(data: TableData, from: number, to: number): TableData {
  const start = Math.max(1, from);
  if (to < start) return data;
  const rows = mutable(data);
  rows.splice(start, to - start + 1);
  return { rows, aligns: data.aligns };
}

export function insertColumns(data: TableData, at: number, count = 1): TableData {
  const index = Math.max(0, Math.min(tableWidth(data), at));
  const rows = mutable(data).map((row) => {
    row.splice(index, 0, ...Array.from({ length: count }, () => ""));
    return row;
  });
  const aligns = [...data.aligns];
  aligns.splice(index, 0, ...Array.from({ length: count }, () => null));
  return { rows, aligns };
}

/// Toglie le colonne fra `from` e `to`, ma non l'ultima: una tabella senza
/// colonne non è una tabella.
export function deleteColumns(data: TableData, from: number, to: number): TableData {
  const count = to - from + 1;
  if (count <= 0 || count >= tableWidth(data)) return data;
  const rows = mutable(data).map((row) => {
    row.splice(from, count);
    return row;
  });
  const aligns = [...data.aligns];
  aligns.splice(from, count);
  return { rows, aligns };
}

/// Sposta di `delta` posti le righe del corpo fra `from` e `to` (in su se
/// negativo); fuori dal corpo non si va.
export function moveRows(data: TableData, from: number, to: number, delta: number): TableData {
  const start = Math.max(1, from);
  if (to < start || delta === 0 || !Number.isInteger(delta)) return data;
  if (start + delta < 1 || to + delta >= data.rows.length) return data;
  const rows = mutable(data);
  const block = rows.splice(start, to - start + 1);
  rows.splice(start + delta, 0, ...block);
  return { rows, aligns: data.aligns };
}

/// Sposta di `delta` posti le colonne fra `from` e `to`, con i loro
/// allineamenti (a sinistra se negativo).
export function moveColumns(data: TableData, from: number, to: number, delta: number): TableData {
  if (delta === 0 || !Number.isInteger(delta)) return data;
  if (from + delta < 0 || to + delta >= tableWidth(data)) return data;
  const shift = <T>(items: T[]): T[] => {
    const block = items.splice(from, to - from + 1);
    items.splice(from + delta, 0, ...block);
    return items;
  };
  return { rows: mutable(data).map(shift), aligns: shift([...data.aligns]) };
}

/// L'ordine delle celle di una colonna per il testo che mostrano: «**9**» vale
/// 9. Un testo tutto barrato resta com'è scritto, e non va in fondo fra le
/// celle vuote.
export function cellOrder(cells: readonly string[], direction: 1 | -1, language: string): number[] {
  return sortOrder(cells.map((text) => shownCellText(text) || text.trim()), direction, language);
}

/// Ordina il corpo secondo una colonna, con l'ordine della Tabella
/// (`tabella/sort.ts`): i numeri si confrontano come valori
/// (`-10 < -2 < 1,11 < 1.2`), e vengono prima del testo, che si confronta in
/// ordine naturale; le celle vuote restano in fondo in tutte e due le
/// direzioni. A parità, l'ordine di prima (D08). `language` è quella della
/// nota, o di Fub: all'italiana «1.234» viene dopo «5».
export function sortRows(data: TableData, col: number, direction: 1 | -1, language: string): TableData {
  const [header, ...body] = mutable(data);
  const ordered = cellOrder(body.map((row) => row[col] ?? ""), direction, language).map((index) => body[index]!);
  return { rows: header ? [header, ...ordered] : ordered, aligns: data.aligns };
}

export function setAlign(data: TableData, from: number, to: number, align: TableAlign): TableData {
  return { rows: data.rows, aligns: data.aligns.map((current, index) => (index >= from && index <= to ? align : current)) };
}

export function setCell(data: TableData, row: number, col: number, text: string): TableData {
  if (data.rows[row]?.[col] === undefined || data.rows[row]![col] === text) return data;
  const rows = mutable(data);
  rows[row]![col] = text;
  return { rows, aligns: data.aligns };
}

export function mapRange(data: TableData, range: GridRange, map: (text: string) => string): TableData {
  const rows = mutable(data);
  let touched = false;
  for (let row = range.top; row <= range.bottom && row < rows.length; row++) {
    for (let col = range.left; col <= range.right && col < rows[row]!.length; col++) {
      const next = map(rows[row]![col]!);
      if (next !== rows[row]![col]) {
        rows[row]![col] = next;
        touched = true;
      }
    }
  }
  return touched ? { rows, aligns: data.aligns } : data;
}

/// Come `mapRange` su più rettangoli: una cella che sta in due passa da `map`
/// una volta sola, sul testo di partenza.
function mapRanges(data: TableData, ranges: readonly GridRange[], map: (text: string) => string): TableData {
  const mapped = ranges.map((range) => mapRange(data, range, map));
  if (mapped.every((next) => next === data)) return data;
  const rows = data.rows.map((line, row) => line.map((text, col) =>
    mapped.map((next) => next.rows[row]![col]!).find((next) => next !== text) ?? text));
  return { rows, aligns: data.aligns };
}

export function clearRange(data: TableData, range: GridRange): TableData {
  return mapRange(data, range, () => "");
}

/// Incolla una matrice a partire da una cella, allargando la tabella quando
/// la matrice esce dai suoi bordi.
export function pasteMatrix(data: TableData, at: GridPosition, matrix: readonly (readonly string[])[]): TableData {
  if (matrix.length === 0) return data;
  const needRows = at.row + matrix.length;
  const needCols = at.col + Math.max(...matrix.map((row) => row.length));
  let next = data;
  if (needCols > tableWidth(next)) next = insertColumns(next, tableWidth(next), needCols - tableWidth(next));
  if (needRows > next.rows.length) next = insertRows(next, next.rows.length, needRows - next.rows.length);
  const rows = mutable(next);
  matrix.forEach((values, r) => values.forEach((value, c) => {
    rows[at.row + r]![at.col + c] = value;
  }));
  return { rows, aligns: next.aligns };
}

// ── Appunti ──────────────────────────────────────────────────────────────────

/// Le celle nel TSV dei fogli di calcolo ([`tsvRows`]): una cella con un tab
/// viaggia fra virgolette e torna com'era.
export function rangeTsv(data: TableData, range: GridRange): string {
  const rows: string[][] = [];
  for (let row = range.top; row <= range.bottom; row++) {
    const cells: string[] = [];
    for (let col = range.left; col <= range.right; col++) cells.push(data.rows[row]?.[col] ?? "");
    rows.push(cells);
  }
  return tsvRows(rows);
}

/// Il testo incollato come matrice, letto come il TSV dei fogli di calcolo: una
/// cella multilinea di un foglio resta una cella, e i suoi a capo diventano
/// `<br>` quando la tabella si scrive ([`escapeCell`]). Gli spazi ai bordi di
/// una cella non contano nella sorgente, e si tolgono.
export function parseTsv(text: string): string[][] {
  return parseSheetTsv(text).map((row) => row.map((cell) => cell.trim()));
}

// ── Formattazione in riga ────────────────────────────────────────────────────

function run(text: string, char: string, fromEnd: boolean): number {
  let count = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[fromEnd ? text.length - 1 - i : i] !== char) break;
    count++;
  }
  return count;
}

/// Il testo con gli escape e il codice inline spenti: i marcatori che restano
/// sono quelli che formattano.
export function bareMarkers(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; ) {
    if (text[i] === "\\" && i + 1 < text.length) {
      out += "  ";
      i += 2;
    } else if (text[i] === "`") {
      const length = run(text.slice(i), "`", false);
      const close = codeClose(text, i + length, length);
      const to = close === -1 ? i + length : close + length;
      out += close === -1 ? text.slice(i, to) : " ".repeat(to - i);
      i = to;
    } else {
      out += text[i];
      i++;
    }
  }
  return out;
}

/// Dove comincia la corsa di `length` backtick che chiude un codice inline.
function codeClose(text: string, from: number, length: number): number {
  for (let i = from; i < text.length; ) {
    if (text[i] !== "`") {
      i++;
      continue;
    }
    const found = run(text.slice(i), "`", false);
    if (found === length) return i;
    i += found;
  }
  return -1;
}

/// Le corse di un carattere in un testo, come lunghezze.
function runsOf(text: string, char: string): number[] {
  const runs: number[] = [];
  for (let i = 0; i < text.length; ) {
    if (text[i] !== char) {
      i++;
      continue;
    }
    const length = run(text.slice(i), char, false);
    runs.push(length);
    i += length;
  }
  return runs;
}

/// La cella è un codice inline solo, da un capo all'altro?
function isCode(text: string): boolean {
  const length = run(text, "`", false);
  if (length === 0 || length * 2 >= text.length + 1) return false;
  return codeClose(text, length, length) === text.length - length;
}

/// Un codice inline che mostra `text`: la corsa di backtick più lunga di
/// quelle dentro, e uno spazio ai bordi se il contenuto comincia o finisce con
/// un backtick o con uno spazio, che il parser altrimenti mangerebbe (D05).
function wrapCode(text: string): string {
  const fence = "`".repeat(Math.max(0, ...runsOf(text, "`")) + 1);
  const pad = /^[` ]|[` ]$/.test(text) && /[^ ]/.test(text) ? " " : "";
  return `${fence}${pad}${text}${pad}${fence}`;
}

function unwrapCode(text: string): string {
  const length = run(text, "`", false);
  const inner = text.slice(length, text.length - length);
  return inner.length >= 2 && inner.startsWith(" ") && inner.endsWith(" ") && /[^ ]/.test(inner) ? inner.slice(1, -1) : inner;
}

/// La cella è avvolta per intero dai marcatori, e da un tratto solo? Il
/// corsivo `*` si distingue dal grassetto `**` per la parità della corsa, come
/// nei comandi del profilo; `**uno** e **due**` sono due tratti, non uno che
/// va dalla prima all'ultima coppia (D04).
export function isWrapped(text: string, open: string, close: string): boolean {
  if (open === "`" && close === "`") return isCode(text);
  if (text.length < open.length + close.length || !text.startsWith(open) || !text.endsWith(close)) return false;
  const inside = text.slice(open.length, text.length - close.length);
  // Fra i due segni non c'è testo (`====`, `== ==`, `***`): sono caratteri
  // scritti, non una formattazione, e toglierli svuoterebbe la cella.
  if ([...inside].every((char) => char === open[0] || char.trim() === "")) return false;
  const inner = bareMarkers(inside);
  if (open === close && /^(.)\1?$/u.test(open) && (open[0] === "*" || open[0] === "_")) {
    const runs = runsOf(inner, open[0]);
    if (open.length === 1) {
      return run(text, open, false) % 2 === 1 && run(text, open, true) % 2 === 1 && runs.every((length) => length % 2 === 0);
    }
    return runs.every((length) => length < 2);
  }
  return !inner.includes(close);
}

/// Le celle non vuote dei rettangoli sono tutte avvolte?
export function rangesWrapped(data: TableData, ranges: readonly GridRange[], open: string, close: string): boolean {
  let any = false;
  for (const range of ranges) {
    for (let row = range.top; row <= range.bottom; row++) {
      for (let col = range.left; col <= range.right; col++) {
        const text = data.rows[row]?.[col] ?? "";
        if (text === "") continue;
        any = true;
        if (!isWrapped(text, open, close)) return false;
      }
    }
  }
  return any;
}

/// Il testo di una cella avvolta ([`isWrapped`]) senza i suoi marcatori.
export function unwrap(text: string, open: string, close: string): string {
  return open === "`" && close === "`" ? unwrapCode(text) : text.slice(open.length, text.length - close.length);
}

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

/// Mette o toglie un marcatore alle celle non vuote dei rettangoli: se sono
/// già tutte avvolte si tolgono, altrimenti si avvolgono quelle che non lo sono.
/// Una cella in più rettangoli cambia una volta sola. `inside` prepara il testo
/// che va fra i marcatori.
export function toggleWrap(data: TableData, ranges: readonly GridRange[], open: string, close = open, inside = (text: string): string => text): TableData {
  const unwrapping = rangesWrapped(data, ranges, open, close);
  return mapRanges(data, ranges, (text) => {
    if (text === "") return text;
    if (unwrapping) return unwrap(text, open, close);
    if (isWrapped(text, open, close)) return text;
    return open === "`" && close === "`" ? wrapCode(text) : `${open}${inside(text)}${close}`;
  });
}

const WRAPPERS: readonly (readonly [string, string])[] = [
  ["**", "**"], ["__", "__"], ["~~", "~~"], ["==", "=="], ["`", "`"], ["*", "*"], ["_", "_"],
];

/// Toglie dalle celle i marcatori che le avvolgono per intero.
export function clearFormatting(data: TableData, ranges: readonly GridRange[]): TableData {
  return mapRanges(data, ranges, (text) => {
    let current = text;
    for (let changed = true; changed;) {
      changed = false;
      for (const [open, close] of WRAPPERS) {
        if (isWrapped(current, open, close)) {
          current = unwrap(current, open, close);
          changed = true;
        }
      }
    }
    return current;
  });
}

// ── Nomi ─────────────────────────────────────────────────────────────────────

/// Il nome di una colonna come in un foglio di calcolo (A … Z, AA, AB …): la
/// regola è della Tabella.
export { columnName } from "../../../../tabella/frame/pieces";
