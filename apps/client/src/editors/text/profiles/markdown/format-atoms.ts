// I tratti in riga che i segni di un formato non possono spezzare: un wikilink,
// la destinazione di un link, un tag, un rimando a una nota a piè, un codice,
// una formula, un indirizzo. `[[**No**ta]]` porta a un'altra nota, e
// `#**tag**` non è più un tag: il formato va attorno a tutto il tratto.
import { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import type { SyntaxNode, Tree } from "@lezer/common";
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
/// l'etichetta di una definizione, una formula su più righe). `apart`: neppure
/// insieme al testo che segue, perché vale solo in testa al suo blocco. `alone`:
/// un'immagine, un incorporamento o una formula grande da soli nella riga: coi
/// segni attorno non sarebbero più un blocco.
interface Atom extends Span {
  readonly content?: Span;
  readonly fixed?: boolean;
  readonly apart?: boolean;
  readonly alone?: boolean;
}

type Read = (from: number, to: number) => string;

function containersAt(tree: Tree, from: number, to: number): SyntaxNode[] {
  const found: SyntaxNode[] = [];
  tree.iterate({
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

function atomsOf(read: Read, container: SyntaxNode): Atom[] {
  const base = container.from;
  if (container.name === "LinkReference") return [{ from: base, to: container.to, fixed: true, apart: true }];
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
  const lone = (from: number, to: number) => /(?:^|\n)[\s>]*$/.test(text.slice(0, from - base)) && /^[ \t]*(?:\n|$)/.test(text.slice(to - base));
  const atoms: Atom[] = formulas.map(({ from, to, display }) => ({ from, to, fixed: display, alone: display && lone(from, to) }));
  // I segni degli altri formati li conosce già il gesto, e un tag HTML pure.
  for (const native of natives) {
    const name = read(native.from, native.from + 1);
    if (name === "!") atoms.push({ ...native, alone: lone(native.from, native.to) });
    else if (name === "[" || name === "`") atoms.push(native);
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
    atoms.push(alias ? { from, to, content: alias } : { from, to, alone: link.embed && lone(from, to) });
  }
  for (const tag of scanTags(text)) atoms.push({ from: base + tag.from, to: base + tag.to });
  const note = FOOTNOTE_DEFINITION.exec(text);
  if (note) atoms.push({ from: base, to: base + note[0].length, fixed: true, apart: true });
  const last = text.slice(text.lastIndexOf("\n") + 1);
  const id = ID_AT_END.exec(last);
  if (id) atoms.push({ from: container.to - last.length + last.indexOf("^", id.index), to: container.to, fixed: true });
  return atoms;
}

function atomsIn(state: EditorState, from: number, to: number): Atom[] {
  const read = (a: number, b: number) => state.doc.sliceString(a, b);
  return containersAt(syntaxTree(state), from, to).flatMap((container) => atomsOf(read, container));
}

/// I tratti di `tree` dove ciò che somiglia a un segno è testo loro: `$a*b*c$`,
/// `[[a **b** c]]`. Il testo di un link e il nome mostrato non ne fanno parte.
export function solidOf(read: Read, tree: Tree, from: number, to: number): Span[] {
  return containersAt(tree, from, to).flatMap((container) => atomsOf(read, container)).flatMap(({ from, to, content }) =>
    content ? [{ from, to: content.from }, { from: content.to, to }] : [{ from, to }]);
}

export function solidIn(state: EditorState, from: number, to: number): Span[] {
  return solidOf((a, b) => state.doc.sliceString(a, b), syntaxTree(state), from, to);
}

/// `[from, to)` finisce con un indirizzo nudo, che si prende anche gli `=` e i
/// `^` scritti subito dopo.
export function endsWithAddress(state: EditorState, from: number, to: number): boolean {
  return atomsIn(state, from, to).some((atom) =>
    !atom.content && atom.to === to && /^(?:[a-z][\w+.-]*:|www\.)|^[^#`$![<]+@/i.test(state.doc.sliceString(atom.from, atom.to)));
}

/// `[from, to)` allargato ai tratti che taglia, e fuori da quelli che non
/// prendono formati: dove vanno i segni. `null` se non ne resta. Un cursore in
/// mezzo a un tratto lo prende tutto. `alone`: è proprio un tratto da solo nella
/// sua riga, che può perdere dei segni ma non prenderne.
export function wholeAtoms(state: EditorState, from: number, to: number): (Span & { readonly alone?: boolean }) | null {
  let a = from;
  let b = to;
  const atoms = atomsIn(state, from, to);
  // Un formato non passa da una riga all'altra di un tratto.
  const fixed = (atom: Atom) => atom.fixed || state.doc.lineAt(atom.from).to < atom.to;
  const cut = (atom: Atom) => a < atom.to && atom.from < b && !(a <= atom.from && atom.to <= b && !atom.apart)
    && !(atom.content && atom.content.from <= a && b <= atom.content.to);
  for (let grown = true; grown;) {
    grown = false;
    for (const atom of atoms) {
      if (from === to && a === b ? !(atom.from < a && a < atom.to) : b <= atom.from || atom.to <= a) continue;
      if (a <= atom.from && atom.to <= b && a < b) continue;
      if (atom.content && atom.content.from <= a && b <= atom.content.to) continue;
      if (fixed(atom)) {
        if (atom.from <= from && to <= atom.to) return null;
        continue;
      }
      a = Math.min(a, atom.from);
      b = Math.max(b, atom.to);
      grown = true;
    }
  }
  if (a === b) return { from: a, to: b };
  for (const atom of atoms) {
    if (!fixed(atom) || !cut(atom)) continue;
    if (atom.to < b) a = atom.to;
    else b = Math.max(a, atom.from);
  }
  const text = state.doc.sliceString(a, b);
  if (!text.trim()) return null;
  a += text.length - text.trimStart().length;
  b -= text.length - text.trimEnd().length;
  if (atoms.some(cut)) return null;
  return { from: a, to: b, alone: atoms.some((atom) => atom.alone === true && atom.from === a && atom.to === b) };
}
