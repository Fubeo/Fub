// Il posto di una discussione nel testo che cambia: la sua risposta non inviata
// torna lì, non alla prima che comincia con lo stesso messaggio.
import { MapMode, type EditorState, type Text } from "@codemirror/state";
import type { ViewUpdate } from "@codemirror/view";
import type { SyntaxForm } from "../../../../../host/contract";
import { allDiscussions, discussionAt, type Discussion } from "./model";
import { MARK_LEN } from "./syntax";

export interface Spot {
  /// Subito dopo il `{>>` del primo messaggio, nel testo `doc`: togliere il
  /// commento lo cancella, cambiarne il messaggio o il passo no. `null` se il
  /// commento è stato tolto.
  at: number | null;
  doc: Text;
  /// Com'era il commento, per ritrovarlo se torna (un «Annulla», un taglia e
  /// incolla).
  look: string;
  /// Quando è stato tolto ce n'era un altro uguale: non si può dire quale dei
  /// due sia quello che si trova adesso.
  twin: boolean;
}

type Forms = readonly SyntaxForm[] | undefined;

/// Il primo messaggio, che le risposte non toccano, e il testo commentato.
function look({ messages, quote }: Discussion): string {
  const first = messages[0];
  return JSON.stringify([first?.author ?? null, first?.date ?? null, first?.text ?? null, quote]);
}

const markOf = ({ thread }: Discussion): number => (thread.messages[0]?.from ?? thread.from) + MARK_LEN;

export function spotOf(state: EditorState, discussion: Discussion): Spot {
  return { at: markOf(discussion), doc: state.doc, look: look(discussion), twin: false };
}

/// Porta il posto oltre una modifica.
export function moveSpot(spot: Spot, update: ViewUpdate, forms: Forms): void {
  if (spot.at === null) return;
  const old = update.startState;
  if (spot.doc !== old.doc) {
    // Il testo è stato sostituito in blocco: la posizione non vale più.
    spot.at = null;
    return;
  }
  const at = update.changes.mapPos(spot.at, -1, MapMode.TrackDel);
  if (at === null) {
    const own = discussionAt(old, spot.at, forms);
    if (own) spot.look = look(own);
    spot.twin = allDiscussions(old, forms).some((each) => each.thread.from !== own?.thread.from && look(each) === spot.look);
  }
  spot.at = at;
  spot.doc = update.state.doc;
}

/// La discussione di `spot` nel testo di adesso; `null` se non c'è, o se non
/// si può dire quale sia.
export function findSpot(spot: Spot, state: EditorState, forms: Forms): Discussion | null {
  if (spot.at !== null && spot.doc === state.doc) return discussionAt(state, spot.at, forms);
  if (spot.twin) return null;
  const [found, other] = allDiscussions(state, forms).filter((each) => look(each) === spot.look);
  if (!found || other) return null;
  Object.assign(spot, spotOf(state, found));
  return found;
}
