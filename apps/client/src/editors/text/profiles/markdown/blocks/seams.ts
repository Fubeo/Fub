// Le giunture di un gesto sui blocchi: dove due righe che prima non erano
// vicine lo diventano, o dove una delle due è stata riscritta. Il Markdown può
// leggerle insieme: `2. b` sotto un paragrafo è testo suo, un `===` fa un
// titolo di tutte le righe sopra. La regola, una sola per eliminare, spostare,
// duplicare e trasformare: dopo il gesto i blocchi che non ha toccato sono
// quelli di prima, e dove la giuntura li cambierebbe, lì e soltanto lì, si
// aggiunge una riga vuota. Lo dice il parser, non un elenco di casi.
import { DocInput, ensureSyntaxTree, language } from "@codemirror/language";
import { ChangeSet, type EditorState, Text } from "@codemirror/state";
import { type SyntaxNode, type Tree, TreeFragment } from "@lezer/common";
import { BORN } from "../block-gesture";
import { renumbering } from "../renumber";
import { blockModel, WHOLE_TREE_MS } from "./model";

/// Due righe vicine del documento nuovo.
interface Seam {
  /// La fine della riga sopra: lì si aggiunge la riga vuota.
  readonly at: number;
  /// Dove cominciavano le due righe nel documento di prima; `null` se il gesto
  /// le ha scritte.
  readonly above: number | null;
  readonly below: number | null;
  /// La riga sotto ha cambiato genitore: contano i blocchi fino alla sua voce.
  readonly rehomed: boolean;
}

/// Da dove vengono le righe di un gesto che riscrive una finestra intera.
export interface Provenance {
  /// La posizione di prima di un inizio di riga del documento nuovo.
  origin(pos: number): number | null;
  /// Le posizioni del documento nuovo dove le righe hanno cambiato vicino.
  readonly around: readonly number[];
  /// Il tratto che ha cambiato genitore.
  readonly rehomed?: { readonly from: number; readonly to: number };
}

interface Read {
  readonly doc: Text;
  readonly tree: Tree;
}

const BLANK = Text.of(["", ""]);

/// Le giunture senza una riga vuota in mezzo.
function seamsOf(state: EditorState, changes: ChangeSet, doc: Text, from?: Provenance): Seam[] {
  const written: { from: number; to: number }[] = [];
  const near = new Set<number>();
  const look = (pos: number) => {
    const { number } = doc.lineAt(pos);
    near.add(number - 1).add(number);
  };
  changes.iterChanges((_fromA, _toA, fromB, toB) => {
    if (toB > fromB) written.push({ from: fromB, to: toB });
    if (!from) {
      look(fromB);
      look(toB);
    }
  }, true);
  from?.around.forEach(look);
  const back = changes.invertedDesc;
  // Le righe si chiedono in ordine: i tratti scritti si scorrono una volta.
  let next = 0;
  const source = (pos: number): { old: number | null; by: number } => {
    while (next > 0 && written[next - 1]!.to > pos) next--;
    while (next < written.length && written[next]!.to <= pos) next++;
    if (next === written.length || written[next]!.from > pos) return { old: back.mapPos(pos, 1), by: -1 };
    const told = from?.origin(pos) ?? null;
    return { old: told === BORN ? null : told, by: next };
  };
  const out: Seam[] = [];
  const first = state.field(blockModel, false)?.blocks[0];
  const head = first?.kind === "frontmatter" ? changes.mapPos(first.to, -1) : -1;
  for (const n of [...near].sort((a, b) => a - b)) {
    if (n < 1 || n >= doc.lines) continue;
    const above = doc.line(n);
    const below = doc.line(n + 1);
    // Sotto le proprietà niente si legge con loro.
    if (above.to === head) continue;
    if (above.text.trim() === "" || below.text.trim() === "") continue;
    const up = source(above.from);
    const down = source(below.from);
    // Scritte insieme, o vicine già prima: non c'è una giuntura.
    if (up.old === null && down.old === null && up.by === down.by) continue;
    if (up.old !== null && down.old !== null) {
      const [upper, lower] = [state.doc.lineAt(up.old), state.doc.lineAt(down.old)];
      // Vicine sì, ma con un altro rientro: fuori dall'elenco sono altre righe.
      if (upper.number + 1 === lower.number && upper.text === above.text && lower.text === below.text) continue;
    }
    const rehomed = from?.rehomed !== undefined && below.from >= from.rehomed.from && below.from <= from.rehomed.to;
    out.push({ at: above.to, above: up.old, below: down.old, rehomed });
  }
  return out;
}

/// I nodi di blocco che contengono `pos`, dal più interno: senza gli elenchi,
/// che si uniscono e si dividono coi gesti sulle loro voci.
function blockChain(tree: Tree, pos: number, side: -1 | 1): SyntaxNode[] {
  const out: SyntaxNode[] = [];
  for (let node: SyntaxNode | null = tree.resolve(pos, side); node?.parent; node = node.parent) {
    if (!node.type.is("LeafBlock") && !node.type.is("BlockContext")) continue;
    if (node.name !== "BulletList" && node.name !== "OrderedList") out.push(node);
  }
  return out;
}

/// Il blocco più interno in fondo alla riga di `pos`, e se finisce lì.
function endOf({ doc, tree }: Read, pos: number): { name: string; ends: boolean } {
  const line = doc.lineAt(pos);
  const node = blockChain(tree, line.from + line.text.trimEnd().length, -1)[0];
  return { name: node?.name ?? "", ends: !node || node.to <= line.to };
}

/// I blocchi della riga di `pos`, e quali cominciano con lei.
function startOf({ doc, tree }: Read, pos: number, rehomed: boolean): { name: string; starts: boolean }[] {
  const line = doc.lineAt(pos);
  const chain = blockChain(tree, line.from + line.text.search(/\S/), 1).map((node) => ({ name: node.name, starts: node.from >= line.from }));
  const item = rehomed ? chain.findIndex((node) => node.name === "ListItem") : -1;
  return item < 0 ? chain : chain.slice(0, item + 1);
}

/// La giuntura tiene se la riga sopra chiude il suo blocco come prima e quella
/// sotto (`below`) comincia il suo, dentro gli stessi.
function holds(seam: Seam, old: Read, now: Read, above: number, below: number): boolean {
  const up = endOf(now, above);
  const was = seam.above === null ? null : endOf(old, seam.above);
  if (was && was.name !== up.name) return false;
  if (!up.ends && (!was || was.ends)) return false;
  const down = startOf(now, below, seam.rehomed);
  if (seam.below === null) return down.length === 0 || down[0]!.starts;
  const before = startOf(old, seam.below, seam.rehomed);
  return before.length === down.length && before.every((node, k) => node.name === down[k]!.name && (!node.starts || down[k]!.starts));
}

/// La fine della prima riga vuota dopo `pos`: più in là la giuntura non arriva.
function settledAfter(doc: Text, pos: number): number {
  for (let n = doc.lineAt(pos).number + 1; n <= doc.lines; n++) {
    const line = doc.line(n);
    if (line.text.trim() === "") return line.to;
  }
  return doc.length;
}

/// Quante giunture si aprono una alla volta: una può bastare anche per quelle
/// sotto. Oltre, si aprono insieme.
const ONE_BY_ONE = 4;

/// Le righe vuote che servono dopo `changes`, come modifica da comporle
/// dietro; `null` se non ne servono. Il testo nuovo si rilegge riusando l'albero
/// di prima e soltanto fino all'ultima giuntura; senza giunture, niente. Se
/// il parser non finisce in tempo (una nota di molti MB) si aprono tutte: al
/// più un elenco stretto si allarga, ma nessun vicino cambia.
export function blankLines(state: EditorState, changes: ChangeSet, userEvent: string, from?: Provenance): ChangeSet | null {
  const plain = changes.apply(state.doc);
  const seams = seamsOf(state, changes, plain, from);
  const parser = seams.length > 0 ? state.facet(language)?.parser : undefined;
  const tree = parser ? ensureSyntaxTree(state, state.doc.length, WHOLE_TREE_MS) : null;
  if (!parser) return null;
  const opened = (which: Iterable<Seam>) => ChangeSet.of([...which].map(({ at }) => ({ from: at, insert: BLANK })), plain.length);
  if (!tree) return opened(seams);
  const until = Date.now() + WHOLE_TREE_MS;
  const old: Read = { doc: state.doc, tree };
  // I numeri che cambierà la rinumerazione: un `2.` che torna `1.` si legge
  // come una voce anche sotto un paragrafo.
  const numbers = ChangeSet.of(renumbering(state, changes, plain, userEvent), plain.length);
  const fragments = TreeFragment.addTree(tree);
  const last = seams[seams.length - 1]!.at;
  /// Le giunture che non tengono, con le righe vuote `open` già messe; `null` a
  /// tempo scaduto.
  const failing = (open: ReadonlySet<Seam>): Set<Seam> | null => {
    const blanks = [...open].map(({ at }) => ({ from: numbers.mapPos(at, -1), insert: BLANK }));
    const extra = numbers.compose(ChangeSet.of(blanks, numbers.newLength));
    const doc = extra.apply(plain);
    const ranges: { fromA: number; toA: number; fromB: number; toB: number }[] = [];
    changes.compose(extra).iterChangedRanges((fromA, toA, fromB, toB) => ranges.push({ fromA, toA, fromB, toB }));
    const parse = parser.startParse(new DocInput(doc), TreeFragment.applyChanges(fragments, ranges));
    parse.stopAt(settledAfter(doc, extra.mapPos(last, 1) + 1));
    let read: Tree | null = null;
    while (!read) {
      if (Date.now() > until) return null;
      read = parse.advance();
    }
    const now: Read = { doc, tree: read };
    return new Set(seams.filter((seam) => {
      const at = extra.mapPos(seam.at, -1);
      return !holds(seam, old, now, at, at + (open.has(seam) ? 2 : 1));
    }));
  };
  const open = new Set<Seam>();
  const useless = new Set<Seam>();
  let bad = failing(open);
  for (let round = 0; bad && bad.size > 0; round++) {
    const left = [...bad].filter((seam) => !open.has(seam) && !useless.has(seam));
    if (left.length === 0) break;
    const tried = round < ONE_BY_ONE ? left.slice(0, 1) : left;
    for (const seam of tried) open.add(seam);
    bad = failing(open);
    // Una riga vuota che non aiuta non resta.
    const vain = tried.filter((seam) => bad?.has(seam));
    if (vain.length === 0) continue;
    for (const seam of vain) {
      open.delete(seam);
      useless.add(seam);
    }
    bad = failing(open);
  }
  if (!bad) return opened(seams);
  return open.size === 0 ? null : opened(open);
}

/// Le modifiche di un gesto con le righe vuote che servono, e dove finisce una
/// posizione del documento che il gesto avrebbe fatto senza.
export function sealed(state: EditorState, changes: ChangeSet, userEvent: string, from?: Provenance): { changes: ChangeSet; blanks: ChangeSet | null; put(pos: number): number } {
  const blanks = blankLines(state, changes, userEvent, from);
  if (!blanks) return { changes, blanks, put: (pos) => pos };
  return { changes: changes.compose(blanks), blanks, put: (pos) => blanks.mapPos(pos, -1) };
}
