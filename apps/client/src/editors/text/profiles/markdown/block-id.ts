// Gli id di blocco in Live: un `^id` è l'indirizzo con cui altre note
// puntano a un blocco, non testo da leggere. Con la politica `mai` non si
// vede — quello in coda alla riga e quello su una riga sua, con la riga
// vuota che lo precede —; con `elemento` e `riga` resta, in grigio. Il
// frontmatter, il codice, le formule e l'HTML non ne hanno.
//
// Quello che si sta scrivendo è ancora testo: ` ^2` può diventare ` ^25`, o non
// essere un indirizzo. Resta a vista finché il cursore non lascia la riga.
import { syntaxTree } from "@codemirror/language";
import { ChangeSet, EditorSelection, type EditorState, type Extension, type Line, type Range, StateField, type Transaction } from "@codemirror/state";
import type { Tree } from "@lezer/common";
import { Decoration, type DecorationSet, EditorView } from "@codemirror/view";
import { liveReveal } from "../../live-reveal";
import { belowTitle } from "./blocks/header-guard";
import { frontmatterRange } from "./render";
import { containerMath, isMathContainer } from "./render-inline";
import { ANCHOR_CHAR, LONE_ID_LINE } from "../../../core/section-anchor";

const AT_END = new RegExp(`[ \\t]\\^${ANCHOR_CHAR}+[ \\t]*$`, "u");
const SKIP = new Set(["FencedCode", "CodeBlock", "InlineCode", "HTMLBlock", "CommentBlock", "HTMLTag", "Comment"]);

const hiddenSign = Decoration.replace({});
const faint = Decoration.mark({ class: "cm-fub-block-id" });

interface Span { readonly from: number; readonly to: number }

/// Un `^id` in `pos` non è un indirizzo: è codice, una formula, dell'HTML o una
/// proprietà.
export function opaqueAt(state: EditorState, pos: number, tree: Tree = syntaxTree(state)): boolean {
  return pos < yamlEnd(state) || inOpaque(state, pos, tree);
}

const yamlEnd = (state: EditorState): number => frontmatterRange(state.doc)?.to ?? 0;

function inOpaque(state: EditorState, pos: number, tree: Tree): boolean {
  for (let node = tree.resolveInner(pos, 1); ; node = node.parent) {
    if (SKIP.has(node.name)) return true;
    if (isMathContainer(node.name) && containerMath(state.doc.sliceString(node.from, node.to), node).formulas.some((math) => math.from < pos && pos < math.to)) return true;
    if (!node.parent) return false;
  }
}

/// Una riga che può portare un id, a guardare soltanto il suo testo.
function candidate(text: string): boolean {
  return text.includes("^") && (LONE_ID_LINE.test(text) || AT_END.test(text));
}

/// Gli inizi delle righe candidate fra `from` e `to`, comprese.
function scan(state: EditorState, from: number, to: number): number[] {
  const out: number[] = [];
  const last = state.doc.lineAt(to).number;
  for (let n = state.doc.lineAt(from).number; n <= last; n++) {
    const line = state.doc.line(n);
    if (candidate(line.text)) out.push(line.from);
  }
  return out;
}

/// Il paragrafo che comincia con `line` ha altre righe.
function continues(state: EditorState, line: Line): boolean {
  if (line.number === state.doc.lines || !state.doc.line(line.number + 1).text.trim()) return false;
  const node = syntaxTree(state).topNode.childAfter(line.from);
  return node?.name === "Paragraph" && node.from <= line.from && node.to > line.to;
}

/// L'indirizzo della riga `n`: con lo spazio che lo stacca dal testo, o con la
/// riga vuota sopra. `null` se non ne ha uno.
function idOn(state: EditorState, n: number, yaml: number): (Span & { readonly at: number; readonly lone: boolean }) | null {
  const { doc } = state;
  const line = doc.line(n);
  if (line.from < yaml || !candidate(line.text)) return null;
  const at = line.from + line.text.lastIndexOf("^");
  // Sotto un altro indirizzo non c'è un blocco: è testo. E lo è la prima riga di
  // un paragrafo che continua.
  if (LONE_ID_LINE.test(line.text) && n > 2 && !continues(state, line) && !doc.line(n - 1).text.trim() && doc.line(n - 2).text.trim() && !LONE_ID_LINE.test(doc.line(n - 2).text)) {
    return inOpaque(state, at, syntaxTree(state)) ? null : { from: doc.line(n - 1).from, to: line.to, at, lone: true };
  }
  return AT_END.test(line.text) && !inOpaque(state, at, syntaxTree(state)) ? { from: at - 1, to: line.to, at, lone: false } : null;
}

interface BlockIds {
  /// Gli inizi delle righe che, dal testo, possono portare un id: una battuta
  /// riguarda soltanto le righe che tocca, e il resto si sposta.
  readonly lines: readonly number[];
  /// Quelli che si stanno scrivendo, dal loro `^`.
  readonly writing: readonly Span[];
  /// Gli id che non si vedono, e quelli in grigio.
  readonly hidden: DecorationSet;
  readonly shown: DecorationSet;
}

function decorate(state: EditorState, lines: readonly number[], writing: readonly Span[]): BlockIds {
  const hide = state.facet(liveReveal) === "mai";
  const yaml = lines.length ? yamlEnd(state) : 0;
  const hidden: Range<Decoration>[] = [];
  const shown: Range<Decoration>[] = [];
  for (const start of lines) {
    const id = idOn(state, state.doc.lineAt(start).number, yaml);
    if (!id) continue;
    if (!hide || writing.some((span) => span.from <= id.to && id.at <= span.to)) shown.push(faint.range(id.at, id.to));
    // La riga vuota e quella dell'id vanno via insieme: il blocco sopra
    // resta attaccato al suo indirizzo, senza un vuoto in più.
    else hidden.push((id.lone ? Decoration.replace({ block: true }) : hiddenSign).range(id.from, id.to));
  }
  return { lines, writing, hidden: Decoration.set(hidden, true), shown: Decoration.set(shown, true) };
}

/// Gli indirizzi che si stanno scrivendo dopo `tr`: quelli di prima, e quello
/// che una battuta ha fatto nascere sotto il cursore.
function writingAfter(value: BlockIds, tr: Transaction): readonly Span[] {
  const typed = tr.docChanged && (tr.isUserEvent("input.type") || tr.isUserEvent("delete"));
  if ((!typed && !value.writing.length) || tr.state.facet(liveReveal) !== "mai") return value.writing.length ? [] : value.writing;
  const before = value.writing.map((span) => ({ from: tr.changes.mapPos(span.from, -1), to: tr.changes.mapPos(span.to, 1) }));
  const out: Span[] = [];
  for (const { head } of tr.state.selection.ranges) {
    const line = tr.state.doc.lineAt(head);
    const id = candidate(line.text) ? idOn(tr.state, line.number, yamlEnd(tr.state)) : null;
    if (!id || out.some((span) => span.from === id.at)) continue;
    const kept = before.some((span) => span.from <= line.to && line.from <= span.to);
    if (kept || (typed && id.at <= head && !wasHidden(value.hidden, tr, id))) out.push({ from: id.at, to: id.to });
  }
  return out;
}

function wasHidden(hidden: DecorationSet, tr: Transaction, id: Span): boolean {
  const old = tr.changes.invertedDesc;
  let found = false;
  hidden.between(old.mapPos(id.from, -1), old.mapPos(id.to, 1), (from, to) => {
    if (tr.changes.mapPos(from, 1) < id.to && id.from < tr.changes.mapPos(to, -1)) found = true;
  });
  return found;
}

function create(state: EditorState): BlockIds {
  return decorate(state, scan(state, 0, state.doc.length), []);
}

/// Il campo e non un plugin: le righe dell'id tolte sono decorazioni di
/// blocco, che soltanto lo stato può dare.
const blockIdField = StateField.define<BlockIds>({
  create,
  update(value, tr) {
    const tree = syntaxTree(tr.state) !== syntaxTree(tr.startState);
    const policy = tr.state.facet(liveReveal) !== tr.startState.facet(liveReveal);
    const writing = writingAfter(value, tr);
    if (!tr.docChanged) {
      const same = writing.length === value.writing.length;
      return tree || policy || !same ? decorate(tr.state, value.lines, writing) : value;
    }
    // Le righe toccate, più due prima e dopo: la riga vuota e il blocco sopra
    // decidono se un `^id` su una riga sua è un id.
    const doc = tr.state.doc;
    const touched: { from: number; to: number }[] = [];
    tr.changes.iterChangedRanges((_fromA, _toA, fromB, toB) => {
      const first = Math.max(1, doc.lineAt(fromB).number - 2);
      const last = Math.min(doc.lines, doc.lineAt(toB).number + 2);
      touched.push({ from: doc.line(first).from, to: doc.line(last).to });
    });
    const inside = (pos: number) => touched.some((range) => pos >= range.from && pos <= range.to);
    const kept = value.lines.map((pos) => tr.changes.mapPos(pos, 1)).filter((pos) => !inside(pos) && doc.lineAt(pos).from === pos);
    const found = touched.flatMap((range) => scan(tr.state, range.from, range.to));
    return decorate(tr.state, [...new Set([...kept, ...found])].sort((a, b) => a - b), writing);
  },
  // Un id tolto il cursore lo salta intero.
  provide: (field) => [
    EditorView.decorations.from(field, (value) => value.hidden),
    EditorView.decorations.from(field, (value) => value.shown),
    EditorView.atomicRanges.of((view) => view.state.field(field).hidden),
  ],
});

export const blockIdMarks: Extension = blockIdField;

/// Gli id che adesso non si vedono fra `from` e `to`, con lo spazio che li
/// stacca dal testo: senza, l'indirizzo diventerebbe testo. `tree`: l'albero
/// da credere, se quello della vista può essere rimasto indietro.
export function hiddenBlockIds(state: EditorState, from: number, to: number, tree?: Tree): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  state.field(blockIdField, false)?.hidden.between(from, to, (start, end) => {
    if (!tree || !opaqueAt(state, start + state.doc.sliceString(start, end).indexOf("^"), tree)) out.push({ from: start, to: end });
  });
  return out;
}

/// I segni nascosti `hidden` con gli id che non si vedono, per chi cancella
/// accanto a un cursore.
export function withBlockIds(state: EditorState, hidden: DecorationSet | undefined): DecorationSet | null {
  let out = hidden;
  for (const { head } of out ? state.selection.ranges : []) {
    for (const id of hiddenBlockIds(state, head, head)) {
      out = out!.update({ filterFrom: id.from, filterTo: id.to, filter: (from, to) => from < id.from || id.to < to, add: [hiddenSign.range(id.from, id.to)] });
    }
  }
  return out ?? null;
}

/// Dove finisce il testo di una riga, prima dell'indirizzo del suo blocco.
export function textEnd(line: Line): number {
  return line.from + (AT_END.exec(line.text)?.index ?? line.length);
}

/// La riga è l'indirizzo del blocco sopra: un comando di riga la salta.
export const isAddressLine = (text: string): boolean => LONE_ID_LINE.test(text);

/// Il testo di `from..to` per farne una copia: senza gli indirizzi, che restano
/// ai blocchi copiati. `place` porta una posizione di lì nella copia.
export function copyWithoutIds(state: EditorState, from: number, to: number): { text: string; place(pos: number): number } {
  const { doc } = state;
  const yaml = yamlEnd(state);
  const ids = scan(state, from, to).flatMap((start) => idOn(state, doc.lineAt(start).number, yaml) ?? [])
    .map((id) => ({ from: Math.max(from, id.lone ? id.from - 1 : id.from), to: id.to })).filter((id) => id.to <= to);
  const cut = ChangeSet.of(ids, doc.length);
  const place = (pos: number) => cut.mapPos(pos, -1) - cut.mapPos(from, -1);
  return { text: cut.apply(doc).sliceString(cut.mapPos(from, -1), cut.mapPos(to, 1)), place };
}

interface Target { readonly state: EditorState; dispatch(tr: Transaction): void }

/// `command` col cursore, o i capi della scelta, prima degli indirizzi che non
/// si vedono: chi scrive lì accanto non sa che ci sono, e i segni di un formato
/// messi dopo di loro li guasterebbero. Sulla riga nascosta di un indirizzo, dopo
/// di lui, si scrive il paragrafo dopo, come con una battuta.
export function besideAddress<T extends Target>(command: (target: T) => boolean): (target: T) => boolean {
  return (target) => {
    const { state } = target;
    const after = (pos: number) => hiddenBlockIds(state, pos, pos).find((id) => id.from < pos && pos <= id.to);
    const before = (id: Span) => (state.doc.lineAt(id.from).from === id.from ? Math.max(0, id.from - 1) : id.from);
    const { main } = state.selection;
    const alone = main.empty && state.selection.ranges.length === 1 ? after(main.head) : undefined;
    const below = belowTitle(state)
      ?? (alone && before(alone) < alone.from
        ? { changes: { from: alone.to, insert: state.lineBreak.repeat(2) }, selection: { anchor: alone.to + 2 }, userEvent: "input" }
        : null);
    if (below?.changes) {
      let next: Transaction | null = null;
      command({ ...target, state: state.update({ ...below, filter: false }).state, dispatch: (tr: Transaction) => { next = tr; } });
      const { changes, newSelection: selection, effects } = (next ?? {}) as Partial<Transaction>;
      if (!changes) return false;
      target.dispatch(state.update(below, { changes, selection, effects, sequential: true, scrollIntoView: true }));
      return true;
    }
    const ranges = state.selection.ranges.map((range) => {
      const first = after(range.from);
      const last = range.empty ? first : after(range.to);
      if (!first && !last) return range;
      const to = last ? before(last) : range.to;
      const from = !first ? range.from : range.empty ? to : Math.min(to, first.to + /^\s*/.exec(state.doc.sliceString(first.to, range.to))![0].length);
      return range.anchor <= range.head ? EditorSelection.range(from, Math.max(from, to)) : EditorSelection.range(Math.max(from, to), from);
    });
    const selection = EditorSelection.create(ranges, state.selection.mainIndex);
    if (!below && selection.eq(state.selection)) return command(target);
    const moved = state.update(below ?? { selection });
    target.dispatch(moved);
    // Una vista è già avanti; chi raccoglie la transazione parte da qui.
    return command(target.state === state ? { ...target, state: moved.state, dispatch: (tr: Transaction) => target.dispatch(tr) } : target);
  };
}
