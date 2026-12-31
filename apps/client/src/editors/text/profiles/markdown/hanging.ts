// Il rientro sospeso delle voci d'elenco in Live (D2): la prima riga parte dal
// segno, quelle che vanno a capo dal testo. La larghezza del prefisso (rientro,
// segno, casella) si misura sulla riga com'è disegnata, perché il pallino e la
// casella non sono larghi quanto i caratteri che sostituiscono; poi la riga
// prende un rientro pari al prefisso e `text-indent` negativo uguale.
//
// Le righe che continuano il primo paragrafo della voce (`- [ ] Spedire…`
// e sotto `  📅 2026-11-17`) sono righe a sé per CodeMirror, ma in Lettura
// sono lo stesso paragrafo: partono anch'esse dal testo della voce. Il loro
// rientro scritto si misura e si toglie dal prefisso, così il primo carattere
// cade sotto il testo della riga d'apertura qualunque rientro abbiano.
//
// Il rientro va in `--file-hang`: dentro una citazione o un riquadro la riga ha
// già il suo, e la pelle gli somma quello della voce.
//
// In una scheda della lavagna (`insideCard`) la voce sta al rientro che ha nella
// scheda letta, che dipende da quante liste la contengono: qui si dice quel
// numero (`--file-depth`) e quanto è largo ciò che precede il testo, e la pelle
// mette le righe al loro posto.
import { syntaxTree } from "@codemirror/language";
import type { SyntaxNode } from "@lezer/common";
import { type ChangeSet, type Extension, type Range, StateEffect } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { openLifetime } from "../../../../ui/lifetime";
import { BOX, insideCard } from "./card-rows";

/// I blocchi che possono contenere voci: negli altri (paragrafi, titoli,
/// codice, tabelle) non si scende, e le loro parti in riga non si guardano.
const HOLDS_ITEMS = new Set(["Document", "Blockquote", "BulletList", "OrderedList"]);

/// Le righe d'apertura delle voci visibili e la fine del loro prefisso.
///
/// L'albero si scorre una volta sola, dal primo all'ultimo tratto visibile:
/// nella Live i blocchi resi spezzano la vista in molti tratti, e ripartire
/// dalla radice per ognuno costava più della lettura. Le voci che cadono
/// sotto un blocco reso restano fuori.
export function listPrefixes(view: EditorView): Prefix[] {
  const out: Prefix[] = [];
  const doc = view.state.doc;
  const visible = view.visibleRanges;
  const card = view.state.facet(insideCard);
  if (visible.length === 0) return out;
  let index = 0;
  syntaxTree(view.state).iterate({
    from: visible[0]!.from,
    to: visible[visible.length - 1]!.to,
    enter(node) {
      if (node.name !== "ListItem") return HOLDS_ITEMS.has(node.name);
      const mark = node.node.getChild("ListMark");
      if (!mark) return;
      const line = doc.lineAt(node.from);
      const depth = listDepth(node.node);
      if (doc.lineAt(mark.from).number !== line.number) return;
      // Soltanto le voci la cui riga d'apertura si disegna.
      while (index < visible.length && visible[index]!.to <= line.from) index++;
      if (index === visible.length || visible[index]!.from > line.from) return;
      let end = mark.to;
      const paragraph = node.node.getChild("Paragraph") ?? node.node.getChild("Task");
      const task = paragraph?.getChild("Task")?.getChild("TaskMarker") ?? paragraph?.getChild("TaskMarker");
      if (task && doc.lineAt(task.from).number === line.number) end = task.to;
      // La scheda letta disegna la casella con qualunque segno (`[/]`), che per la
      // grammatica è testo: lì anche quella precede il testo.
      const boxed = card && !task && paragraph !== null && doc.lineAt(paragraph.from).number === line.number
        && BOX.test(doc.sliceString(paragraph.from, Math.min(paragraph.to, paragraph.from + 8)));
      if (boxed) end = paragraph.from + doc.sliceString(paragraph.from, line.to).indexOf("]") + 1;
      while (end < line.to && /[ \t]/.test(doc.sliceString(end, end + 1))) end++;
      if (end >= line.to) return;
      out.push({ line: line.from, end, depth, task: task != null || boxed });
      const continued = (number: number, last: number): void => {
        for (; number <= last; number++) {
          const next = doc.line(number);
          let text = next.from;
          // Il rientro, e in una citazione i suoi `>`: come quelli della riga
          // d'apertura, stanno nella misura.
          while (text < next.to && /[ \t>]/.test(doc.sliceString(text, text + 1))) text++;
          if (text < next.to) out.push({ line: next.from, end: text, of: line.from, depth });
        }
      };
      // Le righe che continuano il paragrafo, se il paragrafo comincia sulla
      // riga d'apertura.
      if (paragraph && doc.lineAt(paragraph.from).number === line.number) continued(line.number + 1, doc.lineAt(paragraph.to).number);
      // Nella scheda anche gli altri paragrafi della voce stanno sotto il testo.
      if (!card) return;
      for (const other of node.node.getChildren("Paragraph")) {
        const first = doc.lineAt(other.from).number;
        if (first > line.number) continued(first, doc.lineAt(other.to).number);
      }
    },
  });
  return out;
}

/// La riga d'apertura di una voce e la fine del suo prefisso; o una riga che
/// ne continua il paragrafo (`of` è la riga d'apertura) e la fine del suo
/// rientro scritto. `depth`: quante liste contengono la voce; `task`: la riga
/// d'apertura ha la casella.
type Prefix = { line: number; end: number; of?: number; depth: number; task?: boolean };

/// Quante liste contengono la voce `item`, la sua compresa.
function listDepth(item: SyntaxNode): number {
  let depth = 0;
  for (let up = item.parent; up; up = up.parent) if (up.name === "BulletList" || up.name === "OrderedList") depth++;
  return depth;
}

/// Le larghezze misurate valgono ancora dopo `changes` (già portate sulle
/// posizioni nuove): ogni voce visibile ne ha una e nessuna modifica cade fra
/// l'inizio della sua riga e il suo testo. Il prefisso (rientro, segno,
/// casella) si disegna uguale finché nessuno lo tocca, e rimisurarlo a ogni
/// battuta leggeva le coordinate di ogni voce visibile.
export function widthsHold(widths: ReadonlyMap<number, number>, prefixes: readonly Pick<Prefix, "line" | "end">[], changes: ChangeSet): boolean {
  const changed: { from: number; to: number }[] = [];
  changes.iterChangedRanges((_fromA, _toA, fromB, toB) => changed.push({ from: fromB, to: toB }));
  return prefixes.every(({ line, end }) => widths.has(line)
    && !changed.some((range) => range.from <= end && range.to >= line));
}

const measured = StateEffect.define<null>();

function hangOf(width: number): Decoration {
  const px = Math.round(width * 10) / 10;
  return Decoration.line({ class: "cm-fub-hanging", attributes: { style: `--file-hang: ${px}px; text-indent: -${px}px` } });
}

/// Una riga che continua il paragrafo della voce: tutta spostata, perché il
/// suo primo carattere e quelli che vanno a capo stiano sotto il testo.
function continuedOf(shift: number): Decoration {
  const px = Math.round(shift * 10) / 10;
  return Decoration.line({ class: "cm-fub-hanging cm-fub-continued", attributes: { style: `--file-hang: ${px}px` } });
}

/// Una riga di una voce nella scheda: quanto è largo ciò che sta prima del testo
/// (segno e rientro, o solo il rientro scritto se la riga continua la voce) e
/// quante liste la contengono.
function cardRowOf(width: number, { of, depth, task }: Prefix): Decoration {
  const px = Math.round(width * 10) / 10;
  const kind = of !== undefined ? " cm-fub-continued" : task ? " cm-fub-card-task" : "";
  return Decoration.line({ class: `cm-fub-hanging cm-fub-card-item${kind}`, attributes: { style: `--file-hang: ${px}px; --file-depth: ${depth}` } });
}

// Il rientro negativo è della riga: i pezzi in blocco dentro di lei (il
// pallino disegnato, la casella, le pastiglie) non lo ereditano.
const theme = EditorView.baseTheme({
  ".cm-line.cm-fub-hanging": { paddingLeft: "var(--file-hang)" },
  ".cm-line.cm-fub-card-item": { textIndent: "calc(-1 * var(--file-hang))" },
  ".cm-fub-hanging *, .cm-fub-hanging *::before": { textIndent: "0" },
});

/// Dove comincia il testo della riga a `line`. Il `>` di una citazione, a vista,
/// sta a sinistra di quel punto: lì conta il bordo interno della riga.
function textStart(view: EditorView, line: number): { left: number; top: number } | null {
  const at = view.coordsAtPos(line, 1);
  if (!at || view.state.doc.sliceString(line, line + 1) !== ">") return at;
  const { node } = view.domAtPos(line);
  const row = (node instanceof Element ? node : node.parentElement)?.closest(".cm-line");
  if (!row) return at;
  // In una scheda la riga può stare al centro o a destra, e il bordo non dice
  // dove comincia: lo dice la fine del `>`, che da nascosto non occupa posto.
  if (view.state.facet(insideCard)) {
    const mark = row.querySelector(".cm-fub-quote-mark");
    return mark ? { left: mark.getBoundingClientRect().right, top: at.top } : at;
  }
  const style = getComputedStyle(row);
  const left = row.getBoundingClientRect().left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft) + parseFloat(style.textIndent);
  return Number.isFinite(left) ? { left, top: at.top } : at;
}

/// Il rientro sospeso: decorazioni di riga dalle larghezze misurate.
export function hangingIndent(): Extension {
  return [theme, ViewPlugin.fromClass(
    class {
      decorations: DecorationSet = Decoration.none;
      widths = new Map<number, number>();
      readonly life = openLifetime();
      constructor(readonly view: EditorView) { this.measure(); }
      update(update: ViewUpdate): void {
        if (update.transactions.some((tr) => tr.effects.some((e) => e.is(measured)))) {
          this.decorations = this.build().decorations;
          return;
        }
        if (update.docChanged) this.widths = new Map([...this.widths].map(([at, w]) => [update.changes.mapPos(at), w]));
        if (update.docChanged || update.viewportChanged || update.geometryChanged || syntaxTree(update.startState) !== syntaxTree(update.state)) {
          const { decorations, prefixes } = this.build();
          this.decorations = decorations;
          if (!this.measuredStill(update, prefixes)) this.measure();
        }
      }
      measuredStill(update: ViewUpdate, prefixes: readonly Pick<Prefix, "line" | "end">[]): boolean {
        // Una modifica che cambia l'altezza può aver spostato le righe, e un
        // aggiornamento senza modifiche viene dalla vista (misura, tratto).
        if (!update.docChanged || update.viewportMoved || update.heightChanged) return false;
        return widthsHold(this.widths, prefixes, update.changes);
      }
      build(): { decorations: DecorationSet; prefixes: Prefix[] } {
        const out: Range<Decoration>[] = [];
        const prefixes = listPrefixes(this.view);
        const card = this.view.state.facet(insideCard);
        for (const prefix of prefixes) {
          const { line, of } = prefix;
          const width = this.widths.get(line);
          if (card) {
            // Una riga che continua può non avere rientro scritto: vale zero, e
            // il suo posto nella voce ce l'ha lo stesso.
            if (width !== undefined && (width > 0 || of !== undefined)) out.push(cardRowOf(width, prefix).range(line));
          } else if (width && width > 0) out.push((of === undefined ? hangOf(width) : continuedOf(width)).range(line));
        }
        return { decorations: Decoration.set(out, true), prefixes };
      }
      measure(): void {
        this.view.requestMeasure({
          key: this,
          read: (view) => {
            const next = new Map<number, number>();
            const prefixes = listPrefixes(view);
            // Il rientro scritto di una riga che continua si misura senza lo
            // spostamento che le è già stato dato: il padding sposta l'inizio
            // della riga e il testo insieme, la differenza resta quella.
            for (const { line, end, of } of prefixes) {
              const start = textStart(view, line);
              // Di una riga che continua conta dove finisce il rientro, non
              // dove comincia il primo carattere: se quel carattere apre una
              // pastiglia, il suo margine interno resterebbe fuori dal conto.
              const text = view.coordsAtPos(end, of !== undefined && end > line ? -1 : 1);
              // Soltanto se la prima riga visiva porta anche l'inizio del testo;
              // se no la voce resta senza rientro (larghezza zero), ma misurata.
              // Su una lavagna ingrandita le misure dello schermo tornano a quelle
              // dello stile.
              if (start && text) next.set(line, Math.abs(text.top - start.top) < 2 ? (text.left - start.left) / view.scaleX : 0);
            }
            // Nella scheda serve il rientro scritto, com'è.
            if (view.state.facet(insideCard)) return next;
            for (const { line, of } of prefixes) {
              if (of === undefined) continue;
              const width = next.get(of) ?? 0;
              next.set(line, Math.max(0, width - (next.get(line) ?? 0)));
            }
            return next;
          },
          write: (next) => {
            let same = next.size === this.widths.size;
            for (const [at, w] of next) if (Math.abs((this.widths.get(at) ?? -1) - w) > 0.5) same = false;
            if (same) return;
            this.widths = next;
            queueMicrotask(() => { if (!this.life.closed) this.view.dispatch({ effects: measured.of(null) }); });
          },
        });
      }
      destroy(): void { this.life.close(); }
    },
    { decorations: (value) => value.decorations },
  )];
}
