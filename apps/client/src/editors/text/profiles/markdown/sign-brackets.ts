// Le parentesi appaiate, in Scrittura: nel codice e fra parentesi di testo si
// illuminano come in ogni editor; quelle che sono segni di Markdown (`[ ]`,
// `[testo](url)`, `[[Nota]]`, `<u>`) no. Un segno a vista è attenuato, e il cursore
// che gli passa accanto non lo riaccende.
import { bracketMatching, syntaxTree } from "@codemirror/language";
import type { EditorState, Extension } from "@codemirror/state";
import { Decoration } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";

const matched = Decoration.mark({ class: "cm-matchingBracket" });
const unmatched = Decoration.mark({ class: "cm-nonmatchingBracket" });

/// La parentesi in `at` è un segno di Markdown: una quadra fuori dal codice, le
/// tonde attorno a un indirizzo, le angolari di un tag.
function isSign(state: EditorState, at: number): boolean {
  let sign = /[[\]<>]/.test(state.doc.sliceString(at, at + 1));
  for (let node: SyntaxNode | null = syntaxTree(state).resolveInner(at, 1); node; node = node.parent) {
    if (/Code/.test(node.name)) return false;
    if (node.name === "LinkMark") sign = true;
  }
  return sign;
}

export function signBrackets(): Extension {
  return bracketMatching({
    renderMatch(match, state) {
      if (isSign(state, match.start.from)) return [];
      const mark = match.matched ? matched : unmatched;
      return [match.start, ...(match.end ? [match.end] : [])].map(({ from, to }) => mark.range(from, to));
    },
  });
}
