// Dove nasce un blocco scelto dal «/»: dentro la citazione o la voce vuota in
// cui si scrive, staccato dalle righe che se lo prenderebbero.
import { EditorSelection, EditorState, type ChangeSpec, type StateCommand, type Transaction } from "@codemirror/state";
import { listItem } from "../../../../rules/syntax";
import { withLineBreaks } from "../../line-breaks";

/// I blocchi fatti di righe `>`: accanto a un'altra citazione diventano una
/// cosa sola con lei, e il testo che segue a filo ci finisce dentro.
const QUOTE_LIKE = new Set(["markdown.quote", "markdown.callout", "markdown.columns"]);

/// Quelli che il testo a filo sotto si prenderebbe: con loro, anche il
/// ripiegabile, che in Markdown finisce alla prima riga vuota.
const NEEDS_GAP = new Set([...QUOTE_LIKE, "markdown.details"]);

/// Il contenitore di una riga che ha soltanto i suoi segni: `rest` comincia le
/// righe dopo la prima.
interface Slot {
  readonly kind: "quote" | "item" | "task";
  readonly rest: string;
}

function slotOf(text: string): Slot | null {
  const item = listItem(text);
  if (!item || text.slice(item.markerEnd).trim() !== "") return null;
  if (item.kind === "quote") return { kind: "quote", rest: item.quote };
  if (item.symbol !== null) return { kind: "task", rest: "" };
  return { kind: "item", rest: item.quote + " ".repeat(item.markerEnd - item.quote.length) };
}

/// `command` come su una nota vuota, scritto dentro il contenitore della riga
/// del cursore: la prima riga dopo i segni che ci sono, le altre con `rest`.
function inSlot(command: StateCommand, slot: Slot): StateCommand {
  return ({ state, dispatch }) => {
    let made: Transaction | null = null;
    if (!command({ state: EditorState.create({ doc: "" }), dispatch: (tr) => { made = tr; } }) || !made) return false;
    const { doc, selection } = (made as Transaction).state;
    const line = state.doc.lineAt(state.selection.main.head);
    const item = listItem(line.text)!;
    const from = line.from + item.markerEnd;
    const at = (pos: number) => from + pos + (doc.lineAt(pos).number - 1) * slot.rest.length;
    const { main } = selection;
    const next = line.number < state.doc.lines ? listItem(state.doc.line(line.number + 1).text) : null;
    // Il testo della stessa citazione, a filo, finirebbe nella citazione nuova.
    const apart = slot.kind === "quote" && next?.kind === "quote" ? `\n${slot.rest.trimEnd()}` : "";
    dispatch(state.update({
      changes: { from, to: line.to, insert: withLineBreaks(state, doc.toString().split("\n").join(`\n${slot.rest}`) + apart) },
      selection: EditorSelection.single(at(main.anchor), at(main.head)),
      scrollIntoView: true,
      userEvent: "input",
    }));
    return true;
  };
}

/// `command` sul testo già cambiato da `changes`, col cursore in `cursor`: una
/// modifica sola, che un Annulla toglie tutta.
function runAfter(
  { state, dispatch }: Parameters<StateCommand>[0],
  changes: ChangeSpec,
  cursor: number,
  command: StateCommand,
): boolean {
  const opened = state.update({ changes, selection: EditorSelection.cursor(cursor) });
  let next: Transaction | null = null;
  if (!command({ state: opened.state, dispatch: (tr) => { next = tr; } }) || !next) return false;
  const made = next as Transaction;
  dispatch(state.update({
    changes: opened.changes.compose(made.changes),
    selection: made.newSelection,
    effects: made.effects,
    scrollIntoView: true,
    userEvent: "input",
  }));
  return true;
}

/// `command` con una riga vuota fra il blocco e la citazione sopra, o il testo
/// sotto, che altrimenti ne farebbero parte.
function keptApart(command: StateCommand): StateCommand {
  return (target) => {
    const { doc, lineBreak, selection } = target.state;
    const line = doc.lineAt(selection.main.head);
    const before = line.number > 1 && /^ {0,3}>/.test(doc.line(line.number - 1).text);
    const after = line.number < doc.lines && doc.line(line.number + 1).text.trim() !== "";
    if (!before && !after) return command(target);
    const gaps: ChangeSpec[] = [];
    if (before) gaps.push({ from: line.from, insert: lineBreak });
    if (after) gaps.push({ from: line.to, insert: lineBreak });
    return runAfter(target, gaps, selection.main.head + (before ? 1 : 0), command);
  };
}

/// `command` al posto della voce vuota del cursore, segno compreso.
function inPlaceOfItem(command: StateCommand): StateCommand {
  return (target) => {
    const line = target.state.doc.lineAt(target.state.selection.main.head);
    return runAfter(target, { from: line.from, to: line.to }, line.from, command);
  };
}

/// Toglie il segno della voce vuota del cursore: «Testo» ne fa un paragrafo.
const plainLine: StateCommand = ({ state, dispatch }) => {
  const line = state.doc.lineAt(state.selection.main.head);
  const item = listItem(line.text)!;
  dispatch(state.update({
    changes: { from: line.from + item.quote.length, to: line.from + item.markerEnd },
    userEvent: "input",
  }));
  return true;
};

/// Che cosa fa la voce `id` sulla riga `text`, rimasta senza il «/…»: il
/// comando adatto al posto, `"below"` se il blocco va sotto la riga, `"done"`
/// se la riga è già ciò che si è scelto.
export function commandFor(id: string, command: StateCommand, text: string): StateCommand | "below" | "done" {
  const slot = slotOf(text);
  if (slot?.kind === "quote" && (NEEDS_GAP.has(id) || id === "markdown.codeblock")) return inSlot(command, slot);
  if (slot && slot.kind !== "quote") {
    if (id === "markdown.paragraph") return plainLine;
    if (id === "markdown.codeblock") return slot.kind === "item" ? inSlot(command, slot) : "below";
    const item = listItem(text)!;
    if (slot.kind === "item" && id === `markdown.list.${item.kind}`) return "done";
    if (slot.kind === "task" && id === "markdown.list.task") return "done";
  }
  // Ripiegabile e formula non stanno in una voce: prendono il posto di quella
  // vuota, o la riga sotto se c'è una casella o una citazione attorno.
  if (slot && (id === "markdown.mathblock" || id === "markdown.details")) {
    return slot.kind === "item" && !text.includes(">") ? inPlaceOfItem(placedApart(id, command)) : "below";
  }
  return placedApart(id, command);
}

/// Lo stesso comando, staccato dalle righe accanto se ne ha bisogno.
export function placedApart(id: string, command: StateCommand): StateCommand {
  return NEEDS_GAP.has(id) ? keptApart(command) : command;
}
