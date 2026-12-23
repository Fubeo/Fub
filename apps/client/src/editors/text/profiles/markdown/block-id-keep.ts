// L'indirizzo di un blocco (`^id`) che non si vede resta un indirizzo. Con i
// segni nascosti chi scrive o cancella lì accanto non sa che c'è: una lettera
// dopo di lui (`^idZ`) o la riga dopo tirata su (`^iduno`) lo guastano, e i
// collegamenti al blocco non trovano più niente. Qui, dopo ogni modifica
// fatta a mano:
//
// - quello in coda alla riga resta in coda alla riga del suo testo. Invio in
//   fondo al testo lo lascia lì, perché il blocco è quello che si è finito di
//   scrivere; Invio in mezzo lo lascia alla seconda metà, dov'era scritto;
// - quello su una riga sua (sotto una tabella, un recinto) resta staccato da
//   una riga vuota per parte, e ciò che si scrive accanto diventa il paragrafo
//   dopo. Se il testo si riunisce, un blocco di testo se lo porta in coda;
// - se il suo blocco se ne va tutto, se ne va anche lui. Due righe con un
//   indirizzo ciascuna non si uniscono con un tasto solo: uno dei due
//   andrebbe perso senza che si veda.
//
// Una battuta non si perde mai: si sposta soltanto l'indirizzo.
import { syntaxTree } from "@codemirror/language";
import { type ChangeSpec, EditorSelection, EditorState, type Extension, Prec, Transaction, type TransactionSpec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { hiddenBlockIds } from "./block-id";
import { paragraphAt } from "./hidden-units";

const ID_AT_END = /[ \t]\^[A-Za-z0-9-]+[ \t]*$/;
/// I blocchi che un indirizzo in coda all'ultima riga guasterebbe.
const NO_TAIL = new Set(["Table", "FencedCode", "CodeBlock", "HTMLBlock", "CommentBlock", "HorizontalRule"]);

interface Address {
  readonly from: number;
  readonly to: number;
  /// Il segno `^id`, senza gli spazi.
  readonly sign: string;
  readonly at: number;
  readonly end: number;
  /// Su una riga sua, con la vuota che lo precede.
  readonly lone: boolean;
  /// L'inizio del blocco e la fine dell'ultima sua riga di testo.
  readonly start: number;
  readonly textTo: number;
  /// Il blocco regge l'indirizzo in coda alla riga.
  readonly tail: boolean;
  /// Il blocco non ha più testo: resta solo l'indirizzo.
  readonly empty: boolean;
}

function addresses(state: EditorState, from: number, to: number): Address[] {
  return hiddenBlockIds(state, from, to).map((id) => {
    const text = state.sliceDoc(id.from, id.to);
    const sign = text.trim();
    const at = id.from + text.indexOf("^");
    const line = state.doc.lineAt(at);
    const lone = at === line.from && id.from < line.from;
    const row = lone ? state.doc.lineAt(id.from - 1) : line;
    let start = state.doc.lineAt(paragraphAt(state, row.from).from).from;
    let tail = !/^\s*\$\$/.test(row.text);
    for (let node = syntaxTree(state).resolveInner(row.from + (/\S/.exec(row.text)?.index ?? 0), 1); node.parent; node = node.parent) {
      if (NO_TAIL.has(node.name)) tail = false;
      if (lone && !node.parent.parent) start = Math.min(start, node.from);
    }
    return {
      from: id.from, to: id.to, sign, at, end: at + sign.length, lone, start,
      textTo: lone ? row.to : id.from, tail, empty: !state.sliceDoc(start, lone ? row.to : id.from).trim(),
    };
  });
}

interface Edited { readonly from: number; readonly to: number; readonly insert: string }

function editsOf(tr: Transaction): Edited[] {
  const out: Edited[] = [];
  tr.changes.iterChanges((from, to, _fromB, _toB, insert) => { out.push({ from, to, insert: insert.toString() }); });
  return out;
}

/// Ciò che la modifica deve ancora fare per l'indirizzo, nelle posizioni di
/// dopo; `null` se così non si può fare.
function settle(tr: Transaction, edits: readonly Edited[], id: Address): ChangeSpec[] | null {
  const state = tr.startState;
  const doc = tr.newDoc;
  const line = (n: number) => (n >= 1 && n <= doc.lines ? doc.line(n) : null);
  const cut = edits.find((edit) => edit.from <= id.at && id.end <= edit.to && edit.from < edit.to);
  const wrote = edits.some((edit) => edit.insert !== "");
  if (cut && (id.empty || (cut.from <= id.start && !(wrote && cut.to <= id.to && cut.insert.trim())))) return [];
  const from = tr.changes.mapPos(id.at, 1);
  const to = tr.changes.mapPos(id.end, -1);
  const whole = !cut && doc.sliceString(from, to) === id.sign;
  const home = doc.lineAt(tr.changes.mapPos(id.textTo, -1));
  let away: { from: number; to: number } | null = null;
  if (whole) {
    const own = doc.lineAt(from);
    const rest = doc.sliceString(to, own.to).trim();
    if (id.lone) {
      const before = line(own.number - 1);
      const above = line(own.number - 2);
      if (own.from === from && !rest && before?.text.trim() === "" && above?.text.trim()) {
        const below = line(own.number + 1);
        if (!below?.text.trim()) return [];
        if (wrote || !id.tail) return [{ from: own.to, insert: "\n" }];
      }
    } else {
      // Una riga rimasta senza testo si unisce a un'altra: l'indirizzo non era
      // di quella.
      const joined = id.empty && !wrote && (own.from + doc.sliceString(own.from, from).search(/\S|$/) < from || line(own.number - 1)?.text.trim());
      if (joined) return [{ from: from - (/\s/.test(doc.sliceString(from - 1, from)) ? 1 : 0), to }];
      const loose = from === own.from || /\s/.test(doc.sliceString(from - 1, from));
      if (!rest && loose && own.number === home.number) return [];
    }
    let back = from;
    const floor = id.lone ? home.to : Math.max(own.from, tr.changes.mapPos(id.from, 1));
    while (back > floor && /\s/.test(doc.sliceString(back - 1, back))) back--;
    away = { from: back, to };
  }
  // Una riga regge un indirizzo solo.
  const other = away && away.from < home.to ? doc.sliceString(Math.min(home.to, away.to), home.to) : home.text;
  if (id.tail && ID_AT_END.test(other)) {
    if (wrote) return whole ? [{ from: to, insert: " " }] : [];
    const seen = edits.some((edit) => state.sliceDoc(edit.from, edit.to).replaceAll(id.sign, "").trim());
    return seen ? [] : null;
  }
  const next = line(home.number + 1);
  const insert = id.tail ? ` ${id.sign}` : `\n\n${id.sign}${next?.text.trim() ? "\n" : ""}`;
  return [...(away ? [away] : []), { from: home.to, insert }];
}

const keep = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged || !(tr.isUserEvent("delete") || tr.isUserEvent("input"))) return tr;
  const state = tr.startState;
  const edits = editsOf(tr);
  const near = new Map<number, Address>();
  for (const edit of edits) {
    for (const id of addresses(state, Math.max(0, edit.from - 2), Math.min(state.doc.length, edit.to + 2))) near.set(id.from, id);
  }
  if (!near.size) return tr;
  // Scritto sulla riga di un indirizzo che non si vede: è il paragrafo dopo.
  const only = edits.length === 1 && edits[0]!.from === edits[0]!.to ? edits[0]! : null;
  const under = only && [...near.values()].find((id) => id.lone && id.from <= only.from && only.from <= id.to);
  if (only && under && !(only.from === under.to && /^\s*\n/.test(only.insert))) {
    const text = only.insert.trim() ? `\n\n${only.insert}` : only.insert.includes("\n") ? only.insert : `\n\n${only.insert}`;
    const userEvent = tr.annotation(Transaction.userEvent);
    return {
      changes: { from: under.to, insert: state.toText(text) },
      selection: EditorSelection.cursor(under.to + state.toText(text).length),
      scrollIntoView: tr.scrollIntoView,
      ...(userEvent ? { userEvent } : {}),
    } satisfies TransactionSpec;
  }
  // Canc in fondo al testo porterebbe via l'indirizzo, che il cursore salta
  // intero: toglie invece l'a capo dopo di lui, come se non ci fosse.
  const skipped = edits.length === 1 && tr.isUserEvent("delete.forward") && state.selection.main.empty
    ? [...near.values()].find((id) => !id.lone && id.from === edits[0]!.from && id.to === edits[0]!.to) : null;
  const meant = skipped && skipped.to < state.doc.length
    ? state.update({ changes: { from: skipped.from, to: skipped.to + 1 }, userEvent: "delete.forward", scrollIntoView: true, filter: false }) : tr;
  const more: ChangeSpec[] = [];
  for (const id of near.values()) {
    const changes = settle(meant, meant === tr ? edits : editsOf(meant), id);
    if (!changes) return [];
    more.push(...changes);
  }
  return more.length ? [meant, { changes: more, sequential: true }] : meant;
});

/// Un accento o un IME compone nel posto del cursore: dopo l'indirizzo
/// nascosto comporrebbe dentro di lui. Il cursore passa prima, dove si vede già.
const beforeAddress = Prec.high(EditorView.domEventHandlers({
  keydown(event, view) {
    if (event.key !== "Dead" && event.key !== "Process" && !event.isComposing) return false;
    const { main, ranges } = view.state.selection;
    if (ranges.length > 1 || !main.empty) return false;
    const id = hiddenBlockIds(view.state, main.head, main.head).find((each) => each.to === main.head);
    if (id && view.state.doc.lineAt(id.from).to === id.to && !view.composing) view.dispatch({ selection: { anchor: id.from } });
    return false;
  },
}));

export function keepBlockIds(): Extension {
  return [keep, beforeAddress];
}
