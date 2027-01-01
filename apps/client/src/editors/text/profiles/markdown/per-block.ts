// Un comando che mette dei segni attorno a una scelta (codice, formula, link,
// colore), quando la scelta prende più blocchi: ognuno riceve i suoi, come i
// formati di `format-toggle.ts`. Un paio solo attorno a tutti (`` `a⏎⏎b` ``)
// non è Markdown, e prenderebbe in mezzo gli indirizzi dei blocchi.
import { EditorSelection, type EditorState, type SelectionRange, type StateCommand, Transaction, type TransactionSpec } from "@codemirror/state";
import { blockGesture } from "./block-gesture";
import { blockParts } from "./format-toggle";

/// `command` su ogni blocco di testo della scelta, in una modifica sola. Se
/// qualcuno non ha ancora i segni li prende, e gli altri restano come sono; se
/// li hanno tutti, li perdono tutti. `flows`: i segni vanno a capo dentro il
/// paragrafo; se no li ha ogni riga. `split` divide ancora un blocco dove i
/// segni non possono stare attorno a tutto; il comando allora vale su ogni
/// tratto, perché dice lui che cosa mettere (un colore) e non accende e spegne.
/// Un'immagine o un incorporamento soli nella riga possono perdere i loro segni
/// (`![[…]]`), ma non ne prendono: non sarebbero più un blocco.
export function perBlock(
  command: StateCommand, flows = true, split?: (state: EditorState, from: number, to: number) => readonly { from: number; to: number }[],
): StateCommand {
  return (target) => {
    const { state } = target;
    const { ranges, mainIndex } = state.selection;
    if (state.readOnly) return command(target);
    const oneLine = ranges.every((range) => range.to <= state.doc.lineAt(range.from).to);
    if (oneLine && (!split || ranges.length > 1 || ranges[0]!.empty || split(state, ranges[0]!.from, ranges[0]!.to).length < 2)) return command(target);
    const parts = ranges.flatMap((range) => {
      if (range.empty) return [{ from: range.from, to: range.to, alone: false }];
      const texts = oneLine ? [{ from: range.from, to: range.to, alone: false }] : [...blockParts(state, range.from, range.to, flows)];
      return split
        ? texts.flatMap(({ from, to, alone }) => alone ? [] : split(state, from, to).map((piece) => ({ ...piece, alone })))
        : texts;
    });
    const done = parts.flatMap(({ from, to, alone }) => {
      let out: Transaction | null = null;
      command({ state: choosing(state, from, to), dispatch: (tr) => { out = tr; } });
      const tr = out as Transaction | null;
      return tr && !(alone && tr.changes.newLength > tr.changes.length) ? [tr] : [];
    });
    if (!done.length) return false;
    const adding = split ? [] : done.filter((tr) => tr.changes.newLength > tr.changes.length);
    const chosen = adding.length ? adding : done;
    const changes = state.changes(chosen.map((tr) => tr.changes));
    let shift = 0;
    // Chi aspetta che si scriva (la destinazione di un link) lo aspetta in ogni blocco.
    const heads = chosen.flatMap((tr): SelectionRange[] => {
      const { main } = tr.newSelection;
      const at = main.head + shift;
      shift += tr.changes.newLength - tr.changes.length;
      return main.empty ? [EditorSelection.cursor(at)] : [];
    });
    const selection = heads.length === chosen.length ? EditorSelection.create(heads)
      : EditorSelection.create(ranges.map((range) => {
        const [from, to] = [changes.mapPos(range.from, -1), changes.mapPos(range.to, 1)];
        return range.anchor <= range.head ? EditorSelection.range(from, to) : EditorSelection.range(to, from);
      }), mainIndex);
    const gesture = chosen[0]!.annotation(blockGesture);
    target.dispatch(state.update({
      changes, selection, scrollIntoView: true, userEvent: chosen[0]!.annotation(Transaction.userEvent) ?? "input",
      ...(gesture ? { annotations: blockGesture.of(gesture) } : {}),
    }));
    return true;
  };
}

/// `state` con un'altra scelta, soltanto da leggere: uno stato vero per ognuno
/// dei cinquecento paragrafi scelti rifarebbe tutti i campi dell'editor, e i
/// filtri che guardano una modifica servono una volta, su quella intera.
function choosing(state: EditorState, from: number, to: number): EditorState {
  return Object.create(state, {
    selection: { value: EditorSelection.single(from, to) },
    update: { value: (...specs: TransactionSpec[]) => state.update(...specs, { filter: false }) },
  }) as EditorState;
}
