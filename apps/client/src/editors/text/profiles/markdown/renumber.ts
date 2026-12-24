// La rinumerazione degli elenchi (D4). Invio la fa già (`smartListEnter`);
// qui la fanno una cancellazione e uno spostamento di righe: dopo, le voci
// numerate sorelle che seguono riprendono la sequenza dal numero d'inizio
// della tratta, nella stessa transazione, e cambiano soltanto le cifre che
// cambiano. Il delimitatore (`.` o `)`) resta quello di ogni voce.
import { EditorState, type ChangeSpec, type Text, type Transaction } from "@codemirror/state";
import { listItem, type ListEntry } from "../../../../rules/syntax";
import { smartLists } from "../../smart-lists";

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
export function renumberChanges(doc: Text, lines: Iterable<{ line: number; head?: ListEntry }>): ChangeSpec[] {
  const out: ChangeSpec[] = [];
  const done = new Set<number>();
  const used = new Set<ListEntry>();
  for (const { line: n, head } of lines) {
    for (const m of [n, n + 1]) {
      if (m < 1 || m > doc.lines || done.has(m)) continue;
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
function goesOn(tr: Transaction, run: readonly { line: number; item: ListEntry }[]): boolean {
  const gone: { from: number; to: number }[] = [];
  tr.changes.iterChangedRanges((from, to) => gone.push({ from, to }));
  const left = run.findIndex(({ line, item }) => {
    const row = tr.startState.doc.line(line);
    const start = item.quote.length + item.indent.length;
    const to = row.from + row.text.indexOf(item.bullet, start) + 1;
    return !gone.some((range) => range.from <= row.from + start && range.to >= to);
  });
  return left >= 0 && run[left]!.item.number === run[0]!.item.number! + left;
}

const RENUMBERED = ["delete", "move", "input.drop", "input.paste"];

/// Dopo una cancellazione o uno spostamento di righe, le voci che seguono si
/// rinumerano nella stessa transazione.
export const renumberLists = EditorState.transactionFilter.of((tr: Transaction) => {
  if (!tr.docChanged || !RENUMBERED.some((event) => tr.isUserEvent(event)) || !tr.startState.facet(smartLists)) return tr;
  const doc = tr.newDoc;
  const old = tr.startState.doc;
  const lines: { line: number; head?: ListEntry }[] = [];
  tr.changes.iterChangedRanges((fromA, _ta, fromB, toB) => {
    const run = runOf(old, old.lineAt(fromA).number);
    const head = run && ((toB > fromB && tr.isUserEvent("move")) || goesOn(tr, run)) ? run[0]!.item : undefined;
    for (let n = doc.lineAt(fromB).number; n <= doc.lineAt(toB).number; n++) lines.push({ line: n, head });
  });
  const changes = renumberChanges(doc, lines);
  return changes.length ? [tr, { changes, sequential: true }] : tr;
});
