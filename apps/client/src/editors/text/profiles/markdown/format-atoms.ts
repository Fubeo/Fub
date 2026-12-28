// I tratti in riga che i segni di un formato non possono spezzare: un wikilink,
// la destinazione di un link, un tag, un rimando a una nota a piè, un codice,
// una formula, un indirizzo. `[[**No**ta]]` porta a un'altra nota, e
// `#**tag**` non è più un tag: il formato va attorno a tutto il tratto.
import { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import type { SyntaxNode } from "@lezer/common";
import { scanTags, wikilink } from "../../../../rules/syntax";
import { ID_AT_END } from "../../../core/section-anchor";
import { FOOTNOTE_DEFINITION } from "./grammar";
import { containerMath, isMathContainer, nativeInlines, writtenLink } from "./render-inline";

interface Span {
  readonly from: number;
  readonly to: number;
}

/// `content` è la parte che si formatta da dentro: il testo di un link, il nome
/// mostrato di un wikilink. `fixed`: neppure da fuori (l'id in coda a un blocco,
/// l'etichetta di una definizione, una formula su più righe).
interface Atom extends Span {
  readonly content?: Span;
  readonly fixed?: boolean;
}

function containersAt(state: EditorState, from: number, to: number): SyntaxNode[] {
  const found: SyntaxNode[] = [];
  syntaxTree(state).iterate({
    from,
    to,
    enter: (ref) => {
      if (!isMathContainer(ref.name) && ref.name !== "LinkReference") return;
      found.push(ref.node);
      return false;
    },
  });
  return found;
}

function atomsOf(state: EditorState, container: SyntaxNode): Atom[] {
  const base = container.from;
  const read = (from: number, to: number) => state.doc.sliceString(from, to);
  if (container.name === "LinkReference") return [{ from: base, to: container.to, fixed: true }];
  const text = read(base, container.to);
  if (!/[[`$#^<:@/.]/.test(text)) return [];
  const { formulas } = containerMath(text, container);
  const natives = nativeInlines(container, base, container.to, (link) => {
    const written = writtenLink(read, link);
    if (written || !link.getChild("LinkLabel")) return written;
    const marks = link.getChildren("LinkMark");
    const closer = marks.find((mark) => read(mark.from, mark.to).startsWith("]"));
    if (link.name === "Image" || !marks.length || !closer) return { from: link.from, to: link.to };
    return { from: link.from, to: link.to, content: { from: marks[0]!.to, to: closer.from } };
  }, formulas);
  const atoms: Atom[] = formulas.map((math) => ({ from: math.from, to: math.to, fixed: math.display }));
  // I segni degli altri formati li conosce già il gesto, e un tag HTML pure.
  for (const native of natives) {
    const name = read(native.from, native.from + 1);
    if (name === "[" || name === "!" || name === "`") atoms.push(native);
  }
  const solid = atoms.filter((atom) => !atom.content);
  const addresses = container.cursor();
  do {
    if (addresses.from >= container.to) break;
    if (addresses.name === "URL" || addresses.name === "Autolink") atoms.push({ from: addresses.from, to: addresses.to });
  } while (addresses.next());
  for (const link of wikilink(text)) {
    const from = base + link.from;
    const to = base + link.to;
    if (solid.some((atom) => atom.from < to && from < atom.to)) continue;
    const bar = text.indexOf("|", link.innerFrom);
    const alias = !link.embed && bar >= 0 && bar < link.innerA ? { from: base + bar + 1, to: base + link.innerA } : undefined;
    atoms.push(alias ? { from, to, content: alias } : { from, to });
  }
  for (const tag of scanTags(text)) atoms.push({ from: base + tag.from, to: base + tag.to });
  const note = FOOTNOTE_DEFINITION.exec(text);
  if (note) atoms.push({ from: base, to: base + note[0].length, fixed: true });
  const last = text.slice(text.lastIndexOf("\n") + 1);
  const id = ID_AT_END.exec(last);
  if (id) atoms.push({ from: container.to - last.length + last.indexOf("^", id.index), to: container.to, fixed: true });
  return atoms;
}

/// `[from, to)` allargato ai tratti che taglia: dove vanno i segni. `null` se
/// sta dentro uno che non prende formati. Un cursore in mezzo a un tratto lo
/// prende tutto.
export function wholeAtoms(state: EditorState, from: number, to: number): Span | null {
  let a = from;
  let b = to;
  const atoms = containersAt(state, from, to).flatMap((container) => atomsOf(state, container));
  for (let grown = true; grown;) {
    grown = false;
    for (const atom of atoms) {
      if (from === to && a === b ? !(atom.from < a && a < atom.to) : b <= atom.from || atom.to <= a) continue;
      if (a <= atom.from && atom.to <= b && a < b) continue;
      if (atom.content && atom.content.from <= a && b <= atom.content.to) continue;
      const fixed = atom.fixed || state.doc.lineAt(atom.from).to < atom.to;
      if (fixed && atom.from <= from && to <= atom.to) return null;
      // Un formato non passa da una riga all'altra: chi ne esce resta com'è.
      if (fixed) continue;
      a = Math.min(a, atom.from);
      b = Math.max(b, atom.to);
      grown = true;
    }
  }
  return { from: a, to: b };
}
