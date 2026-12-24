// L'indirizzo di un blocco (`^id`) che non si vede resta un indirizzo. Con i
// segni nascosti chi scrive o cancella lì accanto non sa che c'è: una lettera
// dopo di lui (`^idZ`) o la riga dopo tirata su (`^iduno`) lo guastano, e i
// collegamenti al blocco non trovano più niente.
//
// Il testo che si scrive, incolla o trascina arriva nella nota com'è: qui si
// spostano o si tolgono soltanto gli indirizzi che erano nascosti prima del
// gesto, seguiti per posizione. Un'eccezione: ciò che si incolla in mezzo a una
// riga perde l'indirizzo in coda alla sua ultima riga, che lì in mezzo non lo è
// più.
//
// La regola è una sola: il gesto si fa **sul testo senza gli indirizzi**, quello
// che si vede, e poi ognuno torna al suo blocco, in fondo al paragrafo dell'ultima
// lettera che ne resta; sotto una tabella o un recinto, su una riga sua. Chi è già
// al suo posto non si tocca. Un blocco preso tutto dalla scelta se ne va col suo
// indirizzo; se lo svuota un tasto e lo si riscrive subito, lo ritrova
// (`emptied`). Un blocco regge un indirizzo solo: un tasto che ne perderebbe uno
// senza che si veda non fa niente, una scelta tiene l'ultimo.
//
// Vale per i gesti di chi scrive. Un comando (`input` e basta) sa che testo
// scrive, e passa com'è.
import { moveLineDown, moveLineUp } from "@codemirror/commands";
import { ensureSyntaxTree } from "@codemirror/language";
import type { Tree } from "@lezer/common";
import { ChangeSet, EditorSelection, EditorState, type Extension, findClusterBreak, Prec, StateEffect, StateField, type Text, Transaction } from "@codemirror/state";
import { type Command, EditorView, keymap } from "@codemirror/view";
import { composingKey } from "../../../../kit/ime";
import { liveReveal } from "../../live-reveal";
import { withLineBreaks } from "../../line-breaks";
import { blockGesture } from "./block-gesture";
import { hiddenBlockIds, opaqueAt } from "./block-id";
import { elementsTouching } from "./format-toggle";
import { markdownGrammar } from "./grammar";
import { paragraphAt } from "./hidden-units";
import { typedInField } from "./math/field-span";
import { ANCHOR_CHAR, ID_AT_END } from "../../../core/section-anchor";

/// L'indirizzo in coda a un testo, con lo spazio o la riga vuota che lo stacca.
const OWN_TAIL = new RegExp(`(?:\\n[ \\t]*\\n|[ \\t])\\^${ANCHOR_CHAR}+[ \\t]*$`, "u");
/// I blocchi che un indirizzo in coda all'ultima riga guasterebbe.
const NO_TAIL = new Set(["Table", "FencedCode", "CodeBlock", "HTMLBlock", "CommentBlock", "HorizontalRule"]);
const NO_TAIL_LINE = /^[ \t]*(?:\$\$|`{3}|~{3})/;
const FENCE = /^[\s>]*(?:`{3}|~{3})/;
/// Una riga di queste non continua il paragrafo sopra: è un altro blocco.
const STARTER = /^(?:#{1,6}(?:\s|$)|[-*+](?:\s|$)|\d{1,9}[.)](?:\s|$)|`{3}|~{3}|\$\$|<|\||(?:=+|-+)\s*$|([-*_])(?:\s*\1){2,}\s*$)/;
const DELIMITER = /^[\s>|:-]*-[\s|:-]*$/;

interface Address {
  /// Il tratto nascosto: con lo spazio, o con la riga vuota, che lo stacca.
  readonly from: number;
  readonly to: number;
  /// Dove finisce il testo del suo blocco: da qui a `to` è tutto indirizzo.
  readonly cut: number;
  readonly sign: string;
  /// Su una riga sua.
  readonly lone: boolean;
  /// L'inizio del blocco.
  readonly start: number;
  /// Il blocco regge l'indirizzo in coda alla riga.
  readonly tail: boolean;
  /// È in fondo al suo blocco, dove il motore lo legge.
  readonly last: boolean;
}

const blank = (text: string): boolean => !/[^\s>]/.test(text);

const depth = (text: string): number => (/^[\s>]*/.exec(text)![0].match(/>/g) ?? []).length;

/// La riga dopo `n` continua lo stesso paragrafo. `typing`: la si sta
/// scrivendo, e finché non c'è una lettera può ancora diventare un elenco, un
/// recinto o un titolo, che l'indirizzo non deve seguire. `cut`: è ciò che un
/// taglio o un incollato hanno riunito, e una riga di tabella rimasta senza
/// trattini è testo.
function continues(doc: Text, n: number, typing = false, cut = false): boolean {
  if (n >= doc.lines) return false;
  const own = doc.line(n).text;
  const next = doc.line(n + 1).text;
  const body = next.replace(/^[\s>]*/, "");
  if (!body || depth(next) > depth(own) || /^[\s>]*#{1,6}\s/.test(own)) return false;
  const loose = cut && body.startsWith("|") && !(n + 2 <= doc.lines && DELIMITER.test(doc.line(n + 2).text));
  if (STARTER.test(body) && !loose) return false;
  // Una tabella senza la barra davanti comincia anche attaccata al testo.
  if (body.includes("|") && inTable(doc, n + 2) && !inTable(doc, n + 1)) return false;
  return !typing || /\p{L}/u.test(body);
}

/// La riga `n` è di una tabella: sotto un'intestazione coi suoi trattini.
function inTable(doc: Text, n: number): boolean {
  for (let at = Math.min(n, doc.lines); at >= 1 && !blank(doc.line(at).text); at--) {
    const { text } = doc.line(at);
    if (DELIMITER.test(text) && text.includes("|")) return at > 1 && !blank(doc.line(at - 1).text);
  }
  return false;
}

/// La riga dove sta l'indirizzo di `n`: di una tabella l'ultima.
function rowOf(doc: Text, n: number): { row: number; table: boolean } {
  if (!inTable(doc, n)) return { row: n, table: false };
  let row = n;
  const body = () => doc.line(row + 1).text.replace(/^[\s>]*/, "");
  while (row < doc.lines && body() && depth(doc.line(row + 1).text) <= depth(doc.line(n).text) && (body().startsWith("|") || !STARTER.test(body()))) row++;
  return { row, table: true };
}

/// Quanto si aspetta il parser, se è rimasto indietro (ms).
const PATIENCE = 20;

/// Gli indirizzi nascosti delle righe che la modifica tocca, e di quelle
/// accanto. `null` se il parser non ci arriva: che cosa è un indirizzo non si sa.
function nearby(state: EditorState, changes: ChangeSet, known: readonly Address[] = []): Address[] | null {
  const near = new Map<number, Address>(known.map((id) => [id.from, id]));
  let lost = false;
  const { doc } = state;
  changes.iterChanges((editFrom, editTo) => {
    const from = Math.max(0, doc.lineAt(editFrom).from - 1);
    const to = Math.min(doc.length, doc.lineAt(editTo).to + 1);
    // E quello del paragrafo dopo, in fondo o su una riga sua: un taglio lo
    // può riunire a un blocco che ne ha già uno.
    const last = Math.max(doc.lineAt(Math.max(to, paragraphAt(state, to).to)).number, rowOf(doc, doc.lineAt(to).number).row);
    const end = doc.line(Math.min(doc.lines, last + 2)).to;
    const look = (tree?: Tree) => [...hiddenBlockIds(state, from, to, tree), ...(end > to ? hiddenBlockIds(state, Math.max(to, doc.line(last).from), end, tree) : [])];
    if (!look().some((id) => !near.has(id.from))) return;
    const tree = ensureSyntaxTree(state, end, PATIENCE);
    if (!tree) lost = true;
    else for (const id of look(tree)) if (!near.has(id.from)) near.set(id.from, address(state, id, tree));
  });
  return lost ? null : [...near.values()].sort((a, b) => a.from - b.from);
}

function address(state: EditorState, id: { from: number; to: number }, tree: Tree): Address {
  const { doc } = state;
  const text = doc.sliceString(id.from, id.to);
  const at = id.from + text.indexOf("^");
  const line = doc.lineAt(at);
  const lone = at === line.from && id.from < line.from;
  const row = lone ? doc.lineAt(id.from - 1) : line;
  let start = doc.lineAt(paragraphAt(state, row.from).from).from;
  let tail = !NO_TAIL_LINE.test(row.text);
  for (let node = tree.resolveInner(row.from + (/\S/.exec(row.text)?.index ?? 0), 1); node.parent; node = node.parent) {
    if (NO_TAIL.has(node.name)) tail = false;
    if ((lone || node.name === "Table") && !node.parent.parent) start = Math.min(start, node.from);
  }
  return { from: id.from, to: id.to, cut: lone ? row.to : id.from, sign: text.trim(), lone, start, tail, last: lone || !continues(doc, line.number) };
}

interface Span { from: number; to: number }

/// Ciò che di `from..to` resta dopo le modifiche, nelle posizioni di dopo.
function survivors(changes: ChangeSet, from: number, to: number): Span[] {
  const out: Span[] = [];
  changes.iterGaps((before, after, length) => {
    const a = Math.max(from, before);
    const b = Math.min(to, before + length);
    if (a < b) out.push({ from: after + a - before, to: after + b - before });
  });
  return out;
}

/// Una modifica, nelle posizioni di prima e dov'è finito ciò che scrive.
interface Edit extends Span { readonly at: number; readonly end: number; readonly insert: string }

function editsOf(changes: ChangeSet): Edit[] {
  const out: Edit[] = [];
  changes.iterChanges((from, to, at, end, insert) => { out.push({ from, to, at, end, insert: insert.toString() }); });
  return out;
}

/// Il blocco che si è svuotato sotto il cursore, e il suo indirizzo: riscritto
/// subito nello stesso posto, lo ritrova. Nel file un indirizzo senza testo non
/// resta, passerebbe al blocco di sopra.
interface Emptied { readonly at: number; readonly sign: string }
const setEmptied = StateEffect.define<Emptied | null>({
  map: (value, changes) => (value ? { ...value, at: changes.mapPos(value.at, -1) } : null),
});
const emptied = StateField.define<Emptied | null>({
  create: () => null,
  update(value, tr) {
    for (const effect of tr.effects) if (effect.is(setEmptied)) return effect.value;
    if (!value) return null;
    const at = tr.changes.mapPos(value.at, -1);
    const line = tr.newDoc.lineAt(at);
    const { main } = tr.newSelection;
    if (!main.empty || main.head < line.from || line.to < main.head) return null;
    if (tr.docChanged && !typing(tr)) return null;
    return { at, sign: value.sign };
  },
});

const typing = (tr: Transaction): boolean => tr.isUserEvent("input.type") || tr.annotation(typedInField) === true;

interface Moved { readonly tr: Transaction; lineOf(id: Address): number }

/// «Alt ↑» e «Alt ↓» accanto agli indirizzi: le righe si scavalcano nel testo
/// senza di loro, e ognuno va con la sua. Se il blocco resta quello, soltanto
/// con le righe in un altro ordine, sta in fondo all'ultima; se una riga passa
/// in mezzo a un altro blocco non le si toglie, che al passo dopo ne riesce.
/// `null` se non c'è dove andare.
function movedLines(tr: Transaction, ids: readonly Address[]): Moved | null {
  const state = tr.startState;
  const strip = state.changes(ids.map((id) => ({ from: id.cut, to: id.to })));
  const run = (doc: Text, selection: EditorSelection, down: boolean): Transaction | null => {
    let out: Transaction | null = null;
    (down ? moveLineDown : moveLineUp)({
      state: EditorState.create({ doc, selection, extensions: [EditorState.lineSeparator.of(state.lineBreak), EditorState.allowMultipleSelections.of(true)] }),
      dispatch: (next) => { out = next; },
    });
    return out;
  };
  // Il verso non lo dice nessuno: è quello che, rifatto, dà la stessa mossa; in
  // mezzo a due righe vuote possono essere tutti e due, e lo dice il cursore.
  const off = (down: boolean) => {
    const again = run(state.doc, state.selection, down);
    if (!again || JSON.stringify(again.changes) !== JSON.stringify(tr.changes)) return Infinity;
    return Math.abs(again.newSelection.ranges[0]!.head - tr.newSelection.ranges[0]!.head);
  };
  const down = off(true) < off(false);
  const plain = strip.apply(state.doc);
  const moved = run(plain, state.selection.map(strip, -1), down);
  if (!moved) return null;
  const { changes, newSelection: { ranges, mainIndex } } = moved;
  // Le righe prima e dopo: un gruppo di righe scelte e quella che scavalca si
  // danno il cambio.
  const before = new Map<number, number>();
  const after = new Map<number, number>();
  const swap = (from: number, to: number) => { after.set(from, to); before.set(to, from); };
  // Gli stessi gruppi di CodeMirror: una scelta che finisce a inizio riga non
  // la prende, e due gruppi attaccati sono uno.
  const groups: { first: number; last: number }[] = [];
  for (const range of state.selection.map(strip, -1).ranges) {
    const first = plain.lineAt(range.from).number;
    const end = plain.lineAt(range.to);
    const last = !range.empty && range.to === end.from ? end.number - 1 : end.number;
    const group = groups[groups.length - 1];
    if (group && group.last + 1 >= first) group.last = Math.max(group.last, last);
    else groups.push({ first, last });
  }
  for (const { first, last } of groups) {
    if (down ? last === plain.lines : first === 1) continue;
    swap(down ? last + 1 : first - 1, down ? first : last);
    for (let n = first; n <= last; n++) swap(n, down ? n + 1 : n - 1);
  }
  const now = changes.apply(plain);
  return {
    tr: state.update({ changes: strip.compose(changes), userEvent: "move.line", scrollIntoView: true, filter: false, selection: EditorSelection.create(ranges, Math.min(mainIndex, ranges.length - 1)) }),
    lineOf(id) {
      const last = plain.lineAt(strip.mapPos(id.cut, -1)).number;
      const first = plain.lineAt(strip.mapPos(id.start, -1)).number;
      let line = after.get(last) ?? last;
      while (id.last && continues(now, line)) {
        const from = before.get(line + 1) ?? line + 1;
        if (from < first || from > last) break;
        line++;
      }
      return line;
    },
  };
}

/// Una posizione del testo senza `pieces` (in ordine), in quello che li ha:
/// prima di un pezzo che comincia proprio lì, o dopo con `past`.
function toMarked(pos: number, pieces: readonly Span[], past = false): number {
  let at = pos;
  for (const piece of pieces) {
    if (past ? piece.from > at : piece.from >= at) break;
    at += piece.to - piece.from;
  }
  return at;
}

/// Un tasto accanto a un indirizzo toglie la lettera che si vede lì, come se lui
/// non ci fosse: CodeMirror toglierebbe il tratto nascosto. `null` se non resta
/// niente da togliere.
function pastAddress(tr: Transaction, ids: readonly Address[]): Transaction | null {
  const state = tr.startState;
  const { doc } = state;
  if (!tr.isUserEvent("delete")) return tr;
  const forward = tr.isUserEvent("delete.forward");
  const { ranges } = state.selection;
  const cuts = editsOf(tr.changes);
  const next = new Map<number, Span>();
  for (const range of ranges) {
    const at = range.empty && ids.find((id) => id.cut <= range.head && range.head <= id.to && cuts.some((cut) => (forward ? range.head < id.to && cut.from <= range.head && range.head < cut.to : id.cut < range.head && cut.from < range.head && range.head <= cut.to)));
    if (!at) continue;
    const edge = forward ? at.to : at.cut;
    if (edge === (forward ? doc.length : 0)) continue;
    const line = doc.lineAt(edge);
    const other = edge === (forward ? line.to : line.from) ? edge + (forward ? 1 : -1) : line.from + findClusterBreak(line.text, edge - line.from, forward);
    next.set(edge, { from: Math.min(edge, other), to: Math.max(edge, other) });
  }
  if (!next.size) return tr;
  // Dentro il tratto nascosto toglie solo una scelta.
  const kept = cuts.filter((cut) => cut.insert || ranges.some((range) => !range.empty && range.from <= cut.from && cut.to <= range.to)
    || !ids.some((id) => id.cut <= cut.from && cut.to <= id.to));
  const edits = [...kept.map(({ from, to, insert }) => ({ from, to, insert: withLineBreaks(state, insert) })), ...next.values()];
  if (!edits.length) return null;
  const userEvent = tr.annotation(Transaction.userEvent);
  return state.update({ changes: edits, effects: tr.effects, scrollIntoView: tr.scrollIntoView, filter: false, ...(userEvent ? { userEvent } : {}) });
}

const PASTED = ["input.paste", "input.drop", "move.drop"];
/// Un a capo coi segni della riga nuova: è tutto ciò che scrive Invio, che
/// CodeMirror chiama `input` come un comando.
const ENTER = /^(?:\n[ \t>]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+(?:\[ \][ \t]+)?)?)+$/;

function byHand(tr: Transaction): boolean {
  if (typing(tr) || ["delete", "move", ...PASTED].some((event) => tr.isUserEvent(event))) return true;
  if (tr.annotation(Transaction.userEvent) !== "input") return false;
  return editsOf(tr.changes).some((edit) => ENTER.test(edit.insert) && tr.startState.selection.ranges.some((range) => range.from === edit.from && range.to <= edit.to));
}

/// Il segno che apre la riga: non è testo del blocco.
const MARKER = /^[\s>]*(?:(?:(?:[-*+]|\d{1,9}[.)])\s+)+(?:\[.\]\s+)?|#{1,6}\s+)?/;

/// Dove finisce, nel testo di dopo, l'ultima lettera che resta del blocco di
/// `id`; se se n'è andato tutto col testo trascinato, l'ultima di là. `null` se
/// non ne resta niente.
function lastLetter(tr: Transaction, id: Address, changes: ChangeSet, edits: readonly Edit[]): number | null {
  const { doc } = tr.startState;
  const body = id.start + MARKER.exec(doc.sliceString(id.start, id.cut))![0].length;
  const letters = (from: number, to: number) => doc.sliceString(from, to).replace(/[\s>]+$/, "").length;
  let last: number | null = null;
  changes.iterGaps((before, after, length) => {
    const from = Math.max(body, before);
    const kept = from < id.cut ? letters(from, Math.min(id.cut, before + length)) : 0;
    if (kept) last = after + from - before + kept;
  });
  if (last !== null || !tr.isUserEvent("move.drop")) return last;
  const take = edits.find((edit) => !edit.insert && edit.from <= body && id.cut <= edit.to);
  const put = take && edits.find((edit) => edit.insert);
  return put ? put.at + body - take.from + letters(body, id.cut) : null;
}

const keep = EditorState.transactionFilter.of((tr) => {
  const state = tr.startState;
  if (!tr.docChanged || state.facet(liveReveal) !== "mai" || tr.annotation(blockGesture) || !byHand(tr)) return tr;
  const waiting = state.field(emptied, false) ?? null;
  const pasted = PASTED.some((event) => tr.isUserEvent(event));
  const moving = tr.isUserEvent("move.line");
  // In un apice il `^` che apre la riga nuova è il suo segno (`format-lines.ts`).
  const inSup = (pos: number) => elementsTouching(state, pos, pos, "sup").some((marks) => marks.openTo <= pos && pos <= marks.closeFrom);
  const own = pasted ? editsOf(tr.changes).filter((edit) => ownTail(edit.insert) && !inSup(edit.from) && !opensCode(state, edit) && !opaqueAt(state, edit.from, ensureSyntaxTree(state, edit.from, PATIENCE) ?? undefined)) : [];
  let ids = nearby(state, tr.changes);
  if (!ids || (!ids.length && (moving || (!waiting && !own.length)))) return tr;
  let moved: Moved | null = null;
  let base: Transaction | null;
  // Il gesto senza gli indirizzi può arrivare più lontano, accanto ad altri.
  for (;;) {
    moved = moving ? movedLines(tr, ids) : null;
    base = moving ? moved?.tr ?? null : pastAddress(tr, ids);
    if (!base) return [];
    const wider = nearby(state, base.changes, ids);
    if (!wider) return tr;
    if (wider.length === ids.length) break;
    ids = wider;
  }
  const { lineBreak } = state;
  const deletes = tr.isUserEvent("delete");
  const carets = state.selection.ranges.every((range) => range.empty);
  const typed = tr.isUserEvent("input") && !pasted && carets;

  // Scritto sulla riga nascosta di un indirizzo, o su quella vuota dopo: è il
  // paragrafo dopo.
  const breaks = moving ? [] : editsOf(base.changes).flatMap((edit) => {
    const id = edit.insert.trim() ? ids!.find((each) => each.lone && each.from <= edit.from && edit.from <= each.to + 1) : undefined;
    if (!id) return [];
    const have = /^\n*/.exec(edit.insert)![0].length + Math.max(0, edit.from - id.to);
    // La riga vuota che ha preso torna sotto, se no si attacca a ciò che segue.
    const near = edit.from > id.to && /^\n[ \t]*[^\s]/.test(base.newDoc.sliceString(edit.end, edit.end + 100));
    return have < 2 ? [{ from: edit.at, insert: lineBreak.repeat(2 - have) }, ...(near ? [{ from: edit.end, insert: lineBreak }] : [])] : [];
  });
  const opened = ChangeSet.of(breaks, base.newDoc.length, lineBreak);
  const changes = base.changes.compose(opened);
  const doc = opened.apply(base.newDoc);
  const edits = editsOf(changes);
  const unseen = ids.map((id) => ({ from: id.cut, to: id.to }));
  // Trascinato soltanto ciò che non si vede, o lasciato dall'altra parte di un
  // indirizzo nascosto: è dov'era.
  const take = tr.isUserEvent("move.drop") ? edits.find((edit) => !edit.insert) : undefined;
  const put = take && edits.find((edit) => edit.insert)?.from;
  if (take && put !== undefined && ids.some((id) => (take.from < id.to && id.cut < take.to && !shows(state.doc, take, unseen))
    || [put, put <= take.from ? take.from : take.to].every((pos) => id.cut <= pos && pos <= id.to))) return [];

  // L'indirizzo in coda a ciò che si incolla se ne va se dopo, sulla riga, viene
  // altro.
  const tails = own.map((edit) => {
    const to = changes.mapPos(edit.to, 1);
    return { from: to - ownTail(edit.insert), to };
  });
  const left = ids.map((id) => ({ id, pieces: survivors(changes, id.cut, id.to) }));
  const remains = left.flatMap((each) => each.pieces);
  const followed = tails.filter((tail) => shows(doc, { from: tail.to, to: doc.lineAt(tail.to).to }, remains));
  const wrote = edits.map((edit) => (followed.some((tail) => edit.at <= tail.from && tail.to <= edit.end) ? edit.insert.slice(0, -ownTail(edit.insert)) : edit.insert));
  // Quello incollato su una riga sua chiude il suo blocco: resta a vista.
  const hidden = [...remains, ...tails.filter((tail) => followed.includes(tail) || doc.lineAt(tail.from).to >= tail.to)].sort((a, b) => a.from - b.from);
  const bare = ChangeSet.of(hidden, doc.length, lineBreak).apply(doc);
  const toBare = (pos: number) => pos - hidden.reduce((sum, span) => sum + Math.max(0, Math.min(pos, span.to) - span.from), 0);

  const ops: { from: number; to?: number; insert?: string }[] = [...followed];
  const rests: Span[] = [];
  const taken = new Map<number, Address>();
  const gone: Address[] = [];
  // Un blocco regge un indirizzo solo, l'ultimo.
  for (const { id, pieces } of left.reverse()) {
    const whole = pieces.length === 1 && pieces[0]!.to - pieces[0]!.from === id.to - id.cut;
    // Una copia di lui appena scritta: è quella che vale.
    const copied = !whole && wrote.some((insert) => new RegExp(`(?:^|[ \\t])\\${id.sign}[ \\t]*$`, "m").test(insert));
    const at = copied ? null : moved ? moved.lineOf(id) : lineOf(id);
    if (at === null) {
      // Non aveva testo neanche prima: non è di questo gesto.
      if (whole && !copied && blank(state.doc.sliceString(id.start, id.cut).replace(MARKER, ""))) continue;
      ops.push(...pieces);
      if (!copied) gone.push(id);
      continue;
    }
    let line = closedAt(id, at);
    if (!moved && id.last && !FENCE.test(bare.line(line).text) && !(id.lone && typed) && !tr.isUserEvent("input.type.compose")) while (continues(bare, line, typed, !typed)) line++;
    if (busy(line)) {
      // Una battuta non ne perde nessuno, e chi era già in due nello stesso
      // blocco resta dov'è.
      if (whole && typed) continue;
      if (whole && taken.get(rowOf(bare, line).row)?.start === id.start && toBare(pieces[0]!.from) === bare.line(at).to) continue;
      if (moving || (deletes && (carets || !edits.some((edit) => shows(state.doc, edit, unseen))))) return [];
      if (line === at || busy(at)) { ops.push(...pieces); continue; }
      line = at;
    }
    place(id, pieces, whole, line);
  }
  // Quello in coda a ciò che si è incollato cede il posto a chi lo aveva già.
  for (const tail of tails) if (!followed.includes(tail) && taken.has(rowOf(bare, bare.lineAt(toBare(tail.from)).number).row)) ops.push(tail);

  /// La riga del testo senza indirizzi dove finisce il blocco di `id`.
  function lineOf(id: Address): number | null {
    const letter = lastLetter(tr, id, changes, edits);
    if (letter !== null) return bare.lineAt(toBare(letter)).number;
    // Riscritto da capo un blocco solo, è ancora lui.
    const over = edits.find((edit) => edit.insert.trim() && edit.from < id.to && id.cut <= edit.to);
    if (!over) return null;
    const row = bare.lineAt(toBare(over.at + over.insert.trimEnd().length));
    const alone = !over.insert.includes("\n") && blank(state.doc.sliceString(over.from, Math.max(over.from, id.start)))
      && blank(bare.sliceString(row.from, toBare(over.at)).replace(MARKER, ""));
    return alone ? row.number : null;
  }

  /// Il recinto di `id` che ciò che si incolla richiude: finisce lì.
  function closedAt(id: Address, n: number): number {
    const sign = NO_TAIL_LINE.exec(state.doc.lineAt(id.start).text)?.[0].trim();
    const over = sign && edits.find((edit) => edit.insert.includes("\n") && id.start < edit.from && edit.from <= id.cut && id.cut <= edit.to);
    if (!over) return n;
    const end = bare.lineAt(toBare(over.end)).number;
    for (let row = n + 1; row <= end; row++) if (bare.line(row).text.trim().startsWith(sign)) return row;
    return n;
  }

  /// La riga ne regge già uno: di un altro blocco, o in ciò che si è incollato.
  /// Un `^x` che era lì, o che si sta scrivendo, è testo.
  function busy(n: number): boolean {
    const row = bare.line(rowOf(bare, n).row);
    if (taken.has(row.number)) return true;
    const own = pasted ? ID_AT_END.exec(row.text) : null;
    const at = own && toMarked(row.from + own.index, hidden, true);
    return at !== null && edits.some((edit) => edit.at <= at && at < edit.end);
  }

  function place(id: Address, pieces: readonly Span[], whole: boolean, n: number): void {
    const { row: last, table } = rowOf(bare, n);
    const row = bare.line(last);
    taken.set(row.number, id);
    const alone = row.number === bare.lines || blank(bare.line(row.number + 1).text);
    const at = whole ? toBare(pieces[0]!.from) : -1;
    // In fondo al paragrafo, ma da solo sulla riga: ci stava già.
    const under = !id.lone && row.number < bare.lines && at === bare.line(row.number + 1).from && state.doc.lineAt(id.from).from === id.from;
    const there = at === row.to || under;
    const lone = !id.tail || table || NO_TAIL_LINE.test(row.text) || (id.lone && (typed || (alone && (there || moving))));
    if (there && lone === id.lone) {
      rests.push(pieces[0]!);
      if (lone && !alone) ops.push({ from: pieces[0]!.to, insert: lineBreak });
      return;
    }
    ops.push(...pieces, { from: toMarked(row.to, hidden, lone), insert: withLineBreaks(state, lone ? `\n\n${id.sign}${alone ? "" : "\n"}` : ` ${id.sign}`) });
  }

  const effects: StateEffect<Emptied | null>[] = [];
  // Il blocco svuotato da un tasto aspetta di essere riscritto.
  const head = opened.mapPos(base.newSelection.main.head);
  if (gone.length === 1 && !tr.isUserEvent("delete.cut") && !edits.some((edit) => edit.insert) && blank(bare.lineAt(toBare(head)).text.replace(MARKER, ""))) {
    effects.push(setEmptied.of({ at: head, sign: gone[0]!.sign }));
  } else if (waiting && typing(tr)) {
    const row = bare.lineAt(toBare(changes.mapPos(waiting.at, -1)));
    if (/[\p{L}\p{N}]/u.test(row.text) && !NO_TAIL_LINE.test(row.text) && !ID_AT_END.test(row.text) && !taken.has(row.number)) {
      ops.push({ from: toMarked(row.to, hidden), insert: ` ${waiting.sign}` });
      effects.push(setEmptied.of(null));
    }
  }

  if (base === tr && !breaks.length && !ops.length && !effects.length) return tr;
  const fix = ChangeSet.of(ops, doc.length, lineBreak);
  // Un tasto che non ha tolto niente lascia il cursore dov'è.
  if (deletes && carets && fix.apply(doc).eq(state.doc)) return [];
  // Il cursore sta prima dell'indirizzo, dove si vede.
  const shown = (pos: number) => { const at = opened.mapPos(pos, -1); return fix.mapPos(rests.find((span) => span.from < at && at <= span.to)?.from ?? at, -1); };
  const { ranges, mainIndex } = base.newSelection;
  const selection = EditorSelection.create(ranges.map((range) => (range.empty ? EditorSelection.cursor(shown(range.head)) : range.map(opened.compose(fix), -1))), mainIndex);
  // Gli effetti vanno per ultimi, da soli: accanto a delle modifiche CodeMirror
  // ne misura i posti sulla nota di prima, che può essere più corta.
  return [base, { changes: opened.compose(fix), selection, sequential: true }, { effects: effects.map((effect) => effect.map(fix)!), sequential: true }];
});

/// Quanto è lungo l'indirizzo in coda a un testo che si incolla, con lo spazio o
/// la riga vuota che lo stacca. Un testo che è soltanto quello resta com'è.
function ownTail(insert: string): number {
  const found = OWN_TAIL.exec(insert);
  return found && insert.slice(0, found.index).trim() ? found[0].length : 0;
}

/// La coda di ciò che si incolla è codice o una formula, che lui stesso apre e
/// il testo dopo chiude: `$$⏎x ^2` davanti a `+1⏎$$`.
function opensCode(state: EditorState, edit: Edit): boolean {
  const text = edit.insert + state.doc.sliceString(edit.to, paragraphAt(state, edit.to).to);
  return opaqueAt(EditorState.create({ doc: text }), edit.insert.lastIndexOf("^"), markdownGrammar.parser.parse(text));
}

/// Fra `from` e `to` c'è del testo che si vede: `hidden` è in ordine.
function shows(doc: Text, { from, to }: Span, hidden: readonly Span[]): boolean {
  let text = "";
  let at = from;
  for (const span of hidden) {
    if (span.to <= at || to <= span.from) continue;
    if (span.from > at) text += doc.sliceString(at, span.from);
    at = span.to;
  }
  if (at < to) text += doc.sliceString(at, to);
  return text.trim() !== "";
}

/// Un accento o un IME compone nel posto del cursore: dopo l'indirizzo
/// nascosto comporrebbe dentro di lui. Il cursore passa prima, dove si vede già.
const beforeAddress = Prec.high(EditorView.domEventHandlers({
  keydown(event, view) {
    if (event.key !== "Dead" && event.key !== "Process" && !composingKey(event)) return false;
    const { main, ranges } = view.state.selection;
    if (ranges.length > 1 || !main.empty) return false;
    const id = hiddenBlockIds(view.state, main.head, main.head).find((each) => each.to === main.head);
    if (id && view.state.doc.lineAt(id.from).to === id.to && !view.composing) view.dispatch({ selection: { anchor: id.from } });
    return false;
  },
}));

/// Backspace e Canc partono dal testo che si vede: da dentro l'indirizzo il
/// cursore passa al suo bordo, e chi salta i segni nascosti (la fine di un
/// recinto) lo trova dove se lo aspetta.
const stepOut = (forward: boolean): Command => (view) => {
  const { state } = view;
  if (state.facet(liveReveal) !== "mai") return false;
  const next = state.selection.ranges.map((range) => {
    if (!range.empty) return range;
    const tree = ensureSyntaxTree(state, state.doc.lineAt(range.head).to, PATIENCE);
    const id = tree && hiddenBlockIds(state, range.head, range.head, tree).map((found) => address(state, found, tree)).find((found) => (forward ? found.cut < range.head && range.head < found.to : found.cut < range.head && range.head <= found.to));
    return id ? EditorSelection.cursor(forward ? id.to : id.cut) : range;
  });
  const selection = EditorSelection.create(next, state.selection.mainIndex);
  if (!selection.eq(state.selection)) view.dispatch({ selection });
  return false;
};

export function keepBlockIds(): Extension {
  return [emptied, keep, beforeAddress, Prec.highest(keymap.of(["", "Shift-", "Mod-", "Alt-"].flatMap((held) => [{ key: `${held}Backspace`, run: stepOut(false) }, { key: `${held}Delete`, run: stepOut(true) }])))];
}
