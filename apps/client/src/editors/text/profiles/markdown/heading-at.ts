// Il titolo sotto il puntatore e la sua sezione, per il menu del tasto destro.
import type { EditorState } from "@codemirror/state";
import { buildBlocks } from "./blocks/model";
import { headingText } from "./blocks/move";
import { wholeTree } from "./blocks/pieces";

/// Un titolo della nota (`# Titolo`, o una riga sottolineata da `===` o `---`),
/// fuori da citazioni, elenchi e codice, con la sua sezione.
export interface HeadingAt {
  readonly level: number;
  /// Il testo del titolo, senza i segni.
  readonly name: string;
  /// Dove comincia la sua prima riga.
  readonly from: number;
  /// Dove finisce la sezione: prima del titolo seguente dello stesso livello o
  /// di uno più alto, senza le righe vuote in coda.
  readonly to: number;
}

/// Il titolo che contiene `pos`, o `null`. I titoli sono quelli dei blocchi
/// della nota (`buildBlocks`), gli stessi che si vedono e si piegano.
export function headingAt(state: EditorState, pos: number): HeadingAt | null {
  const blocks = buildBlocks(state, wholeTree(state)).blocks.filter((block) => block.parent === -1);
  const index = blocks.findIndex((block) => block.kind === "heading" && state.doc.lineAt(block.from).from <= pos && pos <= block.to);
  const heading = blocks[index];
  if (!heading) return null;
  const from = state.doc.lineAt(heading.from).from;
  const next = blocks.slice(index + 1).find((block) => block.kind === "heading" && block.level <= heading.level);
  let to = next ? state.doc.lineAt(next.from).from : state.doc.length;
  while (to > heading.to && /\s/.test(state.doc.sliceString(to - 1, to))) to--;
  return { level: heading.level, name: headingText(state, heading), from, to };
}
