// Ciò che la palette dei comandi chiede a chi la ospita, costruito una volta
// per tutte le shell: nessuna delle quattro voci disegna.
import { notesByName, notesInFolder, settings, vaultEntries } from "../host/query";
import { applyIntent, type ShellIntent } from "../ui/intents";
import { notify } from "../ui/notify";
import { flushPendingSave } from "./document-session";
import { drainDocumentWindows } from "./document-windows";
import { focusedSurfaceCommands, showWritingMode } from "./document-controller";
import { activeDoc } from "./layout";
import { leavesFor } from "./leave-pane";
import type { CommandOutcome, SettingEntry } from "../host/contract";
import type { FolderNotes, NoteInFolder } from "../ui/palette-shapes";

/// Quanti documenti la palette suggerisce a campo vuoto.
export const DOCUMENT_WINDOW = 200;
/// Quante note propone un campo «una nota di una cartella» (i modelli): a campo
/// vuoto sono la galleria della cartella, che raramente ne ha di più.
export const FOLDER_NOTES_WINDOW = 100;

/// La cartella che un'impostazione nomina, con la regola del kernel per i
/// modelli (`template/names.rs`, `templates_folder`): spazi e slash ai capi non
/// contano, e un valore vuoto vale quello di serie dello schema, perché la
/// radice del vault come cartella farebbe di ogni nota una proposta. `null`
/// quando non c'è niente da cercare: l'impostazione manca, non è un testo, o
/// anche il valore di serie è vuoto.
export function settingFolder(entries: readonly SettingEntry[], key: string): string | null {
  const entry = entries.find((candidate) => candidate.spec.key === key);
  if (!entry) return null;
  const clean = (value: unknown) =>
    typeof value === "string" ? value.trim().replace(/^\/+|\/+$/g, "").trim() : "";
  const fallback = entry.spec.kind?.kind === "text" ? entry.spec.kind.default : "";
  return clean(entry.value) || clean(fallback) || null;
}

/// Ciò che la palette chiede alla shell.
/// I comandi che fanno nascere un documento da scriverci: chi li dà dalla
/// palette lo trova in scrittura anche dove i documenti si aprono in lettura,
/// come `svgNew` del simulatore. Solo se il comando ha creato (l'esito si
/// disfa): `pdf.annotate` su annotazioni che ci sono già le apre e basta. Una
/// lista e non «ogni esito annullabile»: anche il ripristino dal cestino
/// (`note.restore`) naviga con un «Annulla», e non crea.
const WRITE_ON_CREATE: ReadonlySet<string> = new Set(["drawing.create", "pdf.annotate"]);

export async function openCreatedForWriting(outcome: CommandOutcome, command: string | undefined): Promise<void> {
  if (command === undefined || !WRITE_ON_CREATE.has(command) || !outcome.undo) return;
  if (outcome.effect.kind === "navigate") await showWritingMode(outcome.effect.doc);
}

export const paletteHost = {
  onEffect: applyIntent,
  afterOutcome: openCreatedForWriting,
  notify,
  flushPendingSave,
  closeDocumentWindows: () => drainDocumentWindows(),
  leavesForNew: () => leavesFor(null),
  // I comandi della superficie col fuoco: quelli del foglio, con «Foglio».
  editorCommands: focusedSurfaceCommands,
  activeDocument: () => activeDoc(),
  // Dal canale dati (§14.4), **con una finestra** (§2.9). Questi path
  // riempiono un `<datalist>`, cioè dei suggerimenti sopra un campo che resta
  // libero: chiedere l'anagrafe intera per proporne una manciata mandava
  // attraverso il ponte tutto il vault e creava un `<option>` per documento a
  // ogni apertura del pannello. Un suggerimento troncato non toglie niente a
  // chi scrive il path per intero.
  //
  // Mentre si scrive la domanda è per nome, `notesByName` (0082, 0083 — «le
  // superfici che propongono dei nomi fanno *la stessa* domanda»): trova anche
  // la nota che la finestra taglia, e ne porta indietro una ventina (#237 R06).
  listDocuments: (text = "") =>
    (text.trim()
      ? notesByName(text)
      : vaultEntries({ offset: 0, limit: DOCUMENT_WINDOW }, "document").then((page) => page.items.map((e) => e.id)))
      .catch(() => []),
  // Le note di un campo che ne nomina una di una cartella (i modelli,
  // `ParamShape::NoteInFolder`): sottocartelle comprese, e con del testo quelle
  // il cui nome combacia, dalla più pertinente (la domanda di `@` ristretta a
  // una cartella). Un modello in `Templates/Libri/` si trova scrivendo
  // «scheda», senza la cartella. La cartella è l'impostazione che la forma
  // nomina, letta a ogni domanda (che la palette già rimanda finché si
  // scrive): cambiata, la proposta dopo la segue. Un'impostazione che non si
  // legge o una cartella che non c'è non propongono niente, e il campo resta
  // libero: il comando risolve comunque ciò che si scrive.
  listFolderNotes: async (shape: NoteInFolder, text: string): Promise<FolderNotes> => {
    const folder = settingFolder(await settings(shape.component).catch(() => []), shape.setting);
    if (folder === null) return { folder: "", notes: [] };
    return { folder, notes: await notesInFolder(folder, text, FOLDER_NOTES_WINDOW).catch(() => []) };
  },
};

/// La palette per le finestre che **creano** un disegno (la galleria di «Nuovo
/// disegno», «Importa disegno»): il documento nuovo si apre per scriverci, in
/// Modifica, come `svgNew` del simulatore (`svg-doc.js` 79), anche se i
/// disegni si aprono in Visualizzazione.
export const creationHost = {
  ...paletteHost,
  onEffect: async (effect: ShellIntent, vault?: string): Promise<void> => {
    await applyIntent(effect, vault);
    if (effect.kind === "navigate" && "doc" in effect) await showWritingMode(effect.doc);
  },
};
