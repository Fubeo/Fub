// Le righe di una nota aperta in una scheda della lavagna stanno dove le mette la
// scheda letta. Là la distanza fra due blocchi è il margine del primo, con o
// senza una riga vuota in mezzo; qui i blocchi sono righe attaccate. Queste
// decorazioni dicono quali righe si staccano da quella sopra e quali righe
// contano come vuote; quanto, lo dice la pelle (`canvas-cards.css`). I rientri
// degli elenchi sono di `hanging.ts`, che legge `insideCard` da qui.
import { syntaxTree } from "@codemirror/language";
import { type EditorState, type Extension, Facet, type Line, RangeSetBuilder } from "@codemirror/state";
import { Decoration, type DecorationSet, type EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";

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
/// I blocchi che possono stare attaccati alla riga sopra e staccarsene.
const OPENERS = new Set(["ListItem", "Paragraph", "Blockquote"]);
const isHeading = (name: string): boolean => name.startsWith("ATXHeading");
/// La casella con un segno qualunque in testa alla voce, come la legge la resa
/// (`renderListItemNode`): `[/]` non è un `Task` per la grammatica.
export const BOX = /^\[[^\]\r\n]\](?=[ \t]|$)/u;

const textFrom = (line: Line): number => line.from + /^[ \t>]*/.exec(line.text)![0].length;
const isBlank = (line: Line): boolean => textFrom(line) === line.to;

function ancestors(state: EditorState, pos: number, side: -1 | 1): SyntaxNode[] {
  const out: SyntaxNode[] = [];
  for (let node: SyntaxNode | null = syntaxTree(state).resolveInner(pos, side); node; node = node.parent) out.push(node);
  return out;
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
  const leaf = over.find((node) => node.name === "Paragraph" || node.name === "Task");
  if (!leaf) return null;
  const item = leaf.parent?.name === "ListItem" ? leaf.parent : null;
  const boxed = item !== null && (leaf.name === "Task"
    || (item.getChild("Paragraph")?.from === leaf.from && BOX.test(doc.sliceString(leaf.from, Math.min(leaf.to, leaf.from + 8)))));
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
    if (ancestors(state, line.from, 1).some((node) => node.name === "FencedCode" || node.name === "CodeBlock")) continue;
    let below = number + 1;
    while (below <= doc.lines && isBlank(doc.line(below))) below++;
    if (above >= 1 && below <= doc.lines && spaced(state, doc.line(above), doc.line(below)) === false) out.push({ from: line.from, row: "none" });
    else if (line.length > 0) out.push({ from: line.from, row: "blank" });
  }
  return out;
}

/// Le estensioni di una nota che si scrive in una scheda.
export function cardNote(): Extension {
  return [insideCard.of(true), ViewPlugin.fromClass(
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
