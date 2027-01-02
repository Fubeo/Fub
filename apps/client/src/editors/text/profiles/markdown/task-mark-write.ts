// La scrittura di un segno con la sua data nel testo di un compito: la
// scadenza `📅` (`task-due-write.ts`) e il promemoria `⏰` (`task-reminder.ts`)
// cambiano al loro posto con la stessa regola.
import type { EditorState, TransactionSpec } from "@codemirror/state";
import type { InlineElement, Projection } from "./task-due";

/// Dove sta un segno nel sorgente, per chi lo riscrive o lo toglie.
export interface MarkPlace {
  /// Il segno, la data e ciò che sta in mezzo, con gli elementi che portano
  /// soltanto quella data; `null` se ne taglierebbe uno a metà.
  readonly whole: { readonly from: number; readonly to: number } | null;
  /// La data dopo il segno, se è scritta di seguito.
  readonly value: { readonly from: number; readonly to: number } | null;
  /// Il segno da solo.
  readonly mark: { readonly from: number; readonly to: number };
}

/// Il posto del tratto `[from, to)` di `projection`, che comincia con `mark`.
export function markPlace(projection: Projection, from: number, to: number, mark: string): MarkPlace {
  const { text, at, elements = [] } = projection;
  let start = from + mark.length;
  while (start < to && (text[start] === " " || text[start] === "\t")) start++;
  const spanOf = (a: number, b: number) => ({ from: at[a]!, to: at[b - 1]! + 1 });
  const value = start < to ? spanOf(start, to) : null;
  return {
    whole: grown(projection, from, to, elements),
    value: value && value.to - value.from === to - start ? value : null,
    mark: spanOf(from, from + mark.length),
  };
}

function grown({ text, at }: Projection, from: number, to: number, elements: readonly InlineElement[]): MarkPlace["whole"] {
  let start = at[from]!, end = at[to - 1]! + 1;
  // Ciò che un elemento mostra è soltanto la data?
  const only = (element: InlineElement) => at.every((pos, index) =>
    pos < element.from || pos >= element.to || (from <= index && index < to) || /\s/.test(text[index]!));
  for (let moved = true; moved;) {
    moved = false;
    for (const element of elements) {
      if (element.to <= start || end <= element.from) continue;
      if (start <= element.from && element.to <= end) {
        if (element.keeps) return null;
        continue;
      }
      const around = element.from <= start && end <= element.to;
      if (element.keeps || !only(element)) {
        if (around) continue;
        return null;
      }
      start = Math.min(start, element.from);
      end = Math.max(end, element.to);
      moved = true;
    }
  }
  return { from: start, to: end };
}

/// Scrive `mark value` al posto del segno che c'è (`current`), o in fondo al
/// testo del compito, che finisce in `textEnd`: lì è l'ultimo segno, quello
/// che conta. `null` lo toglie, con lo spazio che lo precedeva. Ciò che sta
/// attorno resta: una data dentro un link o un codice cambia lì dentro, e un
/// link che porta altrove non se ne va con la data. Un passo d'annullamento.
export function writeMark(
  state: EditorState,
  textEnd: number,
  current: MarkPlace | null,
  mark: string,
  value: string | null,
): TransactionSpec | null {
  const drop = (range: { from: number; to: number }) => {
    const before = state.doc.sliceString(Math.max(0, range.from - 1), range.from);
    return { from: before === " " || before === "\t" ? range.from - 1 : range.from, to: range.to, insert: "" };
  };
  if (value === null) {
    return current ? { changes: drop(current.whole ?? current.mark), userEvent: "input" } : null;
  }
  const { whole, value: old } = current ?? { whole: null, value: null };
  if (old) return { changes: { from: old.from, to: old.to, insert: value }, userEvent: "input" };
  if (whole) return { changes: { from: whole.from, to: whole.to, insert: `${mark} ${value}` }, userEvent: "input" };
  const line = state.doc.lineAt(textEnd);
  const end = line.from + state.doc.sliceString(line.from, textEnd).trimEnd().length;
  const added = { from: end, to: textEnd, insert: ` ${mark} ${value}` };
  return { changes: current ? [drop(current.mark), added] : added, userEvent: "input" };
}
