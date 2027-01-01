// Le parentesi quadre che non rimandano a niente restano testo (UX-612).
//
// Lezer legge ogni `[parole]` come un collegamento per riferimento, perché
// non sa se più giù c'è la definizione `[parole]: indirizzo`; e lo stesso
// fa con `![parole]`. L'evidenziatore gli dava quindi il colore e la
// sottolineatura del collegamento, mentre la Lettura e l'export (comrak)
// scrivono le parentesi come testo. Qui il segno del collegamento resta solo
// a chi ne è davvero uno: con l'indirizzo, con l'etichetta, con la sua
// definizione nella nota (anche quella di una nota a piè di pagina, `[^1]:`),
// o dentro un wikilink `[[…]]`.
import { type EditorState, type Extension, StateField } from "@codemirror/state";
import type { SyntaxNode, Tree } from "@lezer/common";
import { syntaxRefiners, type SyntaxRefiner } from "../../theme";

/// La riga di una definizione: `[etichetta]:` in testa, anche in una
/// citazione o una voce di elenco.
const DEFINITION = /^[ \t>]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)?\[((?:[^\]\\\n]|\\.){1,999})\]:/;

/// L'etichetta come la confronta CommonMark: maiuscole e spazi non contano.
export function normalizeLabel(label: string): string {
  return label.trim().replace(/\s+/g, " ").toLowerCase();
}

function scanLabels(state: EditorState): ReadonlySet<string> {
  const labels = new Set<string>();
  for (const line of state.doc.iterLines()) {
    // Il controllo veloce prima della regola: quasi nessuna riga ha `]:`.
    if (!line.includes("]:")) continue;
    const found = DEFINITION.exec(line);
    if (found) labels.add(normalizeLabel(found[1]!));
  }
  return labels;
}

/// Le etichette definite nella nota. Si rileggono solo quando una modifica
/// tocca una riga che ha o aveva `]:`: scrivere altrove non costa una
/// lettura di tutto il documento.
const definedLabels = StateField.define<ReadonlySet<string>>({
  create: scanLabels,
  update(labels, tr) {
    if (!tr.docChanged) return labels;
    let touched = false;
    tr.changes.iterChangedRanges((fromA, toA, fromB, toB) => {
      if (touched) return;
      const before = tr.startState.doc;
      const after = tr.state.doc;
      const old = before.sliceString(before.lineAt(fromA).from, before.lineAt(toA).to);
      const now = after.sliceString(after.lineAt(fromB).from, after.lineAt(toB).to);
      touched = old.includes("]:") || now.includes("]:");
    });
    return touched ? scanLabels(tr.state) : labels;
  },
});

/// La nota ha la definizione dell'etichetta `label`.
export function isDefinedLabel(state: EditorState, label: string): boolean {
  return (state.field(definedLabels, false) ?? scanLabels(state)).has(normalizeLabel(label));
}

function linkAround(tree: Tree, pos: number): SyntaxNode | null {
  for (let node: SyntaxNode | null = tree.resolveInner(pos, 1); node; node = node.parent) {
    if (node.name === "Link" || node.name === "Image") return node;
  }
  return null;
}

/// Un collegamento che non rimanda a niente: solo `[parole]` (o `![parole]`),
/// senza indirizzo, senza etichetta, senza definizione e fuori da `[[…]]`.
export function isBareBrackets(state: EditorState, node: SyntaxNode, labels: ReadonlySet<string>): boolean {
  if (node.getChild("URL") || node.getChild("LinkLabel")) return false;
  const doc = state.doc;
  // `[testo]()` ha l'indirizzo vuoto: è un collegamento.
  if (doc.sliceString(node.to - 1, node.to) !== "]") return false;
  // `[[pagina]]` e `![[pagina]]`: Lezer legge `[pagina]` dentro le doppie.
  if (doc.sliceString(node.from - 1, node.from) === "[" && doc.sliceString(node.to, node.to + 1) === "]") return false;
  const open = node.name === "Image" ? 2 : 1;
  return !labels.has(normalizeLabel(doc.sliceString(node.from + open, node.to - 1)));
}

const refineBareBrackets: SyntaxRefiner = (state, tree) => {
  const labels = state.field(definedLabels, false);
  if (!labels) return null;
  const known = new Map<number, boolean>();
  return (from, to, classes) => {
    if (!classes.includes("fub-syn-link")) return classes;
    const node = linkAround(tree, from);
    if (!node || to > node.to) return classes;
    let bare = known.get(node.from);
    if (bare === undefined) known.set(node.from, bare = isBareBrackets(state, node, labels));
    if (!bare) return classes;
    // Le parentesi di un collegamento hanno anche il colore dei segni: qui
    // sono testo come le lettere fra loro.
    const mark = tree.resolveInner(from, 1).name === "LinkMark";
    return classes.split(" ").filter((each) => each !== "fub-syn-link" && !(mark && each === "fub-syn-string")).join(" ");
  };
};

/// Le parentesi quadre senza collegamento restano testo, in tutte le viste.
export const bareBrackets: Extension = [definedLabels, syntaxRefiners.of(refineBareBrackets)];
