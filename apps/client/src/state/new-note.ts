// La nota nuova nello spazio attivo: il gesto di `shell.note.new` e di «Nuova
// nota» del cassetto, uguale per ogni shell che lo offre.
//
// Con dei tipi di nota nel vault (E5) il gesto chiede prima il tipo, in un
// menu sotto il pulsante: Invio tiene la nota semplice, Esc non crea niente.
// Senza tipi la domanda non c'è e la nota nasce subito, come prima. Una nota
// di un tipo nasce dal comando del core (`note.from_type`): le proprietà del
// tipo, il suo modello, la sua cartella, e un nome libero (un file che c'è non
// si sovrascrive mai).
import { errorText } from "../host/errors";
import { t } from "../i18n/strings";
import type { PopoverAnchor } from "../kit";
import { chooseNoteType } from "../ui/note-type-menu";
import { notify } from "../ui/notify";
import { focusEditor, openDocument, openingsSoFar, showNewNoteMode } from "./document-controller";
import { markFreshTitle } from "./fresh-title";
import { layout } from "./layout";
import { leavesFor } from "./leave-pane";
import { preferredPaneMode } from "./pane-mode";
import { createFromType, listNoteTypes, NO_TYPES, type NoteType, type NoteTypeList } from "./note-types";
import { newNotePlace } from "./new-place";
import { vaultVisit } from "./store";
import { createNote, refreshDocuments } from "./vault";

/// Chi sa chiedere il tipo: il menu della shell, o un finto nei test.
export type TypeChooser = (list: NoteTypeList, anchor: PopoverAnchor) => Promise<NoteType | null | undefined>;

export interface NewNoteOptions {
  /// Sotto che cosa si apre la domanda del tipo. Di serie il pulsante «Nuova
  /// nota» del cassetto, se si vede; se no la cima della finestra.
  readonly anchor?: PopoverAnchor;
  /// La cartella della nota semplice e di quella di un tipo che non ne dice
  /// una. Di serie quella di `newNotePlace` (`state/new-place.ts`).
  readonly folder?: string | null;
  readonly choose?: TypeChooser;
  /// Appena la nota è nata, prima di aprirla (l'albero apre la sua cartella).
  readonly beforeOpen?: (doc: string) => void;
  /// Una nota che la shell fa da sola, senza un gesto (l'avvio): come in
  /// `OpenOptions`. Se intanto si è aperto un documento non nasce, e se era già
  /// nata resta nell'albero. Scelto un tipo dal menu il gesto c'è, e non conta più.
  readonly unlessOpenedSince?: number;
}

export async function newNoteInActiveSpace(options: NewNoteOptions = {}): Promise<void> {
  const pane = layout.focus;
  // La cartella è del vault in cui si è chiesto: se intanto la finestra ne apre
  // un altro la nota non nasce, e quella già nata non si apre lì.
  const visit = vaultVisit();
  let decided = options.unlessOpenedSince;
  const here = (): boolean => visit === vaultVisit() && (decided === undefined || decided === openingsSoFar());
  /// Se la scheda che si vede tiene del testo non si crea niente: la nota
  /// resterebbe un file che nessuno ha aperto. Si chiede al gesto, prima che il
  /// menu dei tipi prenda il fuoco, e di nuovo quando sta per nascere.
  const gives = async (): Promise<boolean> => await leavesFor(null, pane) && here();
  try {
    if (!await gives()) return;
    // Senza una cartella detta, la regola di `new-place.ts`: la cartella
    // scelta nell'albero, poi quella della nota aperta, poi lo spazio.
    const folder = options.folder !== undefined ? options.folder ?? undefined : await newNotePlace();
    // I tipi non si leggono? La nota semplice nasce lo stesso: la domanda è
    // un aiuto, non un cancello.
    const list = await listNoteTypes().catch(() => NO_TYPES);
    let created: string | null;
    if (list.types.length === 0) {
      if (!await gives()) return;
      created = await createNote(undefined, folder);
    } else {
      if (!here()) return;
      const chosen = await (options.choose ?? chooseNoteType)(list, options.anchor ?? newNoteAnchor());
      if (chosen === undefined) return;
      decided = undefined;
      if (!await gives()) return;
      created = chosen === null ? await createNote(undefined, folder) : await createFromType(chosen, folder);
      if (chosen !== null) refreshDocuments();
    }
    if (!here()) return;
    if (created) {
      options.beforeOpen?.(created);
      // Si è scritto altrove mentre nasceva: resta davanti quel testo, e la nota
      // è nell'albero.
      if (!await openDocument(created, { pane, unlessOpenedSince: decided })) return;
      // Nella modalità di serie, col titolo, anche da un riquadro in Sorgente.
      await showNewNoteMode(created, await preferredPaneMode());
      // Intanto si è andati in un altro riquadro: il cursore resta là.
      if (layout.focus !== pane && layout.panes[pane]) return;
    }
    focusEditor();
    // La nota nasce col nome di serie: il primo che si scrive è il nome, e il
    // cursore va nel titolo (UX-412). Il segno viene dopo l'ultimo fuoco dato
    // al testo, che se no riprenderebbe il cursore (`fresh-title.ts`).
    if (created) markFreshTitle(created);
  } catch (error) {
    notify(t("explorer.create_failed", { reason: errorText(error) }), "guasto");
  }
}

/// Il pulsante «Nuova nota» se si vede; se no un punto in cima al centro della
/// finestra, perché la domanda arrivata da una scorciatoia sia dove si guarda.
function newNoteAnchor(): PopoverAnchor {
  const button = document.getElementById("new-note");
  if (button && button.getClientRects().length > 0) return button;
  return {
    getBoundingClientRect: () => {
      const left = Math.round(window.innerWidth / 2) - 150;
      const top = Math.round(window.innerHeight / 6);
      return { left, top, width: 0, height: 0 };
    },
  };
}
