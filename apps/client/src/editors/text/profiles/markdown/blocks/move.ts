// Spostare i blocchi (H5): un blocco si sposta con i suoi figli, fra i suoi
// fratelli — le voci sorelle dentro un elenco, i blocchi di primo livello
// fuori. Una transazione sola, un passo di annulla: i byte del blocco restano
// quelli, cambiano soltanto le righe vuote intorno, quanto serve perché il
// Markdown si legga ancora come prima. I numeri delle voci li sistema la
// rinumerazione (D4), che ascolta lo spostamento.
import { EditorSelection, type EditorState, type SelectionRange, type StateCommand, type TransactionSpec } from "@codemirror/state";
import { BORN, blockGesture } from "../block-gesture";
import { withLineBreaks } from "../../../line-breaks";
import { type Block } from "./model";
import { pinnedHeadCount } from "./header-guard";
import { breaks, chosenText, chunksOf, closerOf, gapAfter, goneOf, isListItem, type Gone, type Layout, layoutOf, type Piece } from "./pieces";
import { blankLines, type Provenance, sealed } from "./seams";
import { modelOf, touchedBlocks } from "./transform";

export { isListItem } from "./pieces";

/// I fratelli di `index`: i blocchi con lo stesso genitore, in ordine.
export function siblingsOf(blocks: readonly Block[], index: number): number[] {
  const parent = blocks[index]!.parent;
  const out: number[] = [];
  for (let i = parent + 1; i < blocks.length; i++) {
    const block = blocks[i]!;
    if (block.depth < blocks[index]!.depth) break;
    if (block.parent === parent) out.push(i);
  }
  return out;
}

/// Il frontmatter resta sempre il primo blocco della nota: se il primo fratello
/// è lui, nessun blocco gli passa davanti e lui non si sposta.
export function pinnedFirst(blocks: readonly Block[], sibs: readonly number[]): boolean {
  return sibs.length > 0 && blocks[sibs[0]!]!.kind === "frontmatter";
}

/// Le righe vuote fra due blocchi che diventano vicini. Due voci tengono il
/// passo stretto dell'elenco; un blocco che non è una voce, accanto a un
/// altro, vuole una riga vuota, o il Markdown lo attaccherebbe al vicino.
/// Dopo un titolo no: il titolo è una riga sola e niente gli si attacca, e
/// un elenco scritto subito sotto il suo titolo resta lì, senza una riga
/// vuota nuova in mezzo. Il testo di nessuno (`null`) la vuole sempre.
export function gapBetween(left: Block | null, right: Block | null, base: string): string {
  if (base.includes("\n\n") || left?.kind === "heading") return base;
  return isListItem(left) && isListItem(right) ? base : "\n\n";
}

/// Le righe vuote fra due pezzi che diventano vicini quando i fratelli della
/// tratta `[a, b]` (pezzi di `layoutOf`) vanno davanti al pezzo `p`. Le righe
/// vuote dicono dove un elenco finisce: restano al loro posto, e si spostano i
/// blocchi, così spostare il primo o l'ultimo compito non porta con sé la
/// riga vuota che chiude l'elenco.
///
/// - Due vicini che lo erano già tengono le righe che avevano.
/// - Il buco lasciato dalla tratta tiene la più larga delle due: togliere
///   l'ultima voce di un elenco non attacca l'elenco al blocco dopo.
/// - Al posto d'arrivo, fra un blocco e l'altro di un elenco stretto, la
///   tratta di voci entra nell'elenco. Dove c'era una riga vuota (la fine di
///   un elenco), una voce si attacca all'elenco vicino, quello del suo tipo
///   se sono due, e la riga vuota resta dall'altra parte.
/// - Due voci scelte col testo di nessuno in mezzo, che resta lì, si
///   ritrovano strette.
function gapsForMove(pieces: readonly Piece[], a: number, b: number, p: number, gap: (k: number) => string | null): (prev: number, k: number) => string {
  const block = (k: number) => pieces[k]!.block;
  const chosen = (k: number) => k >= a && k <= b && block(k) !== null;
  // Un blocco che non è una voce, in mezzo a un elenco stretto, lo spezza con
  // due righe vuote che vuole lui (IMP-614). Quando se ne va, le due voci
  // dello stesso tipo che tornano vicine si richiudono strette, come prima:
  // le righe vuote restano soltanto se l'elenco vicino è largo (una riga
  // vuota fra le sue voci). L'elenco è uno solo in tutti e due i casi: cambia
  // soltanto quanto è largo.
  const rejoinsTight = (from: number, to: number): boolean => {
    const left = block(from - 1);
    if (!left || !isListItem(left) || left.kind !== block(to + 1)?.kind) return false;
    for (let m = from; m <= to; m++) if (isListItem(block(m))) return false;
    const looseBefore = from - 2 >= 0 && isListItem(block(from - 2)) && gap(from - 2)!.includes("\n\n");
    const looseAfter = to + 2 < pieces.length && isListItem(block(to + 2)) && gap(to + 1)!.includes("\n\n");
    return !looseBefore && !looseAfter;
  };
  const before = p > 0 ? p - 1 : -1;
  const after = p < pieces.length ? p : -1;
  const drop = before >= 0 && after >= 0 ? gap(before)! : "\n\n";
  let joins: "before" | "after" | null = null;
  if (drop.includes("\n\n")) {
    const withBefore = before >= 0 && isListItem(block(before)) && isListItem(block(a));
    const withAfter = after >= 0 && isListItem(block(after)) && isListItem(block(b));
    if (withBefore && withAfter) {
      joins = block(after)!.kind === block(b)!.kind && block(before)!.kind !== block(a)!.kind ? "after" : "before";
    } else joins = withBefore ? "before" : withAfter ? "after" : null;
  }
  return (prev, k) => {
    if (prev + 1 === k) return gap(prev)!;
    const left = block(prev);
    const right = block(k);
    if (chosen(prev) && chosen(k)) return gapBetween(left, right, "\n");
    if (!chosen(prev) && !chosen(k)) {
      const one = gap(prev)!;
      const two = gap(k - 1)!;
      if (rejoinsTight(prev + 1, k - 1)) return "\n";
      return gapBetween(left, right, breaks(two) > breaks(one) ? two : one);
    }
    if (k === a) return joins === "before" ? "\n" : gapBetween(left, right, drop);
    return joins === "after" ? "\n" : gapBetween(left, right, drop);
  };
}

/// Il pezzo davanti a cui cade un rilascio davanti al fratello `p`: in fondo è
/// subito dopo l'ultimo fratello, prima del testo di nessuno che lo segue.
const pieceOf = (layout: Layout, p: number): number =>
  p < layout.at.length ? layout.at[p]! : layout.at[layout.at.length - 1]! + 1;

/// Lo spostamento, con il posto nuovo di un punto dei blocchi spostati:
/// serve a chi deve portarsi dietro qualcosa, come la selezione di blocchi.
export interface MoveSpec extends TransactionSpec {
  follow(pos: number): number | null;
  /// Il contrario di `follow` per tutta la finestra riscritta: da dove viene,
  /// nel documento di prima, un punto del documento nuovo (`null` fuori dalla
  /// finestra). Serve a chi anima lo spostamento (N13).
  origin(pos: number): number | null;
  /// Dove stanno, nel documento nuovo, i blocchi spostati.
  moved: { from: number; to: number };
  /// Le righe vuote aggiunte subito sopra e subito sotto di loro perché i
  /// vicini restino quelli di prima (`seams.ts`).
  opened: { above: number; below: number };
}

/// Le righe vuote che un rilascio metterebbe, senza comporre il testo: per
/// la tratta `[a, b]` (posti fra i fratelli `sibs`) che va davanti al posto
/// `p`, quelle fra il vicino sopra e la tratta (`left`) e fra la tratta e il
/// vicino sotto (`right`); `hole` sono quelle che chiudono il buco lasciato.
/// Le stesse regole di `moveSiblings`: il trascinamento le usa per aprire
/// un posto alto quanto il rilascio. Dove i vicini si toccherebbero `at` prova
/// lo spostamento, che rilegge la nota: si chiede solo del posto che si apre.
export function dropGaps(
  state: EditorState,
  blocks: readonly Block[],
  sibs: readonly number[],
  a: number,
  b: number,
): { readonly hole: string | null; between(k: number): string | null; at(p: number): { left: string | null; right: string | null } } {
  const layout = layoutOf(state, blocks, sibs);
  const { pieces, at } = layout;
  const gap = (k: number) => gapAfter(state, pieces, k);
  const text = (k: number) => state.doc.sliceString(pieces[k]!.from, pieces[k]!.to);
  const first = at[a]!;
  const last = at[b]!;
  const chosen = (k: number) => k >= first && k <= last && pieces[k]!.block !== null;
  /// Il testo fra i pezzi `from` e `to`, estremi esclusi, senza la tratta: le
  /// righe vuote e il testo di nessuno, che resta dov'è e occupa le sue righe.
  const along = (from: number, to: number, gapOf: (prev: number, k: number) => string): string => {
    let out = "";
    let prev = from;
    for (let k = from + 1; k <= to; k++) {
      if (chosen(k) && k !== to) continue;
      out += gapOf(prev, k) + (k < to ? text(k) : "");
      prev = k;
    }
    return out;
  };
  const touching = (between: string | null) => between !== null && !between.includes("\n\n");
  /// Il buco, con la riga vuota che tiene staccati i due vicini rimasti.
  const holeOf = (): string => {
    const hole = along(at[a - 1]!, at[b + 1]!, gapsForMove(pieces, first, last, at[b + 1]!, gap));
    if (!touching(hole)) return hole;
    const closed = { from: blocks[sibs[a - 1]!]!.to, to: blocks[sibs[b + 1]!]!.from, insert: withLineBreaks(state, hole) };
    return blankLines(state, state.changes(closed), "move.block") ? `${hole}\n` : hole;
  };
  return {
    hole: a > 0 && b + 1 < sibs.length ? holeOf() : null,
    between: (k) => (k + 1 < sibs.length ? state.doc.sliceString(blocks[sibs[k]!]!.to, blocks[sibs[k + 1]!]!.from) : null),
    at(p) {
      const to = pieceOf(layout, p);
      const gapOf = gapsForMove(pieces, first, last, to, gap);
      // Fra il fratello sopra e il posto può esserci il testo di nessuno.
      let left: string | null = null;
      if (p > 0) {
        left = "";
        for (let k = at[p - 1]!; k < to; k++) left += (k > at[p - 1]! ? text(k) : "") + (k + 1 < to ? gap(k)! : gapOf(k, first));
      }
      const right = p < sibs.length ? gapOf(last, to) : null;
      if (!touching(left) && !touching(right)) return { left, right };
      const opened = moveSiblings(state, blocks, sibs[a]!, sibs[b]!, sibs[p] ?? -1)?.opened;
      const wider = (between: string | null, by = 0) => between && between + "\n".repeat(by);
      return { left: wider(left, opened?.above), right: wider(right, opened?.below) };
    },
  };
}

/// La transazione che porta i fratelli `[first, last]` (indici di blocco)
/// davanti al fratello `before`, o in fondo con `before === -1`. `null` se
/// non si muove niente.
export function moveSiblings(
  state: EditorState,
  blocks: readonly Block[],
  first: number,
  last: number,
  before: number,
): MoveSpec | null {
  const sibs = siblingsOf(blocks, first);
  const a = sibs.indexOf(first);
  const b = sibs.indexOf(last);
  const p = before === -1 ? sibs.length : sibs.indexOf(before);
  if (a < 0 || b < a || p < 0 || (p >= a && p <= b + 1)) return null;
  // Il frontmatter e l'H1 ripiegato nel titolo non si muovono e niente passa loro davanti.
  const pinned = pinnedHeadCount(state, blocks, sibs);
  if (pinned > 0 && (a < pinned || p < pinned)) return null;
  // Il testo nuovo si compone con "\n" (come `sliceString`): le sue
  // lunghezze sono posizioni del documento; gli a capo della nota li mette
  // `withLineBreaks` alla fine.
  const doc = state.doc;
  const layout = layoutOf(state, blocks, sibs);
  const { pieces } = layout;
  const gap = (k: number) => gapAfter(state, pieces, k);
  const start = layout.at[a]!;
  const end = layout.at[b]!;
  const place = pieceOf(layout, p);
  const chosen: number[] = [];
  for (let k = start; k <= end; k++) if (pieces[k]!.block) chosen.push(k);
  // La finestra che cambia: dal primo pezzo toccato all'ultimo. Il testo di
  // nessuno in mezzo alla tratta resta dov'è.
  const lo = Math.min(start, place);
  const hi = Math.max(end, place - 1);
  const order: number[] = [];
  for (let k = lo; k <= hi; k++) {
    if (k === place) order.push(...chosen);
    if (k < start || k > end || !pieces[k]!.block) order.push(k);
  }
  if (place === hi + 1) order.push(...chosen);
  // I vicini fuori dalla finestra restano dove sono, ma le righe vuote che li
  // separano dalla finestra possono dover cambiare.
  if (lo > 0) order.unshift(lo - 1);
  if (hi + 1 < pieces.length) order.push(hi + 1);
  const gapOf = gapsForMove(pieces, start, end, place, gap);
  const from = pieces[Math.max(0, lo - 1)]!.from;
  const to = pieces[Math.min(pieces.length - 1, hi + 1)]!.to;
  let text = "";
  // Ogni pezzo del testo nuovo con il suo posto di prima: i blocchi e, dopo
  // ciascuno, le righe vuote che venivano dopo di lui.
  // Le righe vuote nuove oltre quelle che seguivano `prev` sono nate ora:
  // contate dalla fine di `prev` cadrebbero sulle righe del blocco dopo.
  const parts: { at: number; length: number; old: number; known?: number }[] = [];
  const placed = new Map<number, number>();
  // Il testo di nessuno rimasto primo non si attacca alla riga del genitore.
  const { number } = doc.lineAt(from);
  if (!pieces[order[0]!]!.block && number > 1 && doc.line(number - 1).text.trim() !== "") {
    parts.push({ at: 0, length: 1, old: from, known: 0 });
    text = "\n";
  }
  // Quanto è lunga la riga che chiude l'ultimo blocco della tratta (`closerOf`).
  let closed = 0;
  order.forEach((k, i) => {
    const piece = pieces[k]!;
    if (i > 0) {
      const prev = order[i - 1]!;
      const between = gapOf(prev, k);
      parts.push({ at: text.length, length: between.length, old: pieces[prev]!.to, known: (gap(prev) ?? "\n").length });
      text += between;
    }
    placed.set(k, from + text.length);
    parts.push({ at: text.length, length: piece.to - piece.from, old: piece.from });
    text += doc.sliceString(piece.from, piece.to);
    const closer = i + 1 < order.length ? closerOf(state, piece.block) : "";
    if (closer) {
      parts.push({ at: text.length, length: closer.length + 1, old: piece.to, known: 0 });
      text += `\n${closer}`;
      if (k === end) closed = closer.length + 1;
    }
  });
  // Il cursore e la selezione dentro i blocchi spostati li seguono, anche
  // dalle righe vuote fra l'uno e l'altro.
  const follow = (pos: number) => {
    const k = chosen.filter((each) => pieces[each]!.from <= pos).pop();
    if (k === undefined || (pos > pieces[k]!.to && (k === end || !pieces[k + 1]!.block))) return null;
    return placed.get(k)! + (pos - pieces[k]!.from);
  };
  const ranges = state.selection.ranges.map((range: SelectionRange) => {
    const anchor = follow(range.anchor);
    const head = follow(range.head);
    return anchor !== null && head !== null ? EditorSelection.range(anchor, head) : null;
  });
  const selection = ranges.every((range) => range !== null)
    ? EditorSelection.create(ranges as SelectionRange[], state.selection.mainIndex)
    : undefined;
  const origin = (pos: number) => {
    const at = pos - from;
    if (at < 0 || at > text.length) return null;
    // Sul confine fra due pezzi vince quello che comincia lì.
    const part = parts.find((each) => at >= each.at && at < each.at + each.length) ??
      parts.find((each) => at === each.at + each.length);
    if (!part) return null;
    return part.known !== undefined && at - part.at >= part.known ? BORN : part.old + (at - part.at);
  };
  const moved = { from: placed.get(start)!, to: placed.get(end)! + (pieces[end]!.to - pieces[end]!.from) + closed };
  // Dove i pezzi hanno cambiato vicino, e gli orli della finestra.
  const around = [from, from + text.length];
  order.forEach((k, i) => { if (i > 0 && order[i - 1]! + 1 !== k) around.push(placed.get(k)!); });
  // Di serie è uno scambio, come da tastiera; il rilascio lo ridice.
  return sealedMove(state, { from, to, insert: text }, { selection, userEvent: "move.block", scrollIntoView: true }, "swap", { follow, origin, moved }, { origin, around });
}

/// Lo spostamento con le righe vuote delle giunture (`seams.ts`): i posti che
/// il gesto dice si spostano con loro, e una riga vuota aggiunta è nata ora.
function sealedMove(
  state: EditorState,
  change: { from: number; to: number; insert: string },
  spec: { selection?: EditorSelection; userEvent: string; scrollIntoView: boolean },
  kind: "swap" | "drop",
  places: Pick<MoveSpec, "follow" | "origin" | "moved">,
  from: Provenance,
): MoveSpec {
  const plain = state.changes({ ...change, insert: withLineBreaks(state, change.insert) });
  const { changes, blanks, put } = sealed(state, plain, spec.userEvent, from);
  const born = new Set<number>();
  const opened = { above: 0, below: 0 };
  blanks?.iterChangedRanges((at, _toA, _fromB, toB) => {
    born.add(toB);
    if (at + 1 === places.moved.from) opened.above++;
    if (at === places.moved.to) opened.below++;
  });
  const back = blanks?.invertedDesc;
  const origin = back ? (pos: number) => (born.has(pos) ? BORN : places.origin(back.mapPos(pos, -1))) : places.origin;
  const follow = (pos: number) => {
    const to = places.follow(pos);
    return to === null ? null : put(to);
  };
  const moved = { from: put(places.moved.from), to: put(places.moved.to) };
  const selection = blanks ? spec.selection?.map(blanks, -1) : spec.selection;
  const annotations = blockGesture.of({ kind, ...(kind === "swap" ? { origin } : {}), lead: moved });
  return { ...spec, ...(selection ? { selection } : {}), changes, annotations, follow, origin, moved, opened };
}

/// La tratta di fratelli su cui lavora un comando: quella data, o il blocco
/// del cursore principale.
export type BlockRun = { readonly first: number; readonly last: number };

export function cursorRun(state: EditorState, blocks: readonly Block[]): BlockRun | null {
  const only = mainOnly(state);
  const touched = touchedBlocks(only, blocks);
  if (touched.length === 0) return null;
  return { first: touched[0]!, last: touched[0]! };
}

/// Lo stato con la sola selezione principale: i comandi dei blocchi lavorano
/// su un blocco, quello del cursore principale.
function mainOnly(state: EditorState): EditorState {
  if (state.selection.ranges.length === 1) return state;
  return state.update({ selection: EditorSelection.create([state.selection.main]) }).state;
}

/// Sposta la tratta di un fratello verso l'alto (`-1`) o verso il basso (`1`).
export function moveRun(state: EditorState, blocks: readonly Block[], run: BlockRun, dir: -1 | 1): MoveSpec | null {
  const sibs = siblingsOf(blocks, run.first);
  const a = sibs.indexOf(run.first);
  const b = sibs.indexOf(run.last);
  if (dir === -1) return a > 0 ? moveSiblings(state, blocks, run.first, run.last, sibs[a - 1]!) : null;
  if (b + 1 >= sibs.length) return null;
  return moveSiblings(state, blocks, run.first, run.last, b + 2 < sibs.length ? sibs[b + 2]! : -1);
}

// ── Annidare e portare fuori, dal trascinamento ─────────────────────────────

/// Il rientro di una riga: gli spazi e le tabulazioni in testa.
const leading = (line: string): string => /^[ \t]*/.exec(line)![0];

/// Le colonne di un rientro: una tabulazione arriva al multiplo di 4 dopo.
function columns(indent: string, start = 0): number {
  let column = start;
  for (const char of indent) column = char === "\t" ? column + 4 - (column % 4) : column + 1;
  return column;
}

/// Il rientro dei figli di una voce: quello del primo figlio che ha una riga
/// sua, se no fin dove comincia il testo della voce, oltre il suo segno («- »,
/// «1. ») e quelli delle voci che la contengono sulla stessa riga (`- - a`).
function childIndent(state: EditorState, blocks: readonly Block[], item: number): string | null {
  const line = state.doc.lineAt(blocks[item]!.from);
  const child = blocks.findIndex((block) => block.parent === item && block.from > line.to);
  if (child >= 0) return leading(state.doc.lineAt(blocks[child]!.from).text);
  let signs = 0;
  for (let at = item; at >= 0 && blocks[at]!.from >= line.from; at = blocks[at]!.parent) if (isListItem(blocks[at])) signs++;
  const own = leading(line.text);
  let rest = line.text.slice(own.length);
  const start = columns(own);
  let column = start;
  for (; signs > 0; signs--) {
    const head = /^([-*+]|\d{1,9}[.)])([ \t]+|$)/.exec(rest);
    if (!head) return null;
    const mark = column + head[1]!.length;
    const text = columns(head[2]!, mark);
    // Con più di quattro spazi (o nessun testo) il testo comincia dopo uno.
    column = text > mark && text - mark <= 4 ? text : mark + 1;
    rest = rest.slice(head[0].length);
  }
  return own + " ".repeat(column - start);
}

/// Il testo con il rientro `from` di ogni riga sostituito da `to`. Le righe
/// vuote restano vuote; una riga meno rientrata (una continuazione pigra)
/// prende comunque il rientro nuovo. Conta le colonne, non i caratteri: una
/// riga rientrata con una tabulazione dove `from` ha spazi (o il contrario)
/// resta rientrata di altrettanto.
export function reindent(text: string, from: string, to: string): string {
  const base = columns(from);
  const shifted = (columns(to) - base) % 4 !== 0;
  return text.split("\n").map((line) => {
    if (line.trim() === "") return line;
    const indent = leading(line);
    const same = indent.startsWith(from);
    // Le tabulazioni che restano valgono lo stesso soltanto se il testo si
    // sposta di un multiplo di 4 colonne.
    if (same && !(shifted && indent.includes("\t", from.length))) return to + line.slice(from.length);
    return to + " ".repeat(Math.max(0, columns(indent) - base)) + line.slice(indent.length);
  }).join("\n");
}

/// Dove sparisce la tratta di fratelli, con le righe vuote che la staccavano
/// dal vicino sopra, o da quello sotto se è la prima o se sono meno (resta la
/// più larga delle due). Se la tratta è tutte le
/// sorelle (i soli figli di una voce) se ne va anche l'a capo prima di lei:
/// la sua riga non resta lì vuota, a fare largo un elenco stretto.
function removalOf(state: EditorState, blocks: readonly Block[], run: BlockRun): { from: number; to: number } {
  const sibs = siblingsOf(blocks, run.first);
  const a = sibs.indexOf(run.first);
  const b = sibs.indexOf(run.last);
  const start = blocks[run.first]!.from;
  const above = a > 0 ? blocks[sibs[a - 1]!]!.to : -1;
  const wider = above >= 0 && b + 1 < sibs.length &&
    breaks(state.doc.sliceString(above, start)) > breaks(state.doc.sliceString(blocks[run.last]!.to, blocks[sibs[b + 1]!]!.from));
  if (above >= 0 && !wider) return { from: above, to: blocks[run.last]!.to };
  if (b + 1 >= sibs.length) {
    return { from: start > 0 ? state.doc.lineAt(start - 1).to : start, to: blocks[run.last]!.to };
  }
  return { from: start, to: Math.max(blocks[sibs[b + 1]!]!.from, blocks[run.last]!.to) };
}

/// Le righe della tratta sono tutte voci (i figli possono essere altro).
function allItems(blocks: readonly Block[], run: BlockRun): boolean {
  const parent = blocks[run.first]!.parent;
  for (let i = run.first; i <= run.last; i++) if (blocks[i]!.parent === parent && !isListItem(blocks[i])) return false;
  return true;
}

/// Il rilascio che annida la tratta `run` di voci sotto la voce sorella
/// `under`, in fondo ai suoi figli, col rientro dei figli. Un passo
/// d'annullamento. `null` se non si può.
export function nestRun(state: EditorState, blocks: readonly Block[], run: BlockRun, under: number): MoveSpec | null {
  const sibs = siblingsOf(blocks, run.first);
  if (!sibs.includes(under) || (under >= run.first && under <= run.last)) return null;
  if (!allItems(blocks, run) || !isListItem(blocks[under])) return null;
  const indent = childIndent(state, blocks, under);
  return indent === null ? null : relocated(state, blocks, run, blocks[under]!.to, indent);
}

/// Il rilascio che porta fuori la tratta `run` di voci annidate: va subito
/// dopo la voce che la conteneva, col suo rientro. `null` se non si può.
export function outdentRun(state: EditorState, blocks: readonly Block[], run: BlockRun): MoveSpec | null {
  const parent = blocks[run.first]!.parent;
  if (parent < 0 || !isListItem(blocks[parent]) || !allItems(blocks, run)) return null;
  return relocated(state, blocks, run, blocks[parent]!.to, leading(state.doc.lineAt(blocks[parent]!.from).text));
}

/// Che cosa toglie la tratta `run` di fratelli (`goneOf`), nel layout dei suoi
/// fratelli; `plain` è il tratto di quando intorno ci sono soltanto fratelli.
export function goneRanges(state: EditorState, blocks: readonly Block[], run: BlockRun, plain: { from: number; to: number }): readonly Gone[] {
  const sibs = siblingsOf(blocks, run.first);
  return goneOf(state, layoutOf(state, blocks, sibs), sibs.indexOf(run.first), sibs.indexOf(run.last), () => plain);
}

/// Le righe della tratta `run` da sole, senza il testo di nessuno in mezzo.
export function runText(state: EditorState, blocks: readonly Block[], run: BlockRun): ReturnType<typeof chosenText> {
  const sibs = siblingsOf(blocks, run.first);
  return chosenText(state, layoutOf(state, blocks, sibs), sibs.indexOf(run.first), sibs.indexOf(run.last));
}

/// I tratti di file della tratta `run`: uno solo, o più d'uno se in mezzo c'è
/// del testo di nessuno. Chi porta la tratta altrove coi suoi byte, in un
/// tratto solo, porterebbe via anche quello.
export function runParts(state: EditorState, blocks: readonly Block[], run: BlockRun): { from: number; to: number }[] {
  const sibs = siblingsOf(blocks, run.first);
  const layout = layoutOf(state, blocks, sibs);
  return chunksOf(layout, sibs.indexOf(run.first), sibs.indexOf(run.last))
    .map(({ first, last }) => ({ from: layout.pieces[first]!.from, to: layout.pieces[last]!.to }));
}

/// Una modifica sola che toglie la tratta `run` e la mette in `at`, fuori da
/// lei, su righe sue col rientro `indent`. `null` se `at` è dentro la tratta.
function relocated(state: EditorState, blocks: readonly Block[], run: BlockRun, at: number, indent: string): MoveSpec | null {
  const { doc } = state;
  const gone = goneRanges(state, blocks, run, removalOf(state, blocks, run));
  if (gone.some((range) => at > range.from && at < range.to)) return null;
  const chosen = runText(state, blocks, run);
  const text = reindent(chosen.text, leading(doc.lineAt(blocks[run.first]!.from).text), indent);
  const from = Math.min(at, gone[0]!.from);
  const to = Math.max(at, gone[gone.length - 1]!.to);
  // La finestra nell'ordine nuovo: ciò che resta, da dove viene, e la tratta.
  let insert = "";
  let movedFrom = -1;
  const kept: { at: number; old: number; length: number }[] = [];
  const keep = (start: number, end: number) => {
    if (at >= start && at <= end && movedFrom < 0) {
      keepText(start, at);
      insert += "\n";
      movedFrom = from + insert.length;
      insert += text;
      keepText(at, end);
    } else keepText(start, end);
  };
  const keepText = (start: number, end: number) => {
    if (end > start) kept.push({ at: from + insert.length, old: start, length: end - start });
    insert += doc.sliceString(start, end);
  };
  let pos = from;
  for (const range of gone) {
    keep(pos, range.from);
    if (range.insert) kept.push({ at: from + insert.length, old: BORN, length: 0 });
    insert += range.insert;
    pos = range.to;
  }
  keep(pos, to);
  const movedTo = movedFrom + text.length;
  // Il cursore dentro la tratta va all'inizio della tratta nel posto nuovo.
  const start = blocks[run.first]!.from;
  const end = blocks[run.last]!.to;
  const follow = (old: number) => (old >= start && old <= end ? movedFrom : null);
  const head = follow(state.selection.main.head);
  // Le righe della tratta vengono dalle loro, una per una (il rientro cambia,
  // il numero di righe no); il resto da sé stesso.
  const origin = (now: number): number | null => {
    if (now >= movedFrom && now <= movedTo) {
      let k = 0;
      for (let i = text.indexOf("\n"); i !== -1 && movedFrom + i < now; i = text.indexOf("\n", i + 1)) k += 1;
      return chosen.lines[k] ?? null;
    }
    const part = kept.find((each) => now >= each.at && now <= each.at + each.length);
    if (!part) return null;
    return part.old === BORN ? BORN : part.old + (now - part.at);
  };
  const moved = { from: movedFrom, to: movedTo };
  // Dove la finestra ha cambiato vicini: i suoi orli, i buchi e la tratta.
  const around = [from, from + insert.length, ...kept.flatMap((each) => [each.at, each.at + each.length]), movedFrom, movedTo];
  const spec = { ...(head !== null ? { selection: EditorSelection.single(head) } : {}), userEvent: "move.drop", scrollIntoView: true };
  return sealedMove(state, { from, to, insert }, spec, "drop", { follow, origin, moved }, { origin, around, rehomed: moved });
}

/// `Mod-Shift-↑/↓`: il blocco del cursore, o la tratta che `run` dà, scambia
/// il posto col fratello vicino.
export function moveBlockBy(dir: -1 | 1): StateCommand {
  return ({ state, dispatch }) => {
    if (state.readOnly) return false;
    const blocks = modelOf(state);
    const found = cursorRun(state, blocks);
    if (!found) return false;
    const spec = moveRun(state, blocks, found, dir);
    if (!spec) return false;
    dispatch(state.update(spec));
    return true;
  };
}

/// Il titolo di un blocco titolo, senza i segni.
export function headingText(state: EditorState, block: Block): string {
  return state.doc.lineAt(block.from).text.replace(/^\s*#{1,6}\s+/, "").replace(/\s+#+\s*$/, "").trim();
}

/// Il titolo della sezione in cui cade `pos`: l'ultimo titolo prima di lui,
/// saltando la tratta `skip` (quella in mano, o quella appena spostata). `null` prima del primo titolo.
export function sectionAt(state: EditorState, blocks: readonly Block[], pos: number, skip: { from: number; to: number }): string | null {
  let found: string | null = null;
  for (const block of blocks) {
    if (block.from >= pos) break;
    if (block.kind !== "heading" || (block.from >= skip.from && block.from <= skip.to)) continue;
    found = headingText(state, block);
  }
  return found;
}
