// I pezzi di un gesto sui blocchi: i fratelli e, fra l'uno e l'altro, il testo
// che non è di nessun blocco dell'elenco. In una voce ci stanno anche un
// paragrafo, un codice o una citazione fra due sottovoci: il modello non ne fa
// blocchi, e un gesto sulle sottovoci li lascia dove sono. La regola: un gesto
// toglie o sposta soltanto il testo dei blocchi scelti e le righe vuote fra
// loro (`move.ts`, `selection.ts`).
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import type { EditorState, Text } from "@codemirror/state";
import type { Tree } from "@lezer/common";
import { buildBlocks, type Block, type BlockKind } from "./model";

const LISTISH: ReadonlySet<BlockKind> = new Set(["bullet", "ordered", "task"]);

/// Le voci d'elenco: soltanto loro si annidano col gesto di lato.
export function isListItem(block: Block | null | undefined): boolean {
  return !!block && LISTISH.has(block.kind);
}

/// Un fratello, o il testo di nessuno (`block` è `null`): righe intere, senza
/// le righe vuote intorno.
export interface Piece {
  readonly from: number;
  readonly to: number;
  readonly block: Block | null;
}

export interface Layout {
  readonly pieces: readonly Piece[];
  /// Il pezzo di ogni fratello, per posto fra i fratelli.
  readonly at: readonly number[];
}

/// Il testo non vuoto fra `from` (fine riga) e `to`, a righe intere.
function strayIn(doc: Text, from: number, to: number): Piece | null {
  if (to <= from) return null;
  const text = doc.sliceString(from, to);
  const first = text.search(/[^ \t\n]/);
  if (first < 0) return null;
  const last = /[^ \t\n][ \t\n]*$/.exec(text)!.index;
  const end = text.indexOf("\n", last);
  return { from: from + text.lastIndexOf("\n", first) + 1, to: end < 0 ? to : from + end, block: null };
}

/// I fratelli `sibs` col testo di nessuno fra loro e, dentro una voce, dopo
/// l'ultimo.
export function layoutOf(state: EditorState, blocks: readonly Block[], sibs: readonly number[]): Layout {
  const pieces: Piece[] = [];
  const at: number[] = [];
  sibs.forEach((index, k) => {
    const block = blocks[index]!;
    const stray = k > 0 ? strayIn(state.doc, blocks[sibs[k - 1]!]!.to, block.from) : null;
    if (stray) pieces.push(stray);
    at.push(pieces.length);
    pieces.push({ from: block.from, to: block.to, block });
  });
  const last = blocks[sibs[sibs.length - 1]!];
  const parent = last ? blocks[last.parent] : undefined;
  if (last && isListItem(parent)) {
    const stray = strayIn(state.doc, last.to, parent!.to);
    if (stray) pieces.push(stray);
  }
  return { pieces, at };
}

/// Le righe vuote fra il pezzo `k` e il successivo; `null` dopo l'ultimo.
export function gapAfter(state: EditorState, pieces: readonly Piece[], k: number): string | null {
  return k >= 0 && k + 1 < pieces.length ? state.doc.sliceString(pieces[k]!.to, pieces[k + 1]!.from) : null;
}

/// La riga che chiude l'ultimo blocco della nota, se chi scrive non l'ha chiuso
/// (un codice senza la recinzione in fondo, un commento senza `-->`): finché è
/// l'ultimo finisce con la nota, ma ciò che un gesto gli mette dopo sarebbe
/// suo. Vuota se non serve; in una voce o in una citazione lo chiudono loro.
export function closerOf(state: EditorState, block: Block | null, tree: Tree = syntaxTree(state)): string {
  if (!block || block.parent !== -1 || isListItem(block)) return "";
  if (/\S/.test(state.doc.sliceString(block.to, state.doc.length))) return "";
  const line = state.doc.lineAt(block.from);
  const indent = /^\s*/.exec(line.text)![0];
  const node = tree.resolveInner(line.from + indent.length, 1);
  for (let up: typeof node | null = node; up; up = up.parent) {
    if (up.name === "FencedCode") {
      const marks = up.getChildren("CodeMark");
      return marks.length === 1 ? indent + state.doc.sliceString(marks[0]!.from, marks[0]!.to) : "";
    }
    if (up.name === "CommentBlock") return state.doc.sliceString(up.from, up.to).includes("-->") ? "" : "-->";
    if (up.name === "HTMLBlock") {
      const tag = /^<(pre|script|style|textarea)(?=[\s>]|$)/i.exec(line.text.slice(indent.length))?.[1];
      return tag && !/<\/(?:pre|script|style|textarea)>/i.test(state.doc.sliceString(up.from, up.to)) ? `</${tag}>` : "";
    }
  }
  return "";
}

/// Quanto aspettare il parser per leggere la nota fino in fondo (ms).
const END_PARSE_MS = 500;

/// L'albero della nota letto fino in fondo, o fin dove si arriva in tempo.
export const wholeTree = (state: EditorState): Tree =>
  ensureSyntaxTree(state, state.doc.length, END_PARSE_MS) ?? syntaxTree(state);

/// La riga che chiude il blocco con cui la nota finisce, se è rimasto aperto:
/// per chi scrive in fondo alla nota.
export function closerAtEnd(state: EditorState): string {
  const tree = wholeTree(state);
  const tops = buildBlocks(state, tree).blocks.filter((block) => block.parent === -1);
  return closerOf(state, tops[tops.length - 1] ?? null, tree);
}

/// Quanti a capo ha un intervallo fra due blocchi.
export const breaks = (gap: string): number => gap.split("\n").length - 1;

/// I tratti di fratelli scelti `[a, b]` (posti fra i fratelli) senza il testo
/// di nessuno in mezzo: indici di pezzo, estremi compresi.
export function chunksOf(layout: Layout, a: number, b: number): { first: number; last: number }[] {
  const out: { first: number; last: number }[] = [];
  for (let k = a; k <= b; k++) {
    const piece = layout.at[k]!;
    const open = out[out.length - 1];
    if (open && open.last + 1 === piece) open.last = piece;
    else out.push({ first: piece, last: piece });
  }
  return out;
}

/// Il testo dei soli fratelli scelti, coi loro a capo fatti "\n", e da dove
/// viene l'inizio di ogni sua riga. Due tratti divisi dal testo di nessuno si
/// riattaccano stretti se sono voci, con una riga vuota altrimenti.
export function chosenText(state: EditorState, layout: Layout, a: number, b: number): { text: string; lines: number[]; parts: { at: number; from: number; to: number }[] } {
  let text = "";
  const lines: number[] = [];
  const parts: { at: number; from: number; to: number }[] = [];
  let before: Piece | null = null;
  for (const chunk of chunksOf(layout, a, b)) {
    const first = layout.pieces[chunk.first]!;
    const { to } = layout.pieces[chunk.last]!;
    if (before) {
      const tight = isListItem(before.block) && isListItem(first.block);
      if (!tight) lines.push(before.to);
      text += tight ? "\n" : "\n\n";
    }
    parts.push({ at: text.length, from: first.from, to });
    text += state.doc.sliceString(first.from, to);
    const { number } = state.doc.lineAt(first.from);
    for (let n = number; n <= state.doc.lineAt(to).number; n++) lines.push(state.doc.line(n).from);
    before = layout.pieces[chunk.last]!;
  }
  return { text, lines, parts };
}

/// Un tratto da togliere, con l'a capo che resta al suo posto se senza i due
/// vicini si leggerebbero insieme.
export interface Gone {
  readonly from: number;
  readonly to: number;
  readonly insert: string;
}

/// Che cosa va via con i fratelli `[a, b]`: `plain` se intorno e in mezzo ci
/// sono soltanto fratelli. Accanto al testo di nessuno ogni tratto porta via
/// le righe vuote più strette delle due, e ne resta sempre una: quel testo non
/// si attacca a ciò che gli finisce vicino.
export function goneOf(state: EditorState, layout: Layout, a: number, b: number, plain: () => { from: number; to: number }): Gone[] {
  const { doc } = state;
  const { pieces } = layout;
  const chunks = chunksOf(layout, a, b);
  const strayAt = (k: number) => pieces[k] !== undefined && pieces[k]!.block === null;
  if (chunks.length === 1 && !strayAt(chunks[0]!.first - 1) && !strayAt(chunks[0]!.last + 1)) return [{ ...plain(), insert: "" }];
  return chunks.map(({ first, last }) => {
    const { from } = pieces[first]!;
    const { to } = pieces[last]!;
    // Sopra il primo c'è la riga del genitore, se c'è.
    let above = first > 0 ? pieces[first - 1]!.to : -1;
    for (let n = doc.lineAt(from).number - 1; above < 0 && n > 0; n--) if (doc.line(n).text.trim() !== "") above = doc.line(n).to;
    const below = pieces[last + 1]?.from ?? -1;
    if (above < 0) return { from, to: below < 0 ? to : below, insert: "" };
    if (below < 0) return { from: above, to, insert: "" };
    const one = breaks(doc.sliceString(above, from));
    const two = breaks(doc.sliceString(to, below));
    const insert = Math.max(one, two) < 2 ? "\n" : "";
    return two >= one ? { from: above, to, insert } : { from, to: below, insert };
  });
}
