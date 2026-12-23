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
import { EditorSelection, EditorState, type Extension, Transaction, type TransactionSpec } from "@codemirror/state";
import { signsHidden } from "../../live-reveal";
import { withLineBreaks } from "../../line-breaks";
import type { ElementMarks } from "./cursor-elements";
import { openedPair } from "./empty-pair";
import { brokenTwins, elementsTouching } from "./format-toggle";
import { FORMATS, type HiddenIn, hiddenUnits, type Unit } from "./hidden-units";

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
  for (let changed = true; changed;) {
    changed = false;
    for (const marks of elements) {
      if (emptied.has(marks) || every(marks.from, marks.to)) continue;
      const written = cuts.some((cut) => cut.insert && marks.openTo <= cut.from && cut.from <= marks.closeFrom);
      if (written || !all(marks.openTo, marks.closeFrom)) continue;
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
  const set = state.changes(changes);
  const last = cuts[cuts.length - 1]!;
  const cursor = last.insert ? set.mapPos(last.from, -1) + last.insert.length : set.mapPos(last.to, -1);
  return { changes, cursor };
}

/// I gesti di chi cancella o scrive, non quelli di un comando (una riga tolta
/// intera, un blocco).
const BY_HAND = ["delete.backward", "delete.forward", "delete.selection", "delete.cut", "input.type", "input.paste"];

/// Gli elementi coi segni nascosti che `cuts` tocca: di un taglio su più righe
/// contano la prima e l'ultima, le altre se ne vanno intere.
function hiddenAt(state: EditorState, cuts: readonly Cut[], hiddenIn: HiddenIn): Unit[] {
  const rows = new Set<number>();
  for (const cut of cuts) {
    if (cut.from === cut.to) continue;
    rows.add(state.doc.lineAt(cut.from).number).add(state.doc.lineAt(cut.to).number);
  }
  return [...rows].flatMap((n) => {
    const line = state.doc.line(n);
    // Senza un segno sulla riga non c'è niente di nascosto.
    if (!/[*_~^=<`[\]%\\]/.test(line.text)) return [];
    const hidden = hiddenIn(state, line.from, line.to);
    if (!hidden.some((span) => cuts.some((cut) => cut.from < span.to && span.from < cut.to))) return [];
    return hiddenUnits(state, hidden);
  });
}

function formatsAt(state: EditorState, cuts: readonly Cut[]): Unit[] {
  const from = Math.min(...cuts.map((cut) => cut.from));
  const to = Math.max(from + 1, ...cuts.map((cut) => cut.to));
  return FORMATS.flatMap((element) => elementsTouching(state, from, to, element));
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
    const command = userEvent === "input";
    // Con più scelte insieme ognuna ha la sua: coi segni al cursore ciò che è
    // scelto si vede, e restano da guardare i soli cursori.
    if (!command && (ranges.length === 1 || carets)) {
      const cuts = cutsOf(tr);
      // Una cancellazione parte dal cursore o dalla scelta. Una sostituzione
      // (`:s` di Vim, un'autocorrezione) sa che cosa cambia, anche se non si
      // vede: scriverla accanto a ciò che toglie lo raddoppierebbe.
      const deletes = BY_HAND.some((event) => tr.isUserEvent(event))
        && cuts.every((cut) => cut.from < cut.to && !(carets && cut.insert) && ranges.some((range) => range.from <= cut.to && cut.from <= range.to));
      let units = deletes ? hiddenAt(state, cuts, hiddenIn) : [];
      let formatsOnly = false;
      if (always && ranges.length === 1) {
        const formats = formatsAt(state, cuts);
        const others = units.filter((unit) => !formats.some((marks) => unit.from === marks.from && unit.openTo === marks.openTo));
        formatsOnly = !others.some((unit) => cuts.some((cut) => cut.from < unit.to && unit.from < cut.to));
        units = [...others, ...formats];
      }
      const plan = units.length ? keptMarks(state, cuts, units) : null;
      if (plan) {
        const changes = state.changes(plan.changes);
        const tags = always ? brokenTwins(state, changes) : [];
        const kept: TransactionSpec = {
          changes,
          // Un cursore resta dov'era nel testo che rimane: davanti ai segni che
          // la cancellazione in avanti ha saltato, dopo quelli all'indietro. Con
          // `mai` il punto a schermo è lo stesso, e i segni di un formato il
          // cursore li passa: ciò che si scrive dopo non vi rientra.
          selection: carets && !formatsOnly && cuts.every((cut) => !cut.insert) ? state.selection.map(changes, -1) : EditorSelection.cursor(plan.cursor),
          scrollIntoView: tr.scrollIntoView,
          ...(userEvent ? { userEvent } : {}),
        };
        return tags.length ? [kept, { changes: state.changes(tags).map(changes), sequential: true }] : kept;
      }
    }
    // I vicini che una battuta spegne passano ai tag soltanto coi segni sempre
    // nascosti: a vista li cambia chi scrive. Un gesto di formato invece non
    // l'ha scritto nessuno a mano: deve lasciare una nota che ogni programma
    // legge uguale (`**c****i****ao**` non lo è).
    if (ranges.length > 1 || !(always || command)) return tr;
    // Il gesto che apre una coppia vuota l'ha già provata con una lettera
    // dentro: vuota, si legge diversa (`**====**`), e non dice niente.
    if (!tr.isUserEvent("input.type") && tr.effects.some((effect) => effect.is(openedPair))) return tr;
    const tags = brokenTwins(state, tr.changes, tr.isUserEvent("input.type"));
    if (!tags.length) return tr;
    const twins = state.changes(tags).map(tr.changes);
    // Le due modifiche in una: il passo di annulla resta uno.
    return [tr, { changes: twins, sequential: true }];
  });
}

/// La cancellazione che non taglia gli elementi nascosti, per la Live.
/// `hiddenIn` dice i segni che la vista non mostra.
export function keepMarks(hiddenIn: HiddenIn = () => []): Extension {
  return guard(hiddenIn);
}
