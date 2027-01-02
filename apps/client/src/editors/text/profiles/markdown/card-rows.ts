// Le righe di una nota aperta in una scheda della lavagna stanno dove le mette la
// scheda letta. Là la distanza fra due blocchi è il margine del primo, con o
// senza una riga vuota in mezzo; qui i blocchi sono righe attaccate. Queste
// decorazioni dicono quali righe si staccano da quella sopra e quali righe
// contano come vuote; quanto, lo dice la pelle (`canvas-cards.css`). I rientri
// degli elenchi sono di `hanging.ts`, che legge `insideCard` da qui.
//
// Il codice, nella scheda letta, è testo in carattere fisso con la sua tinta:
// senza recinti, senza testata, senza riquadro. Qui i recinti si chiudono finché
// il cursore non è sulla loro riga, il rientro scritto (quattro spazi, o quello
// della voce che lo contiene) esce a sinistra, e la tinta sta sul testo.
import { syntaxTree } from "@codemirror/language";
import { type EditorState, type Extension, Facet, type Line, Prec, type Range, RangeSetBuilder, type Text } from "@codemirror/state";
import { Decoration, type DecorationSet, type EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";
import { calloutHead, opensQuoted } from "./callout-head";

/// L'editor scrive dentro una scheda della lavagna.
export const insideCard = Facet.define<boolean, boolean>({ combine: (values) => values.some(Boolean) });

/// Che cosa ha di suo una riga della scheda: `gap` si stacca da quella sopra;
/// `blank` è vuota per chi legge (ha solo i `>` di una citazione, o spazi);
/// `none` è vuota fra due blocchi che la scheda letta tiene attaccati.
export type CardRow = "gap" | "blank" | "none";

const ROWS: Record<CardRow, Decoration> = {
  gap: Decoration.line({ class: "cm-fub-card-gap" }),
  blank: Decoration.line({ class: "cm-fub-card-blank" }),
  none: Decoration.line({ class: "cm-fub-card-blank cm-fub-card-none" }),
};

const LISTS = new Set(["BulletList", "OrderedList"]);
const CODE = new Set(["FencedCode", "CodeBlock"]);
/// I blocchi che possono stare attaccati alla riga sopra e staccarsene.
const OPENERS = new Set(["ListItem", "Paragraph", "Blockquote", ...CODE]);
const isHeading = (name: string): boolean => name.startsWith("ATXHeading");
/// La casella con un segno qualunque in testa alla voce, come la legge la resa
/// (`renderListItemNode`): `[/]` non è un `Task` per la grammatica.
export const BOX = /^\[[^\]\r\n]\](?=[ \t]|$)/u;

/// La voce comincia con una casella, di qualunque stato?
export function isTask(item: SyntaxNode, doc: Text): boolean {
  if (item.getChild("Task")) return true;
  const own = item.getChild("ListMark")?.nextSibling;
  return own?.name === "Paragraph" && BOX.test(doc.sliceString(own.from, Math.min(own.to, own.from + 8)));
}

const textFrom = (line: Line): number => line.from + /^[ \t>]*/.exec(line.text)![0].length;
const isBlank = (line: Line): boolean => textFrom(line) === line.to;

function ancestors(state: EditorState, pos: number, side: -1 | 1): SyntaxNode[] {
  const out: SyntaxNode[] = [];
  for (let node: SyntaxNode | null = syntaxTree(state).resolveInner(pos, side); node; node = node.parent) out.push(node);
  return out;
}

/// Quante liste contengono `node`; di una voce, la sua compresa.
export function listDepth(node: SyntaxNode): number {
  let depth = 0;
  for (let up = node.parent; up; up = up.parent) if (LISTS.has(up.name)) depth++;
  return depth;
}

/// La distanza fra la riga scritta `above` e `below`, la prossima scritta: vera
/// se la scheda letta ne lascia una, falsa se non ne lascia, `null` se le due
/// righe sono dello stesso blocco o di blocchi che questa regola non guarda.
function spaced(state: EditorState, above: Line, below: Line): boolean | null {
  const doc = state.doc;
  const start = textFrom(below);
  const over = ancestors(state, above.to, -1);
  const under = ancestors(state, start, 1);
  // Comincia qui un blocco? Quelli già aperti sopra non contano.
  if (!under.some((node) => (OPENERS.has(node.name) || isHeading(node.name)) && doc.lineAt(node.from).number === below.number)) return null;
  const leaf = over.find((node) => node.name === "Paragraph" || node.name === "Task" || CODE.has(node.name));
  if (!leaf) return null;
  const item = leaf.parent?.name === "ListItem" ? leaf.parent : null;
  const boxed = item !== null && (leaf.name === "Task" || (item.getChild("Paragraph")?.from === leaf.from && isTask(item, doc)));
  // Il testo di un compito non ha margine: la distanza la dà la lista che lì
  // finisce, se finisce.
  if (!boxed) return true;
  return over.some((node) => LISTS.has(node.name) && !under.some((other) => other.name === node.name && other.from === node.from));
}

/// Le righe da vestire fra `from` e `to`.
export function cardRows(state: EditorState, from: number, to: number): { from: number; row: CardRow }[] {
  const out: { from: number; row: CardRow }[] = [];
  const doc = state.doc;
  const last = doc.lineAt(to).number;
  for (let number = doc.lineAt(from).number; number <= last; number++) {
    const line = doc.line(number);
    let above = number - 1;
    while (above >= 1 && isBlank(doc.line(above))) above--;
    if (!isBlank(line)) {
      if (above >= 1 && above === number - 1 && spaced(state, doc.line(above), line)) out.push({ from: line.from, row: "gap" });
      continue;
    }
    // Una riga bianca dentro un blocco di codice è codice.
    if (ancestors(state, line.from, 1).some((node) => CODE.has(node.name))) continue;
    let below = number + 1;
    while (below <= doc.lines && isBlank(doc.line(below))) below++;
    if (above >= 1 && below <= doc.lines && spaced(state, doc.line(above), doc.line(below)) === false) out.push({ from: line.from, row: "none" });
    else if (line.length > 0) out.push({ from: line.from, row: "blank" });
  }
  return out;
}

/// Una riga di un blocco di codice: `fence` è un recinto da chiudere, `text` dove
/// comincia il codice (`null` se la riga non ne ha), `indent` le colonne scritte
/// prima di lui che la scheda letta non mostra, `depth` le liste che lo
/// contengono; `first` e `last` sono la prima e l'ultima riga del codice.
export interface CardCodeRow {
  readonly from: number;
  readonly fence: boolean;
  readonly text: number | null;
  readonly indent: number;
  readonly depth: number;
  readonly first: boolean;
  readonly last: boolean;
}

const TAB = 4;
function columns(text: string): number {
  let count = 0;
  for (const char of text) count = char === "\t" ? count + TAB - (count % TAB) : count + 1;
  return count;
}

/// Un diagramma e il codice di un riquadro hanno un disegno loro.
function drawnApart(state: EditorState, node: SyntaxNode): boolean {
  const info = node.getChild("CodeInfo");
  if (info && /^mermaid(?!\S)/iu.test(state.doc.sliceString(info.from, info.to))) return true;
  for (let up = node.parent; up; up = up.parent) {
    if (up.name === "Blockquote" && up.parent?.name === "Document" && !opensQuoted(up) && calloutHead(state.doc.lineAt(up.from).text)) return true;
  }
  return false;
}

/// Le righe di codice fra `from` e `to`.
export function cardCode(state: EditorState, from: number, to: number): CardCodeRow[] {
  const out: CardCodeRow[] = [];
  const doc = state.doc;
  syntaxTree(state).iterate({
    from,
    to,
    enter({ name, node }) {
      if (!CODE.has(name)) return;
      if (drawnApart(state, node)) return false;
      const marks = node.getChildren("CodeMark");
      const open = doc.lineAt(node.from).number;
      const end = doc.lineAt(node.to).number;
      const closed = marks.length > 1 && doc.lineAt(marks[marks.length - 1]!.from).number > open;
      const first = marks.length > 0 ? open + 1 : open;
      const last = closed ? end - 1 : end;
      const texts = node.getChildren("CodeText");
      const depth = listDepth(node);
      for (let number = Math.max(open, doc.lineAt(from).number); number <= Math.min(end, doc.lineAt(to).number); number++) {
        const line = doc.line(number);
        if (number < first || number > last) {
          // Un blocco senza righe, o il segno di una voce davanti al recinto: la
          // riga resta, o non si saprebbe più dove scrivere.
          const shut = first <= last && (number !== open || /^[ \t>]*$/.test(doc.sliceString(line.from, node.from)));
          out.push({ from: line.from, fence: shut, text: null, indent: 0, depth, first: false, last: false });
          continue;
        }
        const piece = texts.find((code) => code.to > line.from && code.from < line.to);
        const text = piece ? Math.max(piece.from, line.from) : null;
        // I `>` di una citazione sono già nascosti, con lo spazio che li segue.
        const written = text === null ? "" : /^(?:.*>[ ]?)?(.*)$/u.exec(doc.sliceString(line.from, text))![1]!;
        out.push({ from: line.from, fence: false, text, indent: columns(written), depth, first: number === first, last: number === last });
      }
      return false;
    },
  });
  return out;
}

function codeDecorations(view: EditorView): DecorationSet {
  const out: Range<Decoration>[] = [];
  const seen = new Set<number>();
  for (const { from, to } of view.visibleRanges) {
    for (const row of cardCode(view.state, from, to)) {
      if (seen.has(row.from)) continue;
      seen.add(row.from);
      out.push(Decoration.line({
        class: row.fence ? "cm-fub-card-code cm-fub-card-fence" : "cm-fub-card-code",
        attributes: { style: `--file-depth: ${row.depth}; --card-code-indent: ${row.indent}` },
      }).range(row.from));
      const end = view.state.doc.lineAt(row.from).to;
      if (row.text === null || row.text >= end) continue;
      const edges = `${row.first ? " cm-fub-card-code-start" : ""}${row.last ? " cm-fub-card-code-end" : ""}`;
      out.push(Decoration.mark({ class: `cm-fub-card-code-text${edges}` }).range(row.text, end));
    }
  }
  return Decoration.set(out, true);
}

/// La tinta sta fuori dai colori della sintassi: la precedenza più bassa fa
/// l'elemento più esterno, uno solo per riga.
const codeRows = Prec.lowest(ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) { this.decorations = codeDecorations(view); }
    update(update: ViewUpdate): void {
      if (update.docChanged || update.viewportChanged || syntaxTree(update.startState) !== syntaxTree(update.state)) this.decorations = codeDecorations(update.view);
    }
  },
  { decorations: (plugin) => plugin.decorations },
));

/// Le estensioni di una nota che si scrive in una scheda.
export function cardNote(): Extension {
  return [insideCard.of(true), codeRows, ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) { this.decorations = this.build(view); }
      update(update: ViewUpdate): void {
        if (update.docChanged || update.viewportChanged || syntaxTree(update.startState) !== syntaxTree(update.state)) this.decorations = this.build(update.view);
      }
      build(view: EditorView): DecorationSet {
        const builder = new RangeSetBuilder<Decoration>();
        let done = -1;
        for (const { from, to } of view.visibleRanges) {
          for (const { from: at, row } of cardRows(view.state, from, to)) {
            if (at <= done) continue;
            builder.add(at, at, ROWS[row]);
            done = at;
          }
        }
        return builder.finish();
      }
    },
    { decorations: (plugin) => plugin.decorations },
  )];
}
