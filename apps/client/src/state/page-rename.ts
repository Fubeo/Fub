// Rinominare una pagina dal suo titolo: la testata del foglio e quella dei
// Blocchi (H12). Il titolo è il nome della pagina, e la pagina di una cartella
// (`X/_index.md`, decisione 0229) si chiama come la cartella: cambiarne il
// titolo rinomina la cartella, non il file, che resta `_index`.
//
// La strada è quella dell'esplora: il nome si giudica prima del giro IPC con la
// regola specchiata (`nameFault`), il testo non salvato si mette in salvo, poi
// la rinomina passa dalla sessione (`renameKeepingBuffer`) per un file e da
// `folder.rename` per una cartella, che si porta dietro ogni voce e i link.
import { errorText } from "../host/errors";
import { t, type Key } from "../i18n/strings";
import { FOLDER_PAGE_STEM, isFolderPage, nameFault, normalizedName, pageName, type NameFault } from "../rules/mirrored";
import { parentOf } from "../rules/organizer";
import { flushPendingSave, renameKeepingBuffer } from "./document-session";
import { notify } from "../ui/notify";
import { vaultVisit } from "./store";
import { undoFailed } from "./undo-failed";
import { createSubpage, renameFolder, undoLastOperation } from "./vault";

/// Perché un nome non si può usare: le stesse frasi dell'esplora.
export const NAME_FAULT: Record<NameFault, Key> = {
  empty: "name_fault.empty",
  traversal: "name_fault.traversal",
  machine: "name_fault.machine",
  control: "name_fault.control",
  reserved: "name_fault.reserved",
  device: "name_fault.device",
  "trailing-dot": "name_fault.trailing_dot",
  hidden: "name_fault.hidden",
  "too-long": "name_fault.too_long",
};

/// L'estensione che la rinomina tiene, col punto (`.docx`): l'ultimo pezzo
/// dopo un punto del nome del file, `""` per un file senza. È la stessa
/// divisione di `pageName`, così il campo (il nome senza estensione) e il
/// suffisso fisso accanto ricompongono il nome intero: `archivio.tar.gz` è
/// `archivio.tar` più `.gz`, `.gitignore` e `LEGGIMI` non hanno estensione.
export function keptExtension(path: string): string {
  const base = path.slice(path.lastIndexOf("/") + 1);
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(dot) : "";
}

/// `p/Nome.md` con un altro nome di pagina: stessa cartella, stessa estensione.
/// Un titolo con delle cartelle sposta il file: vedi [`placedTitle`].
///
/// L'estensione la mette la rinomina: chi la scrive lo stesso (`Nome.docx` su
/// un `.docx`, anche `Nome.DOCX`) non la ritrova doppia (UX-3804). Scritta, si
/// toglie senza badare alle maiuscole e resta quella del file, con le sue
/// lettere: il tipo del file non cambia rinominandolo. Un'altra estensione
/// scritta (`Nome.txt` su un `.docx`) è parte del nome, come prima.
export function renamedPath(from: string, name: string): string {
  const slash = from.lastIndexOf("/");
  const ext = keptExtension(from);
  return normalizedName(`${placedTitle(slash === -1 ? "" : from.slice(0, slash), withoutExtension(name, ext))}${ext}`);
}

/// `name` senza `ext` in fondo, se c'è e se resta un nome: `.docx` da solo non
/// è un nome con l'estensione, e decide la regola dei nomi che cosa farne.
function withoutExtension(name: string, ext: string): string {
  const typed = name.trim();
  if (ext === "" || typed.length <= ext.length) return typed;
  const tail = typed.slice(typed.length - ext.length);
  if (tail.toLowerCase() !== ext.toLowerCase()) return typed;
  const rest = typed.slice(0, typed.length - ext.length);
  return rest.endsWith("/") ? typed : rest;
}

/// Il percorso, dalla radice del vault, che un titolo scritto in una pagina
/// della cartella `folder` nomina.
///
/// Un nome semplice resta nella cartella, e così un percorso che parte da lì
/// (`Archivio/Nuova` in `Progetti` è `Progetti/Archivio/Nuova`). Due modi di
/// scrivere il percorso **dalla radice** non si annidano (IMP-2800): uno «/»
/// in testa (`/Archivio/Nuova`), e il percorso che comincia con la cartella
/// stessa, come lo mostra la barra sopra il titolo: in `Progetti/Tesi` il
/// titolo `Progetti/Tesi/Villa` è `Progetti/Tesi/Villa`, non
/// `Progetti/Tesi/Progetti/Tesi/Villa`.
export function placedTitle(folder: string, typed: string): string {
  const name = typed.trim();
  if (name.startsWith("/")) return name.replace(/^\/+/, "");
  if (folder === "") return name;
  const here = normalizedName(folder);
  const written = normalizedName(name);
  if (written.startsWith(`${here}/`)) return written;
  return `${folder}/${name}`;
}

/// Che cosa cambia nome quando il titolo di `doc` diventa `name`: il file, o la
/// cartella di cui `doc` è la pagina.
export type PageRename =
  | { readonly kind: "file"; readonly from: string; readonly to: string }
  | { readonly kind: "folder"; readonly from: string; readonly to: string };

export function pageRenameTarget(doc: string, name: string): PageRename {
  if (isFolderPage(doc)) {
    const folder = parentOf(doc);
    return { kind: "folder", from: folder, to: normalizedName(placedTitle(parentOf(folder), name)) };
  }
  return { kind: "file", from: doc, to: renamedPath(doc, name) };
}

/// Il nome che la pagina `doc` prende rinominata col titolo `name`: l'ultimo
/// pezzo del percorso nuovo (`Archivio/Nuova` → `Nuova`), e per la pagina di
/// una cartella il nome della cartella.
export function renamedPageName(doc: string, name: string): string {
  return pageName(renamedPagePath(doc, name));
}

/// Il documento che la pagina `doc` diventa rinominata col titolo `name`: il
/// file nuovo, o per la pagina di una cartella la pagina della cartella nuova.
export function renamedPagePath(doc: string, name: string): string {
  const target = pageRenameTarget(doc, name.trim());
  return target.kind === "folder" ? `${target.to}/${FOLDER_PAGE_STEM}.md` : target.to;
}

/// Una rinomina riuscita che sa quanti link che nominavano la pagina ha
/// aggiornato.
export interface RenamedPage {
  readonly links: number;
}

/// Rinomina la pagina `doc` col titolo `name`. Torna `null` se è andata (o se
/// non c'era niente da fare) senza un conto dei link, [`RenamedPage`] se è
/// andata e il vault ha contato i link aggiornati, altrimenti la frase che
/// dice perché no.
export async function renamePage(doc: string, name: string): Promise<string | RenamedPage | null> {
  const typed = name.trim();
  if (typed === "" || typed === pageName(doc).trim()) return null;
  const target = pageRenameTarget(doc, typed);
  if (target.to === target.from) return null;
  const fault = nameFault(target.to, "new");
  if (fault !== null) return t("explorer.bad_name", { name: typed, reason: t(NAME_FAULT[fault]) });
  // La rinomina riscrive i collegamenti entranti, cioè altri file: il testo
  // non salvato va messo in salvo prima.
  const pending = await flushPendingSave();
  if (pending.length > 0) return t("document.unsaved_blocks", { doc: pending.join(", ") });
  if (target.kind === "folder") {
    try {
      await renameFolder(target.from, target.to);
    } catch (error) {
      return t("explorer.folder_rename_failed", { folder: target.from, to: target.to, reason: errorText(error) });
    }
    return null;
  }
  try {
    const outcome = await renameKeepingBuffer(target.from, target.to);
    if (outcome.kind === "collision") {
      return t("explorer.rename_failed", { doc: target.from, to: target.to, reason: t("explorer.destination_open") });
    }
    return outcome.links === undefined ? null : { links: outcome.links };
  } catch (error) {
    return t("explorer.rename_failed", { doc: target.from, to: target.to, reason: errorText(error, "specie") });
  }
}

/// «Nuova sottopagina» dalla testata dei Blocchi (K7): mette in salvo il testo,
/// poi il comando del vault sposta la pagina in `X/_index` se serve e crea la
/// nota. Torna `null` se è andata — l'esito lo dice un avviso con «Annulla» —
/// altrimenti la frase che dice perché no.
export async function newSubpage(doc: string, name: string): Promise<string | null> {
  const visit = vaultVisit();
  const typed = name.trim();
  const fault = nameFault(typed, "new");
  if (fault !== null || typed.includes("/")) {
    return t("explorer.bad_name", { name: typed, reason: t(fault ? NAME_FAULT[fault] : "name_fault.slash") });
  }
  const pending = await flushPendingSave();
  if (pending.length > 0) return t("document.unsaved_blocks", { doc: pending.join(", ") });
  try {
    const outcome = await createSubpage(doc, typed);
    if (outcome.notify) {
      const undo = outcome.undo;
      notify(outcome.notify, "info", undo === null ? undefined : {
        label: t("app.undo"),
        run: () => void undoLastOperation(visit, undo).catch((error: unknown) =>
          notify(undoFailed("trash.undo_failed", undo, error), "guasto")),
      });
    }
  } catch (error) {
    return t("explorer.subpage_failed", { name: typed, reason: errorText(error) });
  }
  return null;
}
