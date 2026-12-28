// Ciò che la shell dà ai documenti Word per uscire dal file (`editors/documenti/ports.ts`): le immagini e i
// disegni del vault, le note e le pagine web dei link.
import type { DocShellPorts, NoteLink } from "../editors/documenti/ports";
import { mediaKindOfId } from "../editors/media/media-types";
import { resolvedReference } from "../host/query";
import { t } from "../i18n/strings";
import { pageName } from "../rules/organizer";
import { openWebLink } from "../ui/web-viewer";
import { linkedPdfPage, openDocumentBeside } from "./document-controller-open";
import { reveal } from "./document-controller-modes";
import { leavesFocused } from "./leave-pane";
import { drawingImages, pickDrawingImage, pickVaultDrawing, vaultDrawings } from "./document-controller-ports";
import { createNote, folderOfNote } from "./vault";

/// Apre accanto ciò che il link nomina, per nome o per percorso. Una nota che
/// non c'è nasce vuota dove nascono le note di `from`; un file di un altro
/// tipo che non c'è resta un errore: una nota col suo nome non lo sostituisce.
async function openNote(link: NoteLink, from: string): Promise<boolean> {
  const { page, heading, block, path } = link;
  const target = (await resolvedReference({ kind: "wiki", value: { page, heading, block } }, from))
    ?? (await resolvedReference({ kind: "path", value: path }, from));
  if (target) {
    const pdfPage = linkedPdfPage(target.doc, heading);
    const opened = await openDocumentBeside(target.doc, "row", pdfPage === null ? {} : { page: pdfPage });
    if (opened && target.at) await reveal(target.doc, { span: target.at.span });
    return false;
  }
  // Prima di creare: se il campo in cui si scrive tiene del testo, si resta lì.
  if (!await leavesFocused()) return false;
  const name = page.replace(/\.md$/i, "");
  const created = namesNote(name) ? await createNote(name, await folderOfNote(from)) : null;
  if (created === null) throw new Error(t("preview.target_missing"));
  await openDocumentBeside(created, "row");
  return true;
}

/// Se `name` può essere una nota da creare: un nome vero, non un file di un altro tipo, né
/// un percorso che esce dalla cartella.
export function namesNote(name: string): boolean {
  if (name.trim() === "" || mediaKindOfId(name) !== "other") return false;
  if (/\.(doc[xm]?|dot[xm]?|rtf|od[tsp]|ot[tsp]|xls[xmb]?|xlt[xm]?|pp[ts][xm]?|pot[xm]?|csv|tsv|canvas|zip)$/i.test(name)) return false;
  return !name.split(/[\\/]/).some((part) => part === ".." || part === ".");
}

export const documentPorts: DocShellPorts = {
  images: { pick: () => pickDrawingImage(), read: (path, from, limit) => drawingImages.read(path, from, limit) },
  drawings: {
    list: async () => (await vaultDrawings()).map((entry) => ({ id: entry.id, name: pageName(entry.id) })),
    pick: pickVaultDrawing,
  },
  links: {
    openNote,
    openWeb(url) {
      if (/^mailto:/i.test(url)) window.open(url, "_blank", "noopener,noreferrer");
      else openWebLink(url, false);
    },
  },
};
