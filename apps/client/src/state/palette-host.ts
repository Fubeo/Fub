// Ciò che la palette dei comandi chiede a chi la ospita, costruito una volta
// per tutte le shell: nessuna delle quattro voci disegna.
import { notesByName, notesInFolder, settings, vaultEntries } from "../host/query";
import { applyIntent } from "../ui/intents";
import { notify } from "../ui/notify";
import { flushPendingSave } from "./document-session";
import { focusedSurfaceCommands } from "./document-controller";
import { TEMPLATE_PLUGIN, templatesFolderOf } from "../ui/template-fields";

/// Quanti documenti la palette suggerisce a campo vuoto.
export const DOCUMENT_WINDOW = 200;
/// Quanti modelli la palette suggerisce: a campo vuoto sono la galleria dei
/// modelli, e una cartella di modelli raramente ne ha di più.
export const TEMPLATE_WINDOW = 100;

/// Ciò che la palette chiede alla shell.
export const paletteHost = {
  onEffect: applyIntent,
  notify,
  flushPendingSave,
  // I comandi della superficie col fuoco: quelli del foglio, con «Foglio».
  editorCommands: focusedSurfaceCommands,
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
  // I modelli: le note della cartella dei modelli, sottocartelle comprese; con
  // del testo quelle il cui nome combacia, dalla più pertinente (la domanda di
  // `@` ristretta a una cartella). Un modello in `Templates/Libri/` si trova
  // scrivendo «scheda», senza la cartella. La cartella è l'impostazione
  // «Cartella dei modelli», letta a ogni domanda (che la palette già rimanda
  // finché si scrive): cambiata, la proposta dopo la segue. Un'impostazione
  // che non si legge vale `Templates`; una cartella che non c'è non propone
  // niente, e il campo resta libero.
  listTemplates: async (text: string) => {
    const folder = templatesFolderOf(await settings(TEMPLATE_PLUGIN).catch(() => []));
    return notesInFolder(folder, text, TEMPLATE_WINDOW).catch(() => []);
  },
};
