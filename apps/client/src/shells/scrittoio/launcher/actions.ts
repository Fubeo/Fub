// Che cosa succede quando una riga del lanciatore viene scelta, e che cosa fanno
// le azioni di una riga (Tab).
//
// Due esiti soli: si resta nel lanciatore, in un altro modo (un'etichetta porta
// alle sue note, una persona o un blocco hanno il loro gesto), oppure il
// lanciatore si chiude e parte un gesto che esiste già (aprire, dividere,
// rivelare un punto, avviare un comando, copiare un link). Nessuna primitiva
// nuova: qui si scelgono e si mettono in fila quelle della shell.
import { copyNoteLinks, focusEditor, openDocument, openDocumentAside, peekDocument, reveal } from "../../../state/document-controller";
import { isNoteDoc } from "../../../state/note-cards";
import { setPinned } from "../../../state/organization";
import { paletteHost } from "../../../state/palette-host";
import { createPerson } from "../../../state/people";
import { rememberSearch } from "../../../state/recent";
import { leavesFor } from "../../../state/leave-pane";
import { searchFor } from "../../../state/search-port";
import { state } from "../../../state/store";
import { createNote } from "../../../state/vault";
import { notesByName } from "../../../host/query";
import { pickMoveFolders } from "../../../panels/explorer-rows";
import { t } from "../../../i18n/strings";
import { childName, pageName } from "../../../rules/mirrored";
import { allCommands, readBinding, showSetting } from "../../../ui/commands";
import { notify } from "../../../ui/notify";
import { rememberCommand } from "../../../state/command-memory";
import { startCommand } from "../../../ui/palette";
import type { OpenWay, Reading } from "./model";
import type { ActionId, Row } from "./sources";
import { runWorkspaceRow } from "./workspaces-mode";

export type Step =
  /// Si resta aperti, con un'altra domanda.
  | { kind: "go"; mode: Reading["mode"]; text: string }
  /// Il lanciatore si chiude, poi questo parte. `opens`: il gesto apre o
  /// mostra un documento, che prende il fuoco lui; chiudendo il lanciatore non
  /// lo riporta a chi l'aveva (`launcher.ts`, `leaveFor`).
  | { kind: "run"; run: () => void | Promise<void>; opens?: boolean }
  /// Non succede niente: la riga spiega, non apre (le voci d'aiuto).
  | { kind: "none" };

/// Il comando del kernel che rinomina o sposta una nota (il suo modulo chiede
/// il nuovo percorso, col vecchio già scritto).
export const RENAME_COMMAND = "note.rename";
/// Il comando della shell comune che mostra il pannello Cerca e porta il
/// fuoco nel suo campo.
export const SEARCH_PANEL_COMMAND = "shell.panel.search";
/// Invio come si scrive sui tasti (`↵`), dentro un accordo.
export const withEnter = (chord: string): string => readBinding(chord);

/// Apre una nota dove il gesto chiede.
///
/// La divisione è quella del vecchio selettore: un riquadro accanto a quello
/// col fuoco, richiuso se l'apertura fallisce. La sbirciata è per le note:
/// un altro file va a lato, come Alt col clic su un link. Dice se si è aperta.
export async function openNote(doc: string, way: OpenWay): Promise<boolean> {
  if (way === "peek") {
    if (isNoteDoc(doc)) {
      await peekDocument(doc);
      return true;
    }
    way = "split";
  }
  return way === "split" ? openDocumentAside(doc, { gesture: true }) : openDocument(doc, { gesture: true });
}

const point = (at: number) => ({ span: { start: at, end: at } });

/// Il gesto che porta una domanda nel pannello Cerca, o `null` se non c'è
/// niente da portare o nessuno a cui portarlo.
///
/// Le due metà esistono già: la porta della ricerca (`state/search-port.ts`)
/// mette la domanda nella casella e la fa partire come se l'avesse scritta
/// l'utente, il comando apre il pannello (anche quando è un cassetto) e ci
/// porta il fuoco. Una domanda vuota non si porta: svuoterebbe quella che il
/// pannello tiene.
export function toSearchPanel(text: string): (() => void | Promise<void>) | null {
  const query = text.trim();
  if (query === "" || !state.vaultRoot) return null;
  const show = allCommands().find((entry) => entry.id === SEARCH_PANEL_COMMAND)?.run;
  if (!show) return null;
  return () => {
    searchFor(query);
    return show();
  };
}

/// Il passo che una riga comanda. `asked` è ciò che si stava chiedendo: una
/// ricerca conclusa aprendo un risultato è una ricerca da ricordare.
export function step(row: Row, way: OpenWay, asked: Reading): Step {
  switch (row.kind) {
    case "group":
    case "help":
      return { kind: "none" };
    case "note":
      return {
        kind: "run",
        opens: true,
        run: async () => {
          // Una nota trovata nel testo conclude una ricerca, e quella si ricorda.
          if (row.hit === "text" && asked.mode === "all" && asked.text.trim() !== "") rememberSearch(asked.text);
          if (!await openNote(row.doc, way)) return;
          // La sbirciata mostra la nota dall'inizio: il punto è di un riquadro.
          if (row.at !== null && !(way === "peek" && isNoteDoc(row.doc))) await reveal(row.doc, point(row.at));
        },
      };
    case "command":
      return {
        kind: "run",
        run: () => {
          // Un comando di shell si fa e basta, e si ricorda qui; uno del kernel
          // prosegue col modulo e col piano della palette, che lo ricorda lei
          // quando riesce.
          if (row.entry.run && !row.entry.unavailable) rememberCommand(row.entry.id);
          startCommand(row.entry, paletteHost);
        },
      };
    case "heading":
      return { kind: "run", opens: true, run: () => reveal(row.doc, point(row.at)) };
    case "tag":
      return { kind: "go", mode: "all", text: `tag:#${row.name}` };
    case "line":
      return { kind: "run", opens: true, run: () => reveal(row.doc, point(row.at)) };
    case "person":
      return { kind: "run", opens: true, run: async () => void await openNote(row.doc, way) };
    case "create-person":
      return {
        kind: "run",
        opens: true,
        run: async () => {
          if (!await leavesFor(null)) return;
          const doc = await createPerson(row.name);
          if (doc && await openNote(doc, way)) focusEditor();
        },
      };
    case "block":
      // Un blocco è un'azione dell'editor: la shell la esegue sulla superficie
      // col fuoco, come la barra di formato.
      return { kind: "run", run: () => startCommand(row.entry, paletteHost) };
    case "action":
      return {
        kind: "run",
        opens: row.action === "open" || row.action === "split" || row.action === "peek",
        run: () => runAction(row.action, row.doc),
      };
    case "setting":
      return { kind: "run", run: () => void showSetting(row.entry.spec.key) };
    case "workspace-save":
    case "workspace":
      return { kind: "run", run: () => void runWorkspaceRow(row) };
  }
}

/// Le azioni di una nota (Tab): aprire qui o a lato, sbirciarla (soltanto una
/// nota: un altro file non ha sbirciata), rinominarla, spostarla in una
/// cartella, copiare il link, appuntarla. Rinomina e Sposta sono due voci, come
/// nel prototipo (riga 4182): il nome si cambia col modulo del comando, la
/// cartella si sceglie dall'elenco delle cartelle, come nel menu dell'albero.
export function actionRows(doc: string): Row[] {
  const pinned = state.meta.pinned.includes(doc);
  const rename = allCommands().find((entry) => entry.id === RENAME_COMMAND)?.binding ?? null;
  const row = (action: ActionId, title: string, keys: string | null): Row => ({
    kind: "action",
    key: `a:${action}`,
    action,
    doc,
    title,
    keys,
  });
  return [
    row("open", t("launcher.action.open"), "↵"),
    row("split", t("launcher.action.split"), withEnter("Mod-Enter")),
    ...(isNoteDoc(doc) ? [row("peek", t("launcher.action.peek"), withEnter("Alt-Enter"))] : []),
    row("rename", t("launcher.action.rename"), rename === null ? null : readBinding(rename)),
    row("move", t("launcher.action.move"), null),
    row("copy-link", t("launcher.action.copy_link"), null),
    row("pin", pinned ? t("launcher.action.unpin") : t("launcher.action.pin"), null),
  ];
}

/// Esegue un'azione su una nota, senza che sia aperta.
export async function runAction(action: ActionId, doc: string): Promise<void> {
  switch (action) {
    case "open":
      await openNote(doc, "here");
      return;
    case "split":
      await openNote(doc, "split");
      return;
    case "peek":
      await openNote(doc, "peek");
      return;
    case "rename": {
      const entry = allCommands().find((each) => each.id === RENAME_COMMAND);
      if (!entry) {
        notify(t("launcher.action.unavailable"), "info");
        return;
      }
      startCommand(entry, paletteHost, { doc });
      return;
    }
    case "move":
      // Lo stesso selettore di «Sposta in…» dell'albero: le cartelle del
      // vault, la radice, e lo stesso spostamento.
      await pickMoveFolders([doc]);
      return;
    case "copy-link":
      await copyNoteLinks([doc]);
      return;
    case "pin":
      await setPinned(doc, !state.meta.pinned.includes(doc));
      return;
  }
}

/// Se `doc` è la nota che il nome scritto nomina. Un nome semplice è il nome
/// della pagina, in qualunque cartella; un path (`Aree/Eventi/Idea`) è quel
/// path senza l'estensione, e una nota con lo stesso nome in un'altra cartella
/// non è lei.
function namesNote(doc: string, name: string): boolean {
  const wanted = name.toLocaleLowerCase();
  if (!name.includes("/")) return pageName(doc).toLocaleLowerCase() === wanted;
  const base = childName(doc);
  const dot = base.lastIndexOf(".");
  const stem = dot > 0 ? base.slice(0, dot) : base;
  return `${doc.slice(0, doc.length - base.length)}${stem}`.toLocaleLowerCase() === wanted;
}

/// Maiusc-Invio su una ricerca senza risultati: crea la nota col nome scritto,
/// nella cartella attiva; un path (`Aree/Eventi/Idea`) la crea lì, con le
/// cartelle che mancano. Un nome già preso apre la nota che c'è, e lo dice.
export async function createNamed(name: string): Promise<void> {
  // L'indice dei nomi conosce il nome della pagina, non il path: si chiede
  // l'ultimo segmento e si confronta il path intero.
  const taken = (await notesByName(childName(name))).find((doc) => namesNote(doc, name));
  if (taken) {
    await openNote(taken, "here");
    notify(t("launcher.create.taken", { name }), "info");
    return;
  }
  // Come `shell.note.new`: la nota nasce nello spazio attivo.
  if (!await leavesFor(null)) return;
  const doc = await createNote(name, state.activeSpace ?? undefined);
  if (doc && await openNote(doc, "here")) focusEditor();
}
