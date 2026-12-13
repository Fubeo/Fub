// Il testo della sorgente: BOM, terminatori di riga e le due coordinate degli
// span (formato della scena, §2).
//
// Una scena ha due lettori di offset. Il provider e l'indice di Fub parlano in
// byte UTF-8 sul file intero, BOM compreso; la superficie parla in unità
// UTF-16 sul testo normalizzato a LF, come la `DocumentSession`: il BOM è un
// carattere (`U+FEFF`, un'unità) e ogni `\r\n` o `\r` diventa un solo `\n`. È
// la regola di `fub-scene` (`text.rs`), e uno span porta tutte e due.
//
// Qui la sorgente è una stringa JavaScript, e il lettore la scorre per indici
// UTF-16 grezzi: [`SourceText`] li traduce nelle due coordinate. Tiene solo le
// posizioni dei caratteri non ASCII e dei `\r\n`, così un file ASCII con LF
// non costa memoria in più e una traduzione è una ricerca binaria.

import { commonEnds } from "../../core/text-operation";

/// Il BOM UTF-8 come carattere.
export const BOM = "﻿";

/// Con che terminatore va a capo un file, come `Newline` di `fub-abi`.
export type LineEnding = "lf" | "crlf" | "cr" | "mixed";

/// Un intervallo semiaperto `[from, to)` nelle due coordinate: `bytes` sono
/// byte UTF-8 sul file intero, BOM compreso; `utf16` sono unità UTF-16 sul
/// testo normalizzato a LF, BOM compreso.
export interface Span {
  readonly bytes: readonly [number, number];
  readonly utf16: readonly [number, number];
}

/// Quante unità UTF-16 occupa il BOM in testa a `source`: `1` oppure `0`.
export function bomUnits(source: string): number {
  return source.charCodeAt(0) === 0xfeff ? 1 : 0;
}

/// Quanti byte occupa `text` in UTF-8. Un surrogato isolato vale i tre byte di
/// `U+FFFD`, come lo scrive `TextEncoder`.
export function utf8Length(text: string): number {
  let bytes = text.length;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x80) continue;
    if (c < 0x800) {
      bytes += 1;
    } else if (c >= 0xd800 && c <= 0xdbff && isLow(text.charCodeAt(i + 1))) {
      // Quattro byte per due unità.
      bytes += 2;
      i++;
    } else {
      bytes += 2;
    }
  }
  return bytes;
}

/// Un testo e i suoi byte UTF-8, già contati.
export interface Measured {
  readonly text: string;
  readonly bytes: number;
}

/// I byte UTF-8 di `text`, da quelli di `known`, un testo che gli somiglia:
/// si contano solo le unità fra il prefisso e il suffisso comuni. Una coppia
/// surrogata sul bordo resta tutta nel mezzo, dove vale quattro byte.
/// `ends`, se si sanno già, sono il prefisso e il suffisso comuni dei due.
export function utf8LengthFrom(known: Measured, text: string, ends: readonly [number, number] = commonEnds(known.text, text)): number {
  let [prefix, suffix] = ends;
  if (prefix > 0 && isHigh(text.charCodeAt(prefix - 1))) prefix--;
  if (suffix > 0 && isLow(text.charCodeAt(text.length - suffix))) suffix--;
  return known.bytes - utf8Length(known.text.slice(prefix, known.text.length - suffix)) + utf8Length(text.slice(prefix, text.length - suffix));
}

function isHigh(c: number): boolean {
  return c >= 0xd800 && c <= 0xdbff;
}

function isLow(c: number): boolean {
  return c >= 0xdc00 && c <= 0xdfff;
}

/// Quanti `\r\n`, `\n` soli e `\r` soli contiene `source`.
function counts(source: string): [crlf: number, lf: number, cr: number] {
  let crlf = 0;
  let lf = 0;
  let cr = 0;
  for (let i = source.indexOf("\r"); i >= 0; i = source.indexOf("\r", i + 1)) {
    if (source.charCodeAt(i + 1) === 0x0a) crlf++;
    else cr++;
  }
  for (let i = source.indexOf("\n"); i >= 0; i = source.indexOf("\n", i + 1)) lf++;
  return [crlf, lf - crlf, cr];
}

/// I terminatori che `source` usa davvero.
export function lineEndingOf(source: string): LineEnding {
  const [crlf, lf, cr] = counts(source);
  if (crlf > 0 && lf === 0 && cr === 0) return "crlf";
  if (crlf === 0 && lf === 0 && cr > 0) return "cr";
  if (crlf === 0 && cr === 0) return "lf";
  return "mixed";
}

/// Il terminatore di una riga nuova dentro `source`: il più frequente; a pari
/// conteggio `\r\n`, poi `\n`; `\n` se non ce n'è nessuno. Non risponde mai
/// `mixed`.
export function lineBreakOf(source: string): Exclude<LineEnding, "mixed"> {
  const [crlf, lf, cr] = counts(source);
  if (crlf === 0 && lf === 0 && cr === 0) return "lf";
  if (crlf >= lf && crlf >= cr) return "crlf";
  return lf >= cr ? "lf" : "cr";
}

/// Il testo di un terminatore.
export function newline(ending: Exclude<LineEnding, "mixed">): string {
  return ending === "crlf" ? "\r\n" : ending === "cr" ? "\r" : "\n";
}

/// Il testo che vede la shell: `\r\n` e `\r` diventano `\n`.
export function normalizeEol(text: string): string {
  return text.indexOf("\r") < 0 ? text : text.replace(/\r\n?/g, "\n");
}

/// L'ultimo indice di `sorted` con valore minore di `value`, più uno: quanti
/// valori stanno prima di `value`.
function countBelow(sorted: Int32Array, length: number, value: number): number {
  let lo = 0;
  let hi = length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (sorted[mid]! < value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/// Una sorgente con le sue coordinate: indici UTF-16 grezzi, byte UTF-8 e
/// unità UTF-16 sul testo a LF.
export class SourceText {
  readonly text: string;
  /// I byte UTF-8 del file intero.
  readonly byteLength: number;
  /// L'indice di ogni carattere non ASCII, in ordine.
  private readonly wide: Int32Array;
  /// I byte in più delle unità fino a quel carattere compreso.
  private readonly extra: Int32Array;
  private readonly wideCount: number;
  /// L'indice di ogni `\r` seguito da `\n`.
  private readonly crlf: Int32Array;
  private readonly crlfCount: number;
  /// L'inizio di ogni riga, calcolato alla prima richiesta di un rientro.
  private lineStarts: Int32Array | null = null;
  private lineCount = 0;

  /// Con `before`, le coordinate di un testo uguale a `text` nelle prime
  /// `kept` unità e nelle ultime `keptEnd`: di quelle parti si riprende ciò
  /// che si sa, spostando quel che sta in fondo, e si scorre solo il mezzo.
  /// Un tratto in un disegno grande non rilegge i megabyte intorno.
  constructor(text: string, before: SourceText | null = null, kept = 0, keptEnd = 0) {
    this.text = text;
    // Si riparte dalla differenza, mai fra le due metà di una coppia
    // surrogata; le coppie `\r\n` e le righe si rileggono da un'unità prima,
    // dove un `\r` può trovare adesso il suo `\n`.
    let from = before === null ? 0 : Math.min(kept, before.text.length, text.length);
    if (from > 0 && isLow(text.charCodeAt(from)) && isHigh(text.charCodeAt(from - 1))) from--;
    // La coda uguale non tocca il mezzo e non comincia con la seconda metà
    // di una coppia, né nel testo nuovo né nel vecchio: nei due la stessa
    // unità vale come coppia o da sola. `stop` è dove finisce il mezzo nel
    // testo nuovo, `oldStop` nel vecchio.
    let tail = before === null ? 0 : Math.max(0, Math.min(keptEnd, text.length - from, before.text.length - from));
    while (
      tail > 0 &&
      isLow(text.charCodeAt(text.length - tail)) &&
      (isHigh(text.charCodeAt(text.length - tail - 1)) || isHigh(before!.text.charCodeAt(before!.text.length - tail - 1)))
    ) {
      tail--;
    }
    const stop = text.length - tail;
    const oldStop = before === null ? 0 : before.text.length - tail;
    const shift = stop - oldStop;
    let wide = new Int32Array(16);
    let extra = new Int32Array(16);
    let count = 0;
    let total = 0;
    if (before !== null && from > 0) {
      count = countBelow(before.wide, before.wideCount, from);
      wide = new Int32Array(Math.max(16, count * 2));
      extra = new Int32Array(wide.length);
      wide.set(before.wide.subarray(0, count));
      extra.set(before.extra.subarray(0, count));
      total = count === 0 ? 0 : extra[count - 1]!;
    }
    // Il motore delle espressioni regolari salta l'ASCII molto più in fretta
    // di un ciclo sulle unità: si guardano una per una solo le serie di
    // caratteri non ASCII, che tengono anche entrambe le metà di una coppia.
    // La ricerca si ferma a `stop`: un taglio del testo non lo copia.
    const scanned = stop === text.length ? text : text.slice(0, stop);
    const runs = /[^\x00-\x7f]+/g;
    runs.lastIndex = from;
    for (let run = runs.exec(scanned); run !== null; run = runs.exec(scanned)) {
      const end = runs.lastIndex;
      for (let i = run.index; i < end; i++) {
        const c = text.charCodeAt(i);
        const start = i;
        if (c < 0x800) {
          total += 1;
        } else {
          // Tre byte per un'unità, o quattro per due.
          total += 2;
          if (c >= 0xd800 && c <= 0xdbff && isLow(text.charCodeAt(i + 1))) i++;
        }
        if (count === wide.length) {
          wide = grow(wide);
          extra = grow(extra);
        }
        wide[count] = start;
        extra[count] = total;
        count++;
      }
    }
    if (before !== null && tail > 0) {
      // I caratteri della coda, spostati, coi byte in più del mezzo nuovo
      // al posto di quelli del vecchio.
      const first = countBelow(before.wide, before.wideCount, oldStop);
      const added = total - (first === 0 ? 0 : before.extra[first - 1]!);
      const need = count + before.wideCount - first;
      if (need > wide.length) {
        const bigger = new Int32Array(need);
        bigger.set(wide.subarray(0, count));
        wide = bigger;
        const more = new Int32Array(need);
        more.set(extra.subarray(0, count));
        extra = more;
      }
      for (let j = first; j < before.wideCount; j++) {
        wide[count] = before.wide[j]! + shift;
        extra[count] = before.extra[j]! + added;
        count++;
      }
      total = count === 0 ? 0 : extra[count - 1]!;
    }
    this.wide = wide;
    this.extra = extra;
    this.wideCount = count;
    this.byteLength = text.length + total;

    let crlf = new Int32Array(16);
    let pairs = 0;
    // Una coppia che comincia prima di `from - 1` sta tutta nella parte
    // uguale.
    const pairsFrom = Math.max(0, from - 1);
    if (before !== null && pairsFrom > 0) {
      pairs = countBelow(before.crlf, before.crlfCount, pairsFrom);
      crlf = new Int32Array(Math.max(16, pairs * 2));
      crlf.set(before.crlf.subarray(0, pairs));
    }
    // Una coppia che comincia prima di `stop` è del mezzo: può finire nella
    // coda, che allora la ritrova uguale.
    // La ricerca si ferma lì anche in un testo senza `\r`: un taglio non copia.
    const paired = stop + 1 >= text.length ? text : text.slice(0, stop + 1);
    for (let i = paired.indexOf("\r\n", pairsFrom); i >= 0 && i < stop; i = paired.indexOf("\r\n", i + 2)) {
      if (pairs === crlf.length) crlf = grow(crlf);
      crlf[pairs++] = i;
    }
    if (before !== null && tail > 0) {
      for (let j = countBelow(before.crlf, before.crlfCount, oldStop); j < before.crlfCount; j++) {
        if (pairs === crlf.length) crlf = grow(crlf);
        crlf[pairs++] = before.crlf[j]! + shift;
      }
    }
    this.crlf = crlf;
    this.crlfCount = pairs;
    // La prima riga comincia dopo il BOM, che sta sempre nella parte uguale.
    if (before?.lineStarts != null && from > 1) this.reuseLines(before.lineStarts, before.lineCount, from, tail > 0 ? stop : text.length, oldStop, shift);
  }

  /// Le righe che cominciano prima di `from`, riprese da un testo uguale fino
  /// a lì; le altre si cercano da `from - 1`, dove un terminatore può dare
  /// una riga che comincia proprio a `from`.
  ///
  /// Con una coda uguale, i terminatori si cercano solo prima di `stop`, e le
  /// righe che cominciano dopo `oldStop` nel testo vecchio si spostano di
  /// `shift`: la riga che comincia proprio lì la dà il terminatore del mezzo.
  private reuseLines(previous: Int32Array, previousCount: number, from: number, stop: number, oldStop: number, shift: number): void {
    const count = countBelow(previous, previousCount, from);
    let starts = new Int32Array(Math.max(64, count * 2));
    starts.set(previous.subarray(0, count));
    let scanned = this.scanLines(starts, count, from - 1, stop);
    if (stop < this.text.length) {
      starts = scanned.starts;
      let total = scanned.count;
      for (let j = countBelow(previous, previousCount, oldStop + 1); j < previousCount; j++) {
        if (total === starts.length) starts = grow(starts);
        starts[total++] = previous[j]! + shift;
      }
      scanned = { starts, count: total };
    }
    this.lineStarts = scanned.starts;
    this.lineCount = scanned.count;
  }

  /// Il byte UTF-8 dell'indice UTF-16 grezzo `index`.
  byteOf(index: number): number {
    const k = countBelow(this.wide, this.wideCount, index);
    return index + (k === 0 ? 0 : this.extra[k - 1]!);
  }

  /// L'offset UTF-16 sul testo a LF dell'indice grezzo `index`. Un indice fra
  /// `\r` e `\n` vale quanto quello prima del `\r`: nel testo a LF la coppia è
  /// un carattere solo.
  lfOffset(index: number): number {
    return index - countBelow(this.crlf, this.crlfCount, index);
  }

  /// Lo span degli indici grezzi `[from, to)`.
  span(from: number, to: number): Span {
    return {
      bytes: [this.byteOf(from), this.byteOf(to)],
      utf16: [this.lfOffset(from), this.lfOffset(to)],
    };
  }

  /// L'indice grezzo dell'offset `offset` sul testo a LF: il contrario di
  /// [`lfOffset`], che cade sempre prima di un `\r\n`.
  rawOf(offset: number): number {
    // Fra le coppie prima dell'indice grezzo ce ne sono k quando
    // crlf[k-1] - (k-1) < offset: l'offset a LF di ogni `\r` è crescente.
    let lo = 0;
    let hi = this.crlfCount;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (this.crlf[mid]! - mid < offset) lo = mid + 1;
      else hi = mid;
    }
    return offset + lo;
  }

  /// Il rientro della riga su cui comincia l'indice `index`: gli spazi e le
  /// tabulazioni in testa alla riga, fino a `index` al più. La prima riga
  /// comincia dopo il BOM; un `\r` da solo va a capo.
  indent(index: number): string {
    const starts = this.lines();
    let lo = 0;
    let hi = this.lineCount;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (starts[mid]! <= index) lo = mid + 1;
      else hi = mid;
    }
    const start = Math.min(starts[Math.max(lo - 1, 0)]!, index);
    let end = start;
    while (end < index) {
      const c = this.text.charCodeAt(end);
      if (c !== 0x20 && c !== 0x09) break;
      end++;
    }
    return this.text.slice(start, end);
  }

  private lines(): Int32Array {
    if (this.lineStarts !== null) return this.lineStarts;
    const starts = new Int32Array(64);
    starts[0] = bomUnits(this.text);
    const scanned = this.scanLines(starts, 1, 0);
    this.lineStarts = scanned.starts;
    this.lineCount = scanned.count;
    return scanned.starts;
  }

  /// Aggiunge a `starts`, che ne ha `count`, gli inizi delle righe dopo i
  /// terminatori che stanno da `from` in poi, prima di `to`.
  private scanLines(starts: Int32Array<ArrayBuffer>, count: number, from: number, to = this.text.length): { starts: Int32Array<ArrayBuffer>; count: number } {
    // Si cercano i due terminatori con `indexOf`, che è nativo: un `\r`
    // prima del prossimo `\n` va a capo da solo, se non gli sta attaccato.
    // Fino a `to` compreso, per vedere un `\n` attaccato all'ultimo `\r`; un
    // taglio non copia, e un testo senza `\r` non si scorre fino in fondo.
    const text = to + 1 >= this.text.length ? this.text : this.text.slice(0, to + 1);
    let lf = text.indexOf("\n", from);
    let cr = text.indexOf("\r", from);
    while (lf >= 0 || cr >= 0) {
      let start: number;
      if (cr >= 0 && (lf < 0 || cr < lf)) {
        if (cr >= to) break;
        start = cr + 1 === lf ? -1 : cr + 1;
        cr = text.indexOf("\r", cr + 1);
      } else {
        if (lf >= to) break;
        start = lf + 1;
        lf = text.indexOf("\n", lf + 1);
      }
      if (start < 0) continue;
      if (count === starts.length) starts = grow(starts);
      starts[count++] = start;
    }
    return { starts, count };
  }
}

function grow(array: Int32Array<ArrayBuffer>): Int32Array<ArrayBuffer> {
  const bigger = new Int32Array(array.length * 2);
  bigger.set(array);
  return bigger;
}
