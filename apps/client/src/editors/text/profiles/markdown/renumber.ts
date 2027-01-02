// La rinumerazione degli elenchi (D4). Invio la fa già (`smartListEnter`);
// qui la fanno una cancellazione e uno spostamento di righe: dopo, le voci
// numerate sorelle che seguono riprendono la sequenza dal numero d'inizio
// della tratta, nella stessa transazione, e cambiano soltanto le cifre che
// cambiano. Il delimitatore (`.` o `)`) resta quello di ogni voce.
import { syntaxTree } from "@codemirror/language";
import { type ChangeSet, EditorState, type ChangeSpec, type Text, Transaction } from "@codemirror/state";
import { listItem, type ListEntry } from "../../../../rules/syntax";
import { smartLists } from "../../smart-lists";
import { frontmatterRange } from "./frontmatter-range";

/// Le voci della tratta numerata a cui appartiene la riga `n`: dalla prima
/// sorella in su all'ultima in giù, con le stesse regole di Invio.
function runOf(doc: Text, n: number): { line: number; item: ListEntry }[] | null {
  const here = listItem(doc.line(n).text);
  if (!here || here.kind !== "ordered") return null;
  const sibling = (m: number): ListEntry | "skip" | null => {
    const text = doc.line(m).text;
    const entry = listItem(text);
    const body = text.slice(here.quote.length);
    if (text.startsWith(here.quote) && (!entry || entry.kind === "quote")) {
      if (body.trim() === "" || /^\s*/.exec(body)![0].length > here.indent.length) return "skip";
    }
    if (!entry || entry.quote !== here.quote) return null;
    if (entry.indent.length > here.indent.length) return "skip";
    if (entry.indent.length < here.indent.length || entry.kind !== "ordered") return null;
    return entry;
  };
  let first = n;
  for (let m = n - 1; m >= 1; m--) {
    const found = sibling(m);
    if (found === null) break;
    if (found !== "skip") first = m;
  }
  const run: { line: number; item: ListEntry }[] = [];
  for (let m = first; m <= doc.lines; m++) {
    const found = sibling(m);
    if (found === null) break;
    if (found !== "skip") run.push({ line: m, item: found });
  }
  return run;
}

/// Le modifiche che rinumerano le tratte che toccano le righe date. `head` è
/// la prima voce che la tratta aveva prima della modifica, se c'era: togliere la
/// prima voce non cambia da dove si conta. Vale per una tratta sola, la prima
/// con lo stesso rientro e la stessa citazione: le altre contano dal loro numero.
/// Le righe per cui `closed` dice sì non sono voci, anche se ne hanno l'aspetto.
export function renumberChanges(doc: Text, lines: Iterable<{ line: number; head?: ListEntry }>, closed: (line: number) => boolean = () => false): ChangeSpec[] {
  const out: ChangeSpec[] = [];
  const done = new Set<number>();
  const used = new Set<ListEntry>();
  for (const { line: n, head } of lines) {
    for (const m of [n, n + 1]) {
      if (m < 1 || m > doc.lines || done.has(m) || closed(m)) continue;
      const run = runOf(doc, m);
      if (!run?.length) continue;
      const top = run[0]!.item;
      const same = head !== undefined && !used.has(head) && head.indent === top.indent && head.quote === top.quote;
      if (same) used.add(head);
      let expected = same ? head.number! : top.number!;
      for (const { line, item } of run) {
        done.add(line);
        if (item.number !== expected) {
          const row = doc.line(line);
          const start = item.quote.length + item.indent.length;
          out.push({ from: row.from + start, to: row.from + row.text.indexOf(item.bullet, start), insert: String(expected) });
        }
        expected++;
      }
    }
  }
  return out;
}

/// Se ciò che resta della tratta `run` conta ancora dalla sua prima voce: una
/// voce è rimasta, col numero che le veniva da lì. Tolta la tratta intera, o
/// fino a dove i numeri ricominciano, segue un altro elenco, che tiene i suoi.
function goesOn(old: Text, changes: ChangeSet, run: readonly { line: number; item: ListEntry }[]): boolean {
  const gone: { from: number; to: number }[] = [];
  changes.iterChangedRanges((from, to) => gone.push({ from, to }));
  const left = run.findIndex(({ line, item }) => {
    const row = old.line(line);
    const start = item.quote.length + item.indent.length;
    const to = row.from + row.text.indexOf(item.bullet, start) + 1;
    return !gone.some((range) => range.from <= row.from + start && range.to >= to);
  });
  return left >= 0 && run[left]!.item.number === run[0]!.item.number! + left;
}

const CLOSED = new Set(["FencedCode", "CodeBlock", "HTMLBlock", "CommentBlock"]);

/// `pos` sta dentro le proprietà o un blocco il cui testo non è della nota: lì
/// `1.` è codice o un valore, e un numero cambiato sarebbe un dato cambiato.
function insideClosed(state: EditorState, pos: number): boolean {
  const yaml = frontmatterRange(state.doc);
  if (yaml && pos > 0 && pos < yaml.to) return true;
  for (let node = syntaxTree(state).resolveInner(pos, -1); node.parent; node = node.parent) {
    if (CLOSED.has(node.name) && node.from < pos && pos < node.to) return true;
  }
  return false;
}

const FENCE = /^[\s>]*(`{3,}|~{3,})/;

/// Le righe del testo nuovo che stanno in un recinto arrivato con lui
/// (incollato o spostato): l'albero di prima non lo conosce.
function fencedLines(doc: Text, changes: ChangeSet): ReadonlySet<number> {
  const out = new Set<number>();
  changes.iterChangedRanges((_fa, _ta, fromB, toB) => {
    let open = "";
    for (let line = doc.lineAt(fromB); fromB < toB && line.from < toB; line = doc.line(line.number + 1)) {
      const fence = FENCE.exec(line.text)?.[1] ?? "";
      if (open) out.add(line.number);
      if (!open) open = fence;
      else if (fence.startsWith(open)) open = "";
      if (line.number === doc.lines) break;
    }
  });
  return out;
}

const RENUMBERED = ["delete", "move", "input.drop", "input.paste"];

/// Le modifiche che la rinumerazione aggiunge a `changes`, sul documento nuovo
/// `doc`: nessuna se l'evento non la chiede o gli elenchi non sono intelligenti.
export function renumbering(state: EditorState, changes: ChangeSet, doc: Text, userEvent: string): ChangeSpec[] {
  const is = (event: string) => userEvent === event || userEvent.startsWith(`${event}.`);
  if (!RENUMBERED.some(is) || !state.facet(smartLists)) return [];
  const old = state.doc;
  const lines: { line: number; head?: ListEntry }[] = [];
  changes.iterChangedRanges((fromA, _ta, fromB, toB) => {
    const run = runOf(old, old.lineAt(fromA).number);
    const head = run && ((toB > fromB && is("move")) || goesOn(old, changes, run)) ? run[0]!.item : undefined;
    for (let n = doc.lineAt(fromB).number; n <= doc.lineAt(toB).number; n++) lines.push({ line: n, head });
  });
  if (!lines.length) return [];
  const fenced = fencedLines(doc, changes);
  const back = changes.invertedDesc;
  return renumberChanges(doc, lines, (n) => fenced.has(n) || insideClosed(state, back.mapPos(doc.line(n).from, 1)));
}

/// Dopo una cancellazione o uno spostamento di righe, le voci che seguono si
/// rinumerano nella stessa transazione.
export const renumberLists = EditorState.transactionFilter.of((tr: Transaction) => {
  if (!tr.docChanged) return tr;
  const changes = renumbering(tr.startState, tr.changes, tr.newDoc, tr.annotation(Transaction.userEvent) ?? "");
  return changes.length ? [tr, { changes, sequential: true }] : tr;
});
