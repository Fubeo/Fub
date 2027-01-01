// «Sposta in…» e «Blocco sincronizzato…» senza la maniglia: dalla palette, sul
// blocco del cursore, e in ogni modalità dove si scrive (anche in Sorgente e
// coi blocchi spenti, dove la maniglia non c'è). Le domande e il comando sono
// gli stessi del menu del blocco, che passa di qui.
import type { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { errorText } from "../../../../../host/errors";
import { BLOCK_MOVE_ACTION, BLOCK_SYNC_ACTION } from "../cursor-actions";
import { liveStrings } from "../strings";
import { activeTableFrom } from "../table-widget";
import { innermostAt, type Block } from "./model";
import type { BlockRun } from "./move";
import { blockBytes, inOnePiece, moveWithQuestions, type MoveBlockPort } from "./move-to";
import { blockSelection, runOfSelection } from "./selection";
import type { SyncBlockPort } from "./sync-to";
import { modelOf } from "./transform";

export const BLOCK_GESTURES: ReadonlySet<string> = new Set([BLOCK_MOVE_ACTION, BLOCK_SYNC_ACTION]);

type Say = (message: string, tone: "info" | "guasto") => void;

/// «Sposta in…» della tratta: le domande, poi il comando del nucleo. I byte si
/// leggono adesso: aprendo le finestre la selezione dei blocchi si spegne. Se
/// intanto il testo cambia non dicono più quel blocco, e non si sposta niente.
export function moveRunTo(view: EditorView, blocks: readonly Block[], run: BlockRun, port: MoveBlockPort, doc: string, say: Say): void {
  const taken = view.state.doc;
  const bytes = blockBytes(view.state, blocks, run);
  void moveWithQuestions(port, doc, run.first === run.last, () => (view.state.doc === taken ? bytes : null), say);
}

/// «Sincronizza in un'altra nota» del blocco `index`, uno solo: la
/// trasclusione porta un blocco. Il resto si carica al primo uso.
export function syncBlockTo(view: EditorView, blocks: readonly Block[], index: number, port: SyncBlockPort, doc: string, say: Say): void {
  const taken = view.state.doc;
  const bytes = blockBytes(view.state, blocks, { first: index, last: index });
  void import("./sync-to").then(
    (sync) => sync.syncWithQuestions(port, doc, () => (view.state.doc === taken ? bytes : null), say),
    (error: unknown) => say(liveStrings.t("blocks.sync.failed", { reason: errorText(error, "specie") }), "guasto"),
  );
}

/// La tratta su cui agisce la palette: i blocchi scelti, la tabella con la
/// cella attiva (il cursore del testo è rimasto altrove), o il blocco del
/// cursore. Mai le proprietà né una riga vuota.
function runHere(state: EditorState, blocks: readonly Block[], table: number | null): BlockRun | null {
  const chosen = state.field(blockSelection, false);
  const run = chosen ? runOfSelection(blocks, chosen) : null;
  const index = table === null ? innermostAt(blocks, state.selection.main.head) : blocks.findIndex((block) => block.kind === "table" && block.from === table);
  const found = run ?? (index < 0 ? null : { first: index, last: index });
  return found && blocks[found.first]?.kind !== "frontmatter" ? found : null;
}

/// Ciò che serve ai gesti: la nota, i due comandi se chi ospita li dà, e chi
/// dice com'è andata. `inTable`: una cella ha il fuoco, o l'ha avuto per ultima.
export interface CursorGestures {
  readonly doc: string;
  readonly move: MoveBlockPort | undefined;
  readonly sync: SyncBlockPort | undefined;
  readonly inTable: boolean;
  readonly say: Say;
}

/// Il gesto `id` sul blocco del cursore: falso se lì non c'è un blocco da
/// prendere, e allora non si apre niente.
export function runBlockGesture(view: EditorView, id: string, host: CursorGestures): boolean {
  const table = host.inTable ? activeTableFrom(view) : null;
  if (view.state.readOnly || (host.inTable && table === null)) return false;
  const blocks = modelOf(view.state);
  const run = runHere(view.state, blocks, table);
  if (!run) return false;
  if (id === BLOCK_MOVE_ACTION) {
    if (!host.move || !inOnePiece(view.state, blocks, run)) return false;
    moveRunTo(view, blocks, run, host.move, host.doc, host.say);
    return true;
  }
  if (!host.sync || run.first !== run.last) return false;
  syncBlockTo(view, blocks, run.first, host.sync, host.doc, host.say);
  return true;
}
