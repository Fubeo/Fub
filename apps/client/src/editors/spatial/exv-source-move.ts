// La Sorgente del disegno quando il file cambia da fuori: ciò che si è battuto
// e non si è ancora scritto passa sul testo nuovo, e il cursore con lui.
//
// Se le due modifiche toccano parti diverse valgono entrambe. Se toccano la
// stessa, resta il testo da fuori e subito dopo ciò che si è battuto, a parole
// intere: niente di nessuno dei due sparisce senza che si veda. Ciò che si è
// solo tolto non aggiunge niente: resta ciò che è arrivato da fuori.
import {
  applyOperation,
  operationFromText,
  transformPair,
  type TextEdit,
  type TextOperation,
} from "../core/text-operation";
import { alignSequences } from "../../ui/compare";

export interface MovedText {
  readonly text: string;
  /** Dove finisce nel testo nuovo una posizione del testo battuto. */
  at(pos: number): number;
}

/** Porta su `next` ciò che `typed` cambia di `base`. */
export function moveTyped(base: string, typed: string, next: string): MovedText {
  const outside = stepTo(base, next);
  const [mine] = operationFromText(base, typed).edits;
  if (!mine) return { text: next, at: (pos) => through(pos, outside.edits) };
  if (typed === next) return { text: next, at: (pos) => pos };
  const pair = transformPair(operationFromText(base, typed), outside);
  if (pair) return { text: applyOperation(next, pair[0]), at: (pos) => through(pos, pair[1].edits) };

  if (!mine.inserted) return moveCut(mine, next, outside);

  const same = outside.edits.some((e) => e.from === mine.from && e.to === mine.to && e.inserted === mine.inserted);
  // Le parole intere: di «Cielo» scritto su «Ciao» non resta «el».
  let from = mine.from;
  let end = mine.from + mine.inserted.length;
  if (word(typed, from) || word(base, from)) while (word(typed, from - 1)) from--;
  if (word(typed, end - 1) || word(base, mine.to - 1)) while (word(typed, end)) end++;
  const words = same ? "" : typed.slice(from, end);
  const last = outside.edits.filter((e) => e.from <= mine.to && e.to >= mine.from).pop()!;
  let put = through(last.from, outside.edits) + last.inserted.length;
  while (word(next, put - 1) && word(next, put)) put++;
  const grown = typed.length - base.length;
  return {
    text: next.slice(0, put) + words + next.slice(put),
    at(pos) {
      if (!same && pos >= from && pos <= end) return put + pos - from;
      if (same && pos >= mine.from && pos <= mine.from + mine.inserted.length) return through(mine.from, outside.edits) + pos - mine.from;
      const to = through(pos <= mine.from ? pos : Math.max(mine.from, pos - grown), outside.edits);
      return to > put ? to + words.length : to;
    },
  };
}

/** Toglie da `next` ciò che resta di un pezzo tolto da `base`: ciò che è arrivato da fuori lì dentro rimane. */
function moveCut(mine: TextEdit, next: string, outside: TextOperation): MovedText {
  let { from, to } = mine;
  // Fra due emoji che cominciano uguali il pezzo tolto può cadere a metà di tutte e due.
  if (low(mine.deleted, 0) && high(mine.deleted, to - from - 1)) (from--, to--);
  const edits: TextEdit[] = [];
  const cut = (a: number, b: number, delta: number): void => {
    if (b > a) edits.push({ from: a + delta, to: b + delta, deleted: next.slice(a + delta, b + delta), inserted: "" });
  };
  let at = from;
  let delta = 0;
  for (const e of outside.edits) {
    if (e.from > to) break;
    if (e.to >= from) cut(at, Math.min(e.from, to), delta);
    at = Math.max(at, e.to);
    delta += e.inserted.length - e.deleted.length;
  }
  cut(at, to, delta);
  const gone = edits.reduce((sum, e) => sum + e.deleted.length, 0);
  return {
    text: applyOperation(next, { beforeLength: next.length, afterLength: next.length - gone, edits }),
    at: (pos) => through(through(pos <= from ? pos : pos + to - from, outside.edits), edits),
  };
}

/** Quanti caratteri di `root` stanno prima di un punto della scelta; `null` se il punto è fuori. */
export function textOffset(root: Node, node: Node | null, offset: number): number | null {
  if (!node || !root.contains(node)) return null;
  const range = document.createRange();
  range.setStart(root, 0);
  range.setEnd(node, offset);
  return range.toString().length;
}

const high = (text: string, at: number): boolean => /[\ud800-\udbff]/.test(text[at] ?? "");
const low = (text: string, at: number): boolean => /[\udc00-\udfff]/.test(text[at] ?? "");
const word = (text: string, at: number): boolean => at >= 0 && at < text.length && /[\p{L}\p{M}\p{N}_\p{Cs}]/u.test(text[at]);

/** Una posizione prima delle modifiche, detta dopo; dentro un pezzo sostituito resta nel pezzo nuovo. */
function through(pos: number, edits: readonly TextEdit[]): number {
  let delta = 0;
  for (const e of edits) {
    if (pos <= e.from) break;
    if (pos < e.to) return e.from + delta + Math.min(pos - e.from, e.inserted.length);
    delta += e.inserted.length - e.deleted.length;
  }
  return pos + delta;
}

/** Quante celle e quante righe si confrontano al più: oltre, ciò che resta è un pezzo solo. */
const MAX_CELLS = 8_000_000;
const MAX_LINES = 8_000_000;

/**
 * Il passo da `base` a `next`, un pezzo per ogni gruppo di righe cambiate. Con
 * un pezzo solo, due elementi cambiati coprirebbero anche tutto ciò che sta in
 * mezzo. Le righe che ci sono una volta sola da tutte e due le parti (in un
 * disegno, gli id) dividono il testo in tratti corti, e in ognuno si cerca la
 * parte comune più lunga: il lavoro cresce con le righe, non col loro quadrato.
 */
function stepTo(base: string, next: string): TextOperation {
  const lines = (text: string): string[] => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const a = lines(base);
  const b = lines(next);
  const edits: TextEdit[] = [];
  let at = 0;
  let deleted = "";
  let inserted = "";
  const close = (): void => {
    for (const e of operationFromText(deleted, inserted).edits) {
      // Un'emoji cambiata è una lettera sola, non mezza.
      const l = high(deleted, e.from - 1) && (low(deleted, e.from) || low(inserted, e.from)) ? 1 : 0;
      const r = low(deleted, e.to) && (high(deleted, e.to - 1) || high(e.inserted, e.inserted.length - 1)) ? 1 : 0;
      const [from, to] = [e.from - l, e.to + r];
      edits.push({ from: at + from, to: at + to, deleted: deleted.slice(from, to), inserted: inserted.slice(from, inserted.length - (deleted.length - to)) });
    }
    at += deleted.length;
    deleted = "";
    inserted = "";
  };
  const same = (line: string): void => {
    close();
    at += line.length;
  };
  let cells = MAX_CELLS;
  let budget = MAX_LINES;
  const walk = (a0: number, a1: number, b0: number, b1: number): void => {
    while (a0 < a1 && b0 < b1 && a[a0] === b[b0]) (same(a[a0++]), b0++);
    let tail = 0;
    while (a0 < a1 - tail && b0 < b1 - tail && a[a1 - tail - 1] === b[b1 - tail - 1]) tail++;
    const [aEnd, bEnd] = [a1 - tail, b1 - tail];
    budget -= aEnd - a0 + bEnd - b0;
    const rows = (aEnd - a0) * (bEnd - b0);
    const pairs = rows > 0 && budget > 0 ? anchors(a, a0, aEnd, b, b0, bEnd) : [];
    if (pairs.length) {
      for (const [i, j] of pairs) {
        walk(a0, i, b0, j);
        same(a[i]);
        a0 = i + 1;
        b0 = j + 1;
      }
      walk(a0, aEnd, b0, bEnd);
    } else {
      const few = rows > 0 && rows <= cells ? alignSequences(a.slice(a0, aEnd), b.slice(b0, bEnd)) : null;
      if (few) cells -= rows;
      for (const row of few ?? []) {
        if (row.kind === "same") same(row.a);
        else if (row.kind === "del") deleted += row.value;
        else inserted += row.value;
      }
      if (!few) {
        deleted += a.slice(a0, aEnd).join("");
        inserted += b.slice(b0, bEnd).join("");
      }
    }
    for (let k = aEnd; k < a1; k++) same(a[k]);
  };
  walk(0, a.length, 0, b.length);
  close();
  return { beforeLength: base.length, afterLength: next.length, edits };
}

/** Le righe uniche in tutti e due i tratti, nella sequenza più lunga che ha lo stesso ordine. */
function anchors(a: readonly string[], a0: number, a1: number, b: readonly string[], b0: number, b1: number): Array<readonly [number, number]> {
  const once = (lines: readonly string[], from: number, to: number): Map<string, number> => {
    const seen = new Map<string, number>();
    for (let i = from; i < to; i++) seen.set(lines[i], seen.has(lines[i]) ? -1 : i);
    return seen;
  };
  const inB = once(b, b0, b1);
  const pairs: Array<readonly [number, number]> = [];
  for (const [line, i] of once(a, a0, a1)) {
    const j = inB.get(line) ?? -1;
    if (i >= 0 && j >= 0) pairs.push([i, j]);
  }
  // La sottosequenza crescente più lunga: `ends[k]` chiude la migliore di `k + 1` coppie.
  const ends: number[] = [];
  const before: number[] = [];
  pairs.forEach(([, j], n) => {
    let lo = 0;
    let hi = ends.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (pairs[ends[mid]][1] < j) lo = mid + 1;
      else hi = mid;
    }
    before[n] = lo ? ends[lo - 1] : -1;
    ends[lo] = n;
  });
  const out: Array<readonly [number, number]> = [];
  for (let n = ends.length ? ends[ends.length - 1] : -1; n >= 0; n = before[n]) out.push(pairs[n]);
  return out.reverse();
}
