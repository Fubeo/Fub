// L'esploratore: dove si rilascia, spostare in una cartella, importare da fuori.
import { expandAfterGesture, state, treeGestureHolds, treeOfOpenVault, vaultVisit } from "../state/store";
import { importIntoVault, moveNotes, refreshDocuments } from "../state/vault";
import { carriesFiles, pickedFiles, readDropped, type Dropped } from "../ui/vault-transfer";
import { childName, parentOf } from "../rules/organizer";
import { documentSessions, renameKeepingBuffer, renameManyKeepingBuffers } from "../state/document-session";
import type { CommandOutcome } from "../host/contract";
import { errorText } from "../host/errors";
import { t } from "../i18n/strings";
import { notify } from "../ui/notify";
import type { Lifetime } from "../ui/lifetime";
import {
  drag,
  entry,
  fileListEl,
  filesTitleEl,
  refreshFromKernel,
  selection,
} from "./explorer";
import { cancelHoverOpen, scheduleHoverOpen } from "./explorer-hover";
import { ensureSaved, moveFolderInto, notifyMoved, undoGesture } from "./explorer-entries";
import { folderRowOf } from "./explorer-rows";

/// Che gesto sarebbe lasciar cadere qui? `before`/`after` = riordino tra
/// fratelli dello stesso tipo; `into` = nota dentro una cartella (di un'altra
/// cartella); null = niente da fare.
export function dropGesture(
  row: HTMLElement,
  path: string,
  kind: "note" | "folder",
  e: DragEvent,
): "before" | "after" | "into" | null {
  if (!drag || drag.path === path) return null;
  const siblings = drag.kind === kind && drag.parent === parentOf(path);
  // Una cartella entra in un'altra, ma non in sé stessa né in una sua figlia.
  const ownSubtree = drag.group.some((each) => path === each || path.startsWith(`${each}/`));
  const inside = kind === "folder" && drag.parent !== path && !ownSubtree;
  // `offsetY` sarebbe relativo all'elemento più interno sotto il cursore (uno
  // span, magari): la frazione va calcolata sulla riga intera.
  const box = row.getBoundingClientRect();
  const y = (e.clientY - box.top) / box.height;
  if (inside && (!siblings || (y > 0.3 && y < 0.7))) return "into";
  if (siblings) return y < 0.5 ? "before" : "after";
  return null;
}

export function clearDropMarks(): void {
  document
    .querySelectorAll(".drop-before, .drop-after, .drop-into")
    .forEach((el) => el.classList.remove("drop-before", "drop-after", "drop-into"));
}

/// Sposta una nota dentro un'altra cartella (drag "into", voce di menu o
/// tastiera): stesso rename del kernel, quindi stesso flush preventivo — un
/// buffer sporco coprirebbe la riscrittura dei wikilink — e progresso sulla
/// riga (U11) con no-op sul secondo invio.
export const moving = new Set<string>();

/// Se `folder` si sta spostando, da sola o dentro una cartella che la contiene.
export function folderMoving(folder: string): boolean {
  return [...moving].some((path) => folder === path || folder.startsWith(`${path}/`));
}

async function moveIntoFolder(id: string, folderPath: string, visit: number | null): Promise<void> {
  const to = folderPath ? `${folderPath}/${childName(id)}` : childName(id);
  if (to === id || moving.has(id)) return;
  if (await ensureSaved(visit)) return;
  const moved = await moveNote(id, folderPath);
  const folder = folderPath || t("explorer.root");
  if (typeof moved === "string") {
    notify(t("explorer.move_failed", { doc: id, folder, reason: moved }), "guasto");
    return;
  }
  // Lo stesso avviso, con lo stesso Annulla, dello spostamento di una
  // cartella (UX-045). Un esito a metà l'ha già detto la rinomina, come guasto.
  if (!moved?.partial) notifyMoved(moved ?? undefined, t("explorer.note_moved", { doc: id, to }));
  expandAfterGesture(visit, folderPath);
  await refreshDocuments();
}

/// Lo spostamento di una nota, senza avvisi: l'esito del kernel se è al
/// posto nuovo (`null` se c'era già, o se il kernel non l'ha detto),
/// altrimenti il motivo per cui è rimasta dov'era. Chi chiama ha già messo
/// in salvo i buffer, e lo dice lui.
async function moveNote(id: string, folderPath: string): Promise<CommandOutcome | null | string> {
  const to = folderPath ? `${folderPath}/${childName(id)}` : childName(id);
  if (to === id) return null;
  if (moving.has(id)) return t("explorer.move_in_flight");
  moving.add(id);
  markMoving(id, true);
  try {
    const outcome = await renameKeepingBuffer(id, to);
    return outcome.kind === "collision" ? t("explorer.destination_open") : outcome.command ?? null;
  } catch (e) {
    return errorText(e);
  } finally {
    moving.delete(id);
    markMoving(id, false);
  }
}

/// Più note nella stessa cartella (la scelta dell'albero, il trascinamento di
/// una scelta, «In una cartella nuova»): **un comando solo** (`note.move`),
/// cioè un lotto e un ridisegno, non una rinomina per nota (IMP-3804). Le
/// sessioni aperte restano sospese finché il comando non torna, poi seguono il
/// path nuovo. Alla fine un avviso dice quante sono arrivate e, per nome e col
/// loro perché, quali sono rimaste: nessuna resta indietro in silenzio, e
/// nessuna si perde, perché una nota che non si sposta è ancora dov'era.
export async function moveNotesInto(ids: readonly string[], folderPath: string, visit = vaultVisit()): Promise<void> {
  if (ids.length === 0) return;
  if (ids.length === 1) {
    await moveIntoFolder(ids[0]!, folderPath, visit);
    return;
  }
  if (await ensureSaved(visit)) return;
  const folder = folderPath || t("explorer.root");
  const notes = [...new Set(ids)];
  const target = (id: string) => (folderPath ? `${folderPath}/${childName(id)}` : childName(id));
  // Chi è già nella cartella non si sposta e non si conta; chi troverebbe il
  // posto preso da un documento aperto resta, come nello spostamento di una nota.
  const staying: Staying[] = [];
  const pairs: (readonly [string, string])[] = [];
  for (const id of notes) {
    const to = target(id);
    if (to === id) continue;
    if (moving.has(id)) staying.push({ id, reason: t("explorer.move_in_flight") });
    else if (documentSessions.destinationOpen(id, to)) staying.push({ id, reason: t("explorer.destination_open") });
    else pairs.push([id, to]);
  }
  if (pairs.length + staying.length === 0) return;
  const progress = notify(t("explorer.moving_many", { n: String(pairs.length + staying.length), folder }));
  for (const [id] of pairs) {
    moving.add(id);
    markMoving(id, true);
  }
  let outcome: CommandOutcome | null = null;
  try {
    if (pairs.length) {
      await renameManyKeepingBuffers(pairs, async () => {
        const moved = await moveNotes(pairs.map(([id]) => id), folderPath);
        outcome = moved;
        return (moved.partial?.failures ?? []).flatMap((each) => (each.subject === null ? [] : [each.subject]));
      });
    }
  } catch (e) {
    notify(t("explorer.move_many_failed", { folder, reason: errorText(e) }), "guasto");
    return;
  } finally {
    for (const [id] of pairs) {
      moving.delete(id);
      markMoving(id, false);
    }
    progress.withdraw();
    expandAfterGesture(visit, folderPath);
  }
  tell(outcome, pairs.length + staying.length, staying, folder);
}

/// Una nota rimasta dov'era, e perché.
interface Staying {
  readonly id: string;
  readonly reason: string;
}

/// Le note coi collegamenti da guardare, dall'effetto di `note.move`.
function unrewrittenLinks(outcome: CommandOutcome | null): string[] {
  const effect = outcome?.effect;
  if (effect?.kind !== "custom" || effect.ns !== "fub.notes.moved") return [];
  const links = (effect.payload as { links?: unknown } | null)?.links;
  return Array.isArray(links) ? links.filter((id): id is string => typeof id === "string") : [];
}

/// L'avviso di uno spostamento di molte note: quante sono arrivate e, se
/// qualcuna è rimasta, quali e perché, raggruppate per motivo. L'annullamento
/// riporta indietro quelle arrivate.
function tell(outcome: CommandOutcome | null, total: number, staying: readonly Staying[], folder: string): void {
  const refused = [
    ...staying,
    ...(outcome?.partial?.failures ?? []).map((each) => ({
      id: each.subject ?? "",
      reason: errorText(each.error, "specie"),
    })),
  ];
  const undo = undoGesture(outcome?.undo);
  if (refused.length === 0) {
    notify(outcome?.notify ?? t("explorer.moved_many", { n: String(total), folder }), "info", undo);
    return;
  }
  const byReason = new Map<string, string[]>();
  for (const { id, reason } of refused) byReason.set(reason, [...(byReason.get(reason) ?? []), id]);
  const list = [...byReason].map(([reason, names]) => `${names.join(", ")}: ${reason}`).join("; ");
  const said = t("explorer.moved_some", { done: String(total - refused.length), n: String(total), folder, list });
  // La frase del kernel, che qui non si mostra, nominava anche i collegamenti
  // non riscritti: si dicono in coda.
  const links = unrewrittenLinks(outcome);
  notify(links.length ? `${said}. ${t("explorer.moved_links", { notes: links.join(", ") })}` : said, "guasto", undo);
}

/// Progresso dello spostamento sulla riga (U11): `aria-busy` finché il rename
/// è in volo, tolto alla fine anche su errore.
export function markMoving(id: string, busy: boolean): void {
  const li = entry(id);
  const row = li?.querySelector<HTMLElement>(":scope > .tree-row");
  if (busy) row?.setAttribute("aria-busy", "true");
  else {
    for (const stale of fileListEl.querySelectorAll<HTMLElement>('[aria-busy="true"]')) {
      const owner = stale.closest("li");
      if (owner instanceof HTMLElement && owner.dataset.path === id) stale.removeAttribute("aria-busy");
    }
  }
}

/// Sposta ciò che si trascina dentro una cartella: la voce presa o, se era
/// nella scelta, tutte le scelte, con lo stesso comando del menu. Una cartella non entra in sé stessa né in una figlia: la si salta.
export async function moveGroupInto(dragged: NonNullable<typeof drag>, folder: string): Promise<void> {
  // Come i gesti della barra: le note trascinate escono dalla scelta quando
  // partono, non quando arrivano, o la fine di uno spostamento lungo
  // cancellerebbe la scelta fatta nel frattempo (IMP-1803).
  if (dragged.group.length > 1) selection?.clear();
  const visit = vaultVisit();
  const notes: string[] = [];
  for (const path of dragged.group) {
    if (path === folder || folder.startsWith(`${path}/`) || parentOf(path) === folder) continue;
    if (folderRowOf(path) || (path === dragged.path && dragged.kind === "folder")) await moveFolderInto(path, folder, visit);
    else notes.push(path);
  }
  await moveNotesInto(notes, folder, visit);
}

/// La cartella che riceve un rilascio da fuori sotto `target`: la cartella
/// stessa se è la sua riga, la madre se è una nota o un file, la radice
/// visibile (vault o spazio attivo) altrimenti.
function outsideTarget(target: EventTarget | null): string {
  const row = target instanceof Element ? target.closest<HTMLElement>(".tree-row") : null;
  const path = row?.closest<HTMLElement>("li[data-path]")?.dataset.path ?? row?.dataset.path;
  if (!row || path === undefined) return state.activeSpace ?? "";
  return row.classList.contains("folder") ? path : parentOf(path);
}

/// File e cartelle del sistema lasciati cadere sull'albero o sul titolo del
/// pannello. Una cartella chiusa sotto il cursore si apre dopo una sosta, come
/// per un trascinamento interno.
export function wireOutsideDrops(lifetime: Lifetime): void {
  const over = (e: DragEvent) => {
    if (drag || !carriesFiles(e.dataTransfer)) return;
    e.preventDefault();
    e.dataTransfer!.dropEffect = "copy";
    const folder = e.currentTarget === filesTitleEl ? state.activeSpace ?? "" : outsideTarget(e.target);
    clearDropMarks();
    const row = folder ? folderRowOf(folder) : null;
    (row ?? filesTitleEl).classList.add("drop-into");
    // La sosta vale finché il trascinamento da fuori resta sull'albero:
    // `leave` e `drop` la spengono. Non è un trascinamento interno, quindi la
    // condizione di `hoverOpen` (`drag` in corso) qui la scarterebbe sempre.
    if (row && !state.expanded.has(folder)) {
      scheduleHoverOpen(folder, () => drag === null, () => void refreshFromKernel(true));
    } else {
      cancelHoverOpen();
    }
  };
  const drop = async (e: DragEvent) => {
    if (drag || !carriesFiles(e.dataTransfer)) return;
    e.preventDefault();
    cancelHoverOpen();
    clearDropMarks();
    filesTitleEl.classList.remove("drop-into");
    const folder = e.currentTarget === filesTitleEl ? state.activeSpace ?? "" : outsideTarget(e.target);
    const visit = visitOfTree();
    let dropped: Dropped;
    try {
      dropped = await readDropped(e.dataTransfer!);
    } catch (error) {
      notify(t("explorer.import_failed", { reason: errorText(error) }), "guasto");
      return;
    }
    await importHere(dropped, folder, visit);
  };
  const leave = (e: DragEvent) => {
    const into = e.relatedTarget instanceof Node ? e.relatedTarget : null;
    if (into && (fileListEl.contains(into) || filesTitleEl.contains(into))) return;
    clearDropMarks();
    filesTitleEl.classList.remove("drop-into");
    cancelHoverOpen();
  };
  for (const target of [fileListEl, filesTitleEl]) {
    lifetime.listen(target, "dragover", over);
    lifetime.listen(target, "dragleave", leave);
    lifetime.listen(target, "drop", (e) => void drop(e));
  }
}

/// La permanenza a cui appartiene l'albero sullo schermo; `null` mentre si
/// lascia un vault, o finché si vedono ancora le cartelle di quello di prima.
function visitOfTree(): number | null {
  return treeOfOpenVault() ? vaultVisit() : null;
}

/// Il selettore dei file del sistema, per chi non trascina: «Importa file…»
/// sceglie dei file, «Importa una cartella…» una cartella intera.
export function pickImport(folder: string, wholeFolder: boolean): void {
  const visit = visitOfTree();
  const input = document.createElement("input");
  input.type = "file";
  input.multiple = true;
  if (wholeFolder) input.webkitdirectory = true;
  input.addEventListener("change", () => {
    if (input.files?.length) void importHere(pickedFiles(input.files), folder, visit);
  }, { once: true });
  input.click();
}

/// Importa e racconta: quante voci sono entrate e, una per una, quelle che
/// non sono entrate col loro perché. `visit` è la permanenza del gesto: se
/// intanto si è aperto un altro vault, `folder` era una cartella di quello di
/// prima e non entra niente.
async function importHere(dropped: Dropped, folder: string, visit: number | null): Promise<void> {
  if (!dropped.files.length && !dropped.folders.length && !dropped.unreadable?.length) return;
  if (!treeGestureHolds(visit)) {
    notify(t("explorer.import_other_vault"), "guasto");
    return;
  }
  let outcome;
  try {
    outcome = await importIntoVault(dropped, folder);
  } catch (error) {
    notify(t("explorer.import_failed", { reason: errorText(error) }), "guasto");
    return;
  }
  expandAfterGesture(visit, folder);
  const where = folder || t("explorer.root");
  if (outcome.imported.length) {
    notify(t("explorer.imported", { count: String(outcome.imported.length), folder: where }), "info");
  }
  if (outcome.skipped.length) {
    const list = outcome.skipped.map((each) => `${each.name}: ${each.reason}`).join("; ");
    notify(t("explorer.import_skipped", { count: String(outcome.skipped.length), list }), "guasto");
  }
  await refreshFromKernel(true);
}
