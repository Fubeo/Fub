// Il blocco nuovo del «+» (H3): sotto il blocco, oppure sopra con Alt, come
// nel prototipo (`#g-add`, riga 3022 dello script). Una voce di elenco ha per
// blocco nuovo una voce sorella; il resto un paragrafo vuoto, staccato dai
// vicini da una riga vuota. Le funzioni ridanno la modifica (con gli a capo
// della nota, `withLineBreaks`) e dove va il cursore, senza DOM.
import { ensureSyntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import { withLineBreaks } from "../../../line-breaks";
import { buildBlocks, innermostAt, WHOLE_TREE_MS, type Block } from "./model";

/// Il capo di una voce di elenco: rientro, segno, numero e chiusura.
const LIST_HEAD = /^(\s*)([-*+]|(\d{1,9})([.)]))/;

/// La modifica di un «+» e dove va il cursore, nel documento dopo la modifica.
export interface AddedBlock {
  readonly changes: { from: number; to?: number; insert: string };
  readonly cursor: number;
}

function isList(block: Block): boolean {
  return block.kind === "bullet" || block.kind === "task" || block.kind === "ordered";
}

/// La riga nuova che «+» aggiunge sotto il blocco: una voce sorella per una
/// voce, un paragrafo vuoto altrimenti, staccato anche da ciò che gli finisce
/// sotto. Ridà la modifica e dove va il cursore.
export function addBelow(state: EditorState, blocks: readonly Block[], index: number): AddedBlock {
  const block = blocks[index]!;
  const end = block.to;
  const first = state.doc.lineAt(block.from).text;
  if (isList(block)) {
    const head = LIST_HEAD.exec(first);
    if (head) {
      const marker = head[3] ? `${Number(head[3]) + 1}${head[4]}` : head[2]!;
      const insert = `\n${head[1]}${marker} ${block.kind === "task" ? "[ ] " : ""}`;
      return { changes: { from: end, insert: withLineBreaks(state, insert) }, cursor: end + insert.length };
    }
  }
  const indent = /^\s*/.exec(first)![0];
  const insert = `\n\n${block.depth > 0 ? indent : ""}`;
  const below = end < state.doc.length ? state.doc.lineAt(end + 1).text.trim() : "";
  return { changes: { from: end, insert: withLineBreaks(state, below === "" ? insert : `${insert}\n`) }, cursor: end + insert.length };
}

/// Il blocco nuovo di «Inserisci un blocco…» dal menu in `pos`: su una riga
/// vuota è quella riga, altrimenti la riga nuova del «+» sotto il blocco, che
/// un paragrafo di più righe non spezza.
export function addFrom(state: EditorState, pos: number): AddedBlock {
  const line = state.doc.lineAt(Math.min(pos, state.doc.length));
  if (line.text.trim() === "") return { changes: { from: line.from, to: line.to, insert: "" }, cursor: line.from };
  const { blocks } = buildBlocks(state, ensureSyntaxTree(state, state.doc.length, WHOLE_TREE_MS) ?? undefined);
  const index = innermostAt(blocks, line.to);
  if (index >= 0) return addBelow(state, blocks, index);
  const insert = "\n\n";
  return { changes: { from: line.to, insert: withLineBreaks(state, insert) }, cursor: line.to + insert.length };
}

/// La riga nuova che Alt+«+» aggiunge sopra il blocco. Una voce prende una
/// voce sorella col suo stesso segno (un elenco numerato tiene il numero: il
/// Markdown rinumera da sé). Un altro blocco prende un paragrafo vuoto con una
/// riga vuota dopo, e una prima se la riga sopra non è già vuota: il
/// paragrafo nuovo non si attacca al blocco di prima.
export function addAbove(state: EditorState, blocks: readonly Block[], index: number): AddedBlock {
  const block = blocks[index]!;
  const line = state.doc.lineAt(block.from);
  if (isList(block)) {
    const head = LIST_HEAD.exec(line.text);
    if (head) {
      const marker = head[3] ? `${head[3]}${head[4]}` : head[2]!;
      const item = `${head[1]}${marker} ${block.kind === "task" ? "[ ] " : ""}`;
      return { changes: { from: line.from, insert: withLineBreaks(state, `${item}\n`) }, cursor: line.from + item.length };
    }
  }
  const indent = block.depth > 0 ? /^\s*/.exec(line.text)![0] : "";
  const above = line.number > 1 ? state.doc.line(line.number - 1).text : "";
  const lead = above.trim() === "" ? "" : "\n";
  const insert = `${lead}${indent}\n\n`;
  return { changes: { from: line.from, insert: withLineBreaks(state, insert) }, cursor: line.from + lead.length + indent.length };
}
