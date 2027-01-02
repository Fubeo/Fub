// Una cancellazione che taglia un elemento a metà, in Live. Scelto
// `x</u> be` in `<u>2x</u> beta`, togliere tutto lascerebbe `<u>2ta`, e il
// tag senza compagno resterebbe a vista. Come in Word, se ne va il testo e
// il formato resta attorno a ciò che ne avanza:
//
// - i segni di un elemento che la cancellazione prende solo in parte restano;
// - un elemento preso tutto se ne va coi suoi segni;
// - un elemento a cui non resta testo perde anche i segni, che vuoti
//   resterebbero a vista (`****`).
//
// Conta che cosa si vede nel momento del tasto, non la preferenza: un segno a
// vista è testo, e chi lo taglia lo vede; uno nascosto resta. Coi segni al
// cursore è nascosto ogni elemento che il cursore non tocca, e una cancellazione
// a parola o a riga ci arriva lo stesso: `[il sito](http://…) |ora`. Con `mai`
// lo sono tutti.
//
// Tocca soltanto le cancellazioni e le scritture sopra una selezione che
// prendono anche del testo: chi toglie soltanto segni (la guida, le due fermate
// al bordo) sa già che cosa fa.
import { ChangeSet, EditorSelection, EditorState, type Extension, Transaction, type TransactionSpec } from "@codemirror/state";
import { signsHidden } from "../../live-reveal";
import { withLineBreaks } from "../../line-breaks";
import type { ElementMarks } from "./cursor-elements";
import { emptiedByComposition, openedPair } from "./empty-pair";
import { brokenTwins, elementsTouching, undoneGesture } from "./format-toggle";
import { perLine } from "./format-lines";
import { FORMATS, type HiddenIn, hiddenUnits, paragraphAt, type Unit } from "./hidden-units";

/// Una modifica nelle posizioni del documento di prima.
export interface Cut {
  readonly from: number;
  readonly to: number;
  readonly insert: string;
}

function cutsOf(tr: Transaction): Cut[] {
  const out: Cut[] = [];
  tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => out.push({ from: fromA, to: toA, insert: inserted.toString() }));
  return out;
}

/// Il `>` in testa alla riga è della citazione; uno più in là chiude un tag.
function quoteSign(state: EditorState, at: number): boolean {
  return /^[ \t>]*>$/.test(state.doc.sliceString(state.doc.lineAt(at).from, at + 1));
}

/// I segni che un taglio lascerebbe contro un a capo, dove non fanno più
/// niente: `b|c **uno⏎due**` fino a fine riga dà `b⏎**due**`, non `b**⏎due**`.
/// Ognuno col posto dove va, accanto al testo che resta. I tag reggono da sé.
function movedSigns(
  state: EditorState,
  elements: readonly ElementMarks[],
  gone: (at: number) => boolean,
  written: (at: number) => boolean,
): { from: number; to: number; at: number }[] {
  const signs = elements.filter((marks) => /^[*_~^=]+$/.test(state.doc.sliceString(marks.from, marks.openTo)));
  const opening = new Set<number>();
  const closing = new Set<number>();
  for (const marks of signs) {
    for (let at = marks.from; at < marks.openTo; at++) opening.add(at);
    for (let at = marks.closeFrom; at < marks.to; at++) closing.add(at);
  }
  const out: { from: number; to: number; at: number }[] = [];
  const letter = (at: number) => state.doc.sliceString(at, at + 1);
  // Da fuori a dentro: due segni nello stesso posto restano nel loro ordine.
  for (const marks of [...signs].sort((a, b) => a.from - b.from || b.to - a.to)) {
    let at = marks.openTo;
    let broken = false;
    for (; at < marks.closeFrom && !written(at); at++) {
      if (gone(at) || opening.has(at) || /[ \t]/.test(letter(at)) || quoteSign(state, at)) continue;
      if (letter(at) !== "\n") break;
      broken = true;
    }
    if (broken && at < marks.closeFrom) out.push({ from: marks.from, to: marks.openTo, at });
  }
  for (const marks of [...signs].sort((a, b) => a.closeFrom - b.closeFrom || b.from - a.from)) {
    let at = marks.closeFrom;
    let broken = false;
    for (; at > marks.openTo && !written(at); at--) {
      const before = at - 1;
      if (gone(before) || closing.has(before) || /[ \t]/.test(letter(before)) || quoteSign(state, before)) continue;
      if (letter(before) !== "\n") break;
      broken = true;
    }
    if (broken && at > marks.openTo) out.push({ from: marks.closeFrom, to: marks.to, at });
  }
  return out;
}

/// Le modifiche che tengono i segni degli elementi tagliati, o `null` se
/// `cuts` non ne taglia nessuno. `units` sono gli elementi coi segni nascosti;
/// uno senza testo resta, a meno che se ne vada la sua riga intera.
function keptMarks(state: EditorState, cuts: readonly Cut[], units: readonly Unit[]): {
  changes: { from: number; to: number; insert?: string }[];
  cursor: number;
} | null {
  const deleted = new Set<number>();
  for (const cut of cuts) for (let at = cut.from; at < cut.to; at++) deleted.add(at);
  if (!deleted.size) return null;
  const from = Math.min(...cuts.map((cut) => cut.from));
  const to = Math.max(...cuts.map((cut) => cut.to));
  const wholeRow = (unit: Unit) => {
    const line = state.doc.lineAt(unit.from);
    return cuts.some((cut) => cut.from <= line.from && line.to <= cut.to && cut.to - cut.from > line.length);
  };
  const elements: ElementMarks[] = [];
  const textless: Unit[] = [];
  for (const unit of units) {
    if (unit.openTo < unit.to) elements.push(unit);
    else if (!wholeRow(unit)) textless.push(unit);
  }
  const signs = new Set<number>();
  for (const marks of [...elements, ...textless]) {
    for (let at = marks.from; at < marks.openTo; at++) signs.add(at);
    for (let at = marks.closeFrom; at < marks.to; at++) signs.add(at);
  }
  const kept = new Set<number>();
  const dropped = new Set<number>();
  const touched = (a: number, b: number) => {
    for (let at = a; at < b; at++) if (deleted.has(at)) return true;
    return false;
  };
  // Chi toglie soltanto segni sa che cosa fa, se li toglie a coppie o ne
  // scrive altri: il gesto che toglie un formato, l'apice che passa al tag.
  // Una lettera scritta sopra un segno solo invece lo lascerebbe spaiato, e
  // il segno resta.
  if (![...deleted].some((at) => !signs.has(at))) {
    if (cuts.some((cut) => /[*_~^=<>]/.test(cut.insert))) return null;
    for (const marks of elements) {
      if (touched(marks.from, marks.openTo) === touched(marks.closeFrom, marks.to)) continue;
      for (let at = marks.from; at < marks.to; at++) if (deleted.has(at)) kept.add(at);
    }
    if (!kept.size) return null;
  }
  const every = (a: number, b: number) => {
    for (let at = a; at < b; at++) if (!deleted.has(at)) return false;
    return true;
  };
  // Un elemento che si svuota svuota quello che lo contiene: `<u>*~~^a^~~*</u>`
  // senza la `a` non lascia niente. Si ripete finché nessuno cambia.
  const emptied = new Set<ElementMarks>();
  const gone = (at: number) => deleted.has(at) || dropped.has(at);
  const all = (a: number, b: number) => {
    for (let at = a; at < b; at++) if (!gone(at)) return false;
    return true;
  };
  // Più tagli possono togliere il testo di ogni riga e lasciare gli a capo, coi
  // `>` della citazione: neanche quelli sono testo.
  const onlyBreaks = (a: number, b: number) => {
    let breaks = false;
    for (let at = a; at < b; at++) {
      if (gone(at) || quoteSign(state, at)) continue;
      const letter = state.doc.sliceString(at, at + 1);
      if (letter === "\n") breaks = true;
      else if (letter !== " " && letter !== "\t") return false;
    }
    return breaks;
  };
  for (let changed = true; changed;) {
    changed = false;
    for (const marks of elements) {
      if (emptied.has(marks) || every(marks.from, marks.to)) continue;
      const wrote = cuts.some((cut) => cut.insert && marks.openTo <= cut.from && cut.from <= marks.closeFrom);
      if (wrote || !(all(marks.openTo, marks.closeFrom) || onlyBreaks(marks.openTo, marks.closeFrom))) continue;
      emptied.add(marks);
      changed = true;
      for (let at = marks.from; at < marks.openTo; at++) dropped.add(at);
      for (let at = marks.closeFrom; at < marks.to; at++) dropped.add(at);
    }
  }
  for (const marks of elements) {
    if (emptied.has(marks) || every(marks.from, marks.to)) continue;
    for (let at = marks.from; at < marks.openTo; at++) if (deleted.has(at)) kept.add(at);
    for (let at = marks.closeFrom; at < marks.to; at++) if (deleted.has(at)) kept.add(at);
  }
  for (const unit of textless) for (let at = unit.from; at < unit.to; at++) if (deleted.has(at)) kept.add(at);
  // Due elementi uguali che il taglio mette accanto diventano uno: `**al****ta**`
  // non è più grassetto per nessuno. Da dentro a fuori, finché ce n'è. Restano
  // due un carattere protetto (`\*`), che non ha un segno di chiusura da
  // togliere, e ciò che col testo dice dove porta: `[[Uno]][[Due]]`,
  // `![[Uno]]![[Due]]` e `[^1][^2]` uniti porterebbero dove non c'è niente. Lo
  // dicono i segni: una parentesi quadra che apre, e una chiusura senza `](…)`.
  const joins = (marks: ElementMarks) => marks.closeFrom < marks.to
    && (!state.doc.sliceString(marks.from, marks.openTo).includes("[") || state.doc.sliceString(marks.closeFrom, marks.to).startsWith("]("));
  const standing = elements.filter((marks) => !emptied.has(marks) && !every(marks.from, marks.to) && joins(marks));
  const same = (a: ElementMarks, b: ElementMarks) => state.doc.sliceString(a.from, a.openTo) === state.doc.sliceString(b.from, b.openTo)
    && state.doc.sliceString(a.closeFrom, a.to) === state.doc.sliceString(b.closeFrom, b.to);
  const away = (a: number, b: number) => {
    for (let at = a; at < b; at++) if (!dropped.has(at) && (!deleted.has(at) || kept.has(at))) return false;
    return true;
  };
  for (let changed = true; changed;) {
    changed = false;
    for (const a of standing) for (const b of standing) {
      if (a.to > b.from || dropped.has(a.closeFrom) || !away(a.to, b.from) || !same(a, b)) continue;
      for (let at = a.closeFrom; at < a.to; at++) dropped.add(at);
      for (let at = b.from; at < b.openTo; at++) dropped.add(at);
      changed = true;
    }
  }
  const written = (at: number) => cuts.some((cut) => cut.insert && cut.from === at);
  const moved = movedSigns(state, elements.filter((marks) => !emptied.has(marks) && !every(marks.from, marks.to) && touched(marks.from, marks.to)), gone, written);
  for (const { from: at, to: end } of moved) for (let sign = at; sign < end; sign++) dropped.add(sign);
  if (!kept.size && ![...dropped].some((at) => !deleted.has(at))) return null;
  const removed = (at: number) => (deleted.has(at) && !kept.has(at)) || dropped.has(at);
  const changes: { from: number; to: number; insert?: string }[] = [];
  const lo = Math.min(from, ...dropped);
  const hi = Math.max(to, ...[...dropped].map((at) => at + 1));
  // Il testo scritto resta dove lo si scriveva: le cancellazioni si fermano
  // lì, perché un inserto dentro una di loro finirebbe al suo inizio.
  const writes = new Set(cuts.filter((cut) => cut.insert).map((cut) => cut.from));
  for (let at = lo; at < hi;) {
    if (!removed(at)) { at++; continue; }
    const start = at;
    do at++; while (at < hi && removed(at) && !writes.has(at));
    changes.push({ from: start, to: at });
  }
  // Il testo scritto va a capo con "\n" (`Text.toString`), e le sue lunghezze
  // sono posizioni; nella nota entra con i suoi a capo.
  for (const cut of cuts) if (cut.insert) changes.push({ from: cut.from, to: cut.from, insert: withLineBreaks(state, cut.insert) });
  for (const sign of moved) changes.push({ from: sign.at, to: sign.at, insert: state.doc.sliceString(sign.from, sign.to) });
  const set = state.changes(changes);
  const last = cuts[cuts.length - 1]!;
  const cursor = last.insert ? set.mapPos(last.from, -1) + last.insert.length : set.mapPos(last.to, -1);
  return { changes, cursor };
}

/// I gesti di chi cancella o scrive, non quelli di un comando (una riga tolta
/// intera, un blocco).
const BY_HAND = ["delete.backward", "delete.forward", "delete.selection", "delete.cut", "input.type", "input.paste"];

/// Gli elementi coi segni nascosti che `cuts` tocca: di un taglio su più righe
/// contano il primo e l'ultimo paragrafo, gli altri se ne vanno interi.
function hiddenAt(state: EditorState, cuts: readonly Cut[], hiddenIn: HiddenIn): Unit[] {
  const blocks = new Map<number, { from: number; to: number }>();
  for (const cut of cuts) {
    if (cut.from === cut.to) continue;
    for (const pos of [cut.from, cut.to]) {
      const text = paragraphAt(state, pos);
      const block = { from: state.doc.lineAt(text.from).from, to: state.doc.lineAt(text.to).to };
      blocks.set(block.from, block);
    }
  }
  return [...blocks.values()].flatMap((block) => {
    // Senza un segno nel paragrafo non c'è niente di nascosto.
    if (!/[*_~^=<`[\]%\\]/.test(state.doc.sliceString(block.from, block.to))) return [];
    const hidden = hiddenIn(state, block.from, block.to);
    // Con i segni sempre nascosti conta anche un taglio che li tocca soltanto:
    // può portare via tutto il testo del loro elemento.
    const edge = signsHidden(state) ? 1 : 0;
    if (!hidden.some((span) => cuts.some((cut) => cut.from < span.to + edge && span.from < cut.to + edge))) return [];
    const touches = (a: number, b: number) => cuts.some((cut) => cut.from < b && a < cut.to);
    return hiddenUnits(state, hidden).filter((unit) => touches(unit.from, unit.openTo) || touches(unit.closeFrom, unit.to)
      || (unit.from < unit.openTo && unit.openTo < unit.closeFrom && cuts.some((cut) => cut.from <= unit.openTo && unit.closeFrom <= cut.to)));
  });
}

/// Gli elementi di formato che ogni taglio tocca, o a cui arriva accanto: due
/// uguali che si incontrano diventano uno.
function formatsAt(state: EditorState, cuts: readonly Cut[]): Unit[] {
  const found = new Map<string, Unit>();
  for (const { from, to } of cuts) {
    let lo = from < to ? Math.max(0, from - 1) : from;
    let hi = Math.min(state.doc.length, to + 1);
    for (;;) {
      const near = FORMATS.flatMap((element) => elementsTouching(state, lo, hi, element));
      for (const marks of near) found.set(`${marks.from}:${marks.openTo}`, marks);
      // Accanto al taglio può esserci il segno di un altro, e dentro di lui un
      // terzo: `**==a==**` ne ha due per parte.
      const [first, last] = [lo, hi];
      if (from < to) for (const marks of near) {
        if (marks.to <= from) lo = Math.min(lo, marks.closeFrom - 1);
        if (marks.from >= to) hi = Math.max(hi, marks.openTo + 1);
      }
      if (lo === first && hi === last) break;
    }
  }
  return [...found.values()];
}

/// Dove restano i cursori di più scelte: ognuno alla fine del suo taglio, dopo
/// ciò che vi ha scritto.
function caretsAfter(state: EditorState, cuts: readonly Cut[], changes: ChangeSet): EditorSelection {
  return EditorSelection.create(state.selection.ranges.map((range) => {
    const wrote = cuts.find((cut) => cut.insert && range.from <= cut.from && cut.from <= range.to);
    return EditorSelection.cursor(wrote ? changes.mapPos(wrote.from, -1) + wrote.insert.length : changes.mapPos(range.to, -1));
  }), state.selection.mainIndex);
}

function guard(hiddenIn: HiddenIn): Extension {
  return EditorState.transactionFilter.of((tr) => {
    if (!tr.docChanged || !(tr.isUserEvent("delete") || tr.isUserEvent("input") || tr.isUserEvent("cut"))) return tr;
    const state = tr.startState;
    const always = signsHidden(state);
    const { ranges } = state.selection;
    const carets = ranges.every((range) => range.empty);
    const userEvent = tr.annotation(Transaction.userEvent);
    // Un gesto di formato (`input` e basta) toglie e cambia segni di proposito.
    if (tr.annotation(undoneGesture)) return tr;
    // La lettera provvisoria di una composizione se ne va per far posto a quella
    // vera: il formato la aspetta.
    const waiting = emptiedByComposition(tr);
    if (waiting) return [tr, { effects: openedPair.of(waiting), sequential: true }];
    const command = userEvent === "input";
    const several = ranges.length > 1;
    if (!command) {
      const cuts = cutsOf(tr);
      // Una cancellazione parte dal cursore o dalla scelta, ma ciò che toglie
      // può non toccarli: il gesto salta un segno nascosto, o i commenti
      // (`comments/mask.ts`) l'hanno già spezzata. Una sostituzione (`:s` di
      // Vim, un'autocorrezione) sa che cosa cambia, anche se non si vede:
      // scriverla accanto a ciò che toglie lo raddoppierebbe.
      const deletes = BY_HAND.some((event) => tr.isUserEvent(event)) && cuts.every((cut) => {
        const near = ranges.some((range) => range.from <= cut.to && cut.from <= range.to);
        // Fra più scelte un cursore scrive senza togliere niente.
        if (cut.from === cut.to) return several && !carets && near;
        return !(carets && cut.insert) && (near || tr.isUserEvent("delete"));
      });
      let units = deletes ? hiddenAt(state, cuts, hiddenIn) : [];
      let formatsOnly = false;
      if (always && (!several || deletes)) {
        const formats = formatsAt(state, cuts);
        const others = units.filter((unit) => !formats.some((marks) => unit.from === marks.from && unit.openTo === marks.openTo));
        formatsOnly = !others.some((unit) => cuts.some((cut) => cut.from < unit.to && unit.from < cut.to));
        units = [...others, ...formats];
      }
      const plan = units.length ? keptMarks(state, cuts, units) : null;
      if (plan) {
        const changes = state.changes(plan.changes);
        // Un cursore resta dov'era nel testo che rimane: davanti ai segni che la
        // cancellazione in avanti ha saltato, dopo quelli all'indietro. Con
        // `mai` il punto a schermo è lo stesso, e i segni di un formato il
        // cursore li passa: ciò che si scrive dopo non vi rientra.
        const selection = several ? caretsAfter(state, cuts, changes)
          : carets && !formatsOnly && cuts.every((cut) => !cut.insert) ? state.selection.map(changes, -1) : EditorSelection.single(plan.cursor);
        const kept: TransactionSpec = {
          changes,
          selection,
          scrollIntoView: tr.scrollIntoView,
          ...(userEvent ? { userEvent } : {}),
        };
        return always ? [kept, ...mended(state, changes, selection, false)] : kept;
      }
    }
    // I vicini che una battuta spegne passano ai tag soltanto coi segni sempre
    // nascosti: a vista li cambia chi scrive. Un gesto di formato invece non
    // l'ha scritto nessuno a mano: deve lasciare una nota che ogni programma
    // legge uguale (`**c****i****ao**` non lo è).
    if (!(always || command)) return tr;
    // Il gesto che apre una coppia vuota l'ha già provata con una lettera
    // dentro: vuota, si legge diversa (`**====**`), e non dice niente.
    if (!tr.isUserEvent("input.type") && tr.effects.some((effect) => effect.is(openedPair))) return tr;
    const mends = mended(state, tr.changes, tr.newSelection, tr.isUserEvent("input.type"));
    return mends.length ? [tr, ...mends] : tr;
  });
}

/// Ciò che una modifica guasta agli elementi vicini, rimesso a posto nella
/// stessa transazione: il passo di annulla resta uno. Chi è finito su più righe
/// prende i segni riga per riga (`format-lines.ts`), chi non si legge più passa
/// ai tag.
function mended(state: EditorState, changes: ChangeSet, selection: EditorSelection, typed: boolean): TransactionSpec[] {
  const { main, ranges } = selection;
  const lines = signsHidden(state) ? perLine(state, changes, ranges.length === 1 && main.empty ? main.head : null) : null;
  const tags = brokenTwins(state, changes, typed, lines?.split);
  const out: TransactionSpec[] = tags.length ? [{ changes: state.changes(tags).map(changes), sequential: true }] : [];
  if (!lines) return out;
  const twins = state.changes(tags).map(changes);
  const split = ChangeSet.of(lines.edits, twins.length).map(twins);
  const place = (pos: number, side: number) => split.mapPos(twins.mapPos(pos, side), side);
  const settled = EditorSelection.create(ranges.map((range) => (range.empty ? EditorSelection.cursor(place(range.head, lines.opens.has(range.head) ? 1 : -1))
    : EditorSelection.range(place(range.anchor, 1), place(range.head, 1)))), selection.mainIndex);
  out.push({ changes: split, selection: settled, sequential: true });
  if (!lines.pair) return out;
  const { open, close, elements } = lines.pair;
  const from = settled.main.head;
  out.push({
    changes: { from, insert: open + close }, selection: EditorSelection.cursor(from + open.length), sequential: true,
    effects: openedPair.of({ from, open: open.length, close: close.length, elements }),
  });
  return out;
}

/// La cancellazione che non taglia gli elementi nascosti, per la Live.
/// `hiddenIn` dice i segni che la vista non mostra.
export function keepMarks(hiddenIn: HiddenIn = () => []): Extension {
  return guard(hiddenIn);
}
