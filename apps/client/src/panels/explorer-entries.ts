// L'esploratore: copiare, incollare, creare, rinominare, spostare e cestinare note e cartelle.
import { revealSidePanel } from "../ui/side-panels";
import { settings } from "../host/query";
import { COMMANDS, type CommandOutcome, type Undo } from "../host/contract";
import { expandAfterGesture, saveActiveSpace, saveExpanded, state, treeGestureHolds, vaultVisit } from "../state/store";
import {
  createFolder,
  duplicateNote,
  openVaultRoot,
  renameFolder,
  trashFolder,
  undoLastOperation,
  useAsFolderPage,
} from "../state/vault";
import { undoFailed } from "../state/undo-failed";
import { confirm } from "../platform/confirm";
import { childName, pageName, parentOf } from "../rules/organizer";
import { type MenuItem } from "../ui/menu";
import { showPanel } from "./sidebar";
import { writeClipboardText } from "../platform/clipboard";
import { searchFor } from "../state/search-port";
import { openDocument } from "../state/document-controller";
import { declareField } from "../state/open-fields";
import { newNoteInActiveSpace } from "../state/new-note";
import { loadOrganization } from "../state/organization";
import { newEntryPlace } from "../state/new-place";
import { addBookmark, bookmarkTitle, type BookmarkTarget } from "../state/bookmarks";
import {
  flushPendingSave,
  renameKeepingBuffer,
  type RenameResult,
} from "../state/document-session";
import { keptExtension, placedTitle, renamedPath as renamedPagePath } from "../state/page-rename";
import { errorText } from "../host/errors";
import { FOLDER_PAGE_STEM, isFolderPage, nameFault, normalizedName } from "../rules/mirrored";
import { quotedValue } from "../rules/search-syntax";
import { t } from "../i18n/strings";
import { notify } from "../ui/notify";
import { setTooltip } from "../ui/tooltip";
import { nameFaultText } from "../ui/name-fault";
import { composingKey } from "../kit/ime";
import {
  FILES_CONFIRM_TRASH,
  entry,
  fileListEl,
  levelWindows,
  newNoteEl,
  refreshFromKernel,
  reopenRename,
  selection,
  startRename,
} from "./explorer";
import { folderRowOf } from "./explorer-rows";
import { markMoving, moving } from "./explorer-drag";
import { keepInTree, leftByHand, problemOf, showNameProblem } from "./explorer-rename-field";

/// I file copiati con Ctrl-C, ciascuno col vault da cui viene: un incolla in
/// un altro vault non troverebbe l'originale.
export let copied: { vault: string | undefined; id: string }[] = [];

/// Le voci scelte se `id` è fra loro, altrimenti `id` da solo.
export function pickedOr(id: string): string[] {
  const picked = selection?.paths() ?? [];
  return picked.includes(id) ? picked : [id];
}

/// Il modulo di «Nuova cartella» della palette (`folder.create`): il campo
/// dell'albero, nella cartella dove nasce un file nuovo
/// (`state/new-place.ts`). Un `path` già scritto dice cartella e nome.
export function folderForm(prefill: Readonly<Record<string, string>>): void {
  const path = (prefill.path ?? "").split("/").filter((part) => part.trim() !== "").join("/");
  if (path === "") startNewFolder(newEntryPlace());
  else startNewFolder(parentPath(path), path.slice(path.lastIndexOf("/") + 1));
}

export function parentPath(path: string): string {
  const slash = path.lastIndexOf("/");
  return slash < 0 ? "" : path.slice(0, slash);
}

/// Copia: niente si scrive finché non si incolla.
export function copyEntries(ids: string[]): void {
  if (ids.length === 0) return;
  const vault = openVaultRoot();
  copied = ids.map((id) => ({ vault, id }));
  notify(t("explorer.copied", { count: String(ids.length) }), "info");
}

/// Incolla nella cartella: ogni file è una copia dei suoi byte, col nome
/// dell'originale se lì è libero. Uno che non riesce non ferma gli altri, e
/// tutti vanno nel vault del gesto, anche se intanto la finestra ne apre un altro.
/// La copia è dei byte sul disco: prima si mette in salvo il testo, e di un file
/// che non si salva non nasce una copia rimasta indietro.
export async function pasteEntries(folder: string): Promise<void> {
  const vault = openVaultRoot();
  const ids = copied.filter((entry) => entry.vault === vault).map((entry) => entry.id);
  if (ids.length === 0) return;
  const unsaved = await flushPendingSave();
  for (const id of ids) {
    if (unsaved.includes(id)) {
      notify(t("document.unsaved_blocks", { doc: id }), "guasto");
      continue;
    }
    try {
      await duplicateNote(id, folder, vault);
    } catch (error) {
      notify(t("explorer.paste_failed", { name: childName(id), reason: errorText(error) }), "guasto");
    }
  }
}

/// Duplica il file e apre la copia: il nome libero lo sceglie il kernel. Come
/// incollando, la copia nasce col testo che si vede.
export async function duplicateEntry(id: string): Promise<void> {
  const visit = vaultVisit();
  const unsaved = await flushPendingSave();
  if (!treeGestureHolds(visit)) return;
  if (unsaved.includes(id)) {
    notify(t("document.unsaved_blocks", { doc: id }), "guasto");
    return;
  }
  try {
    const copy = await duplicateNote(id);
    if (copy) await openDocument(copy);
  } catch (error) {
    notify(t("explorer.duplicate_failed", { reason: errorText(error) }), "guasto");
  }
}

/// «Segnalibro» dal menu di una riga.
export async function bookmarkEntry(target: BookmarkTarget, path: string): Promise<void> {
  const title = bookmarkTitle(path);
  if (await addBookmark(title, target)) notify(t("bookmarks.saved"), "info");
  else notify(t("bookmarks.save_failed"), "guasto");
}

/// Il percorso della voce relativo al vault, negli appunti. L'esito si dice
/// sempre, come dal menu della scheda: dopo una copia rifiutata si incollerebbe
/// il testo di prima credendolo il percorso.
export async function copyPath(path: string): Promise<void> {
  await writeClipboardText(path).then(
    () => notify(t("tabmenu.path_copied", { path }), "info"),
    () => notify(t("tabmenu.copy_failed"), "guasto"),
  );
}

/// Porta nel pannello Cerca una domanda ristretta alla cartella.
export function searchInFolder(path: string): void {
  revealSidePanel("sidebar");
  showPanel("search");
  searchFor(`folder:${quotedValue(path)} `);
}

export async function newNote(folder: string | null = state.activeSpace): Promise<void> {
  // Il gesto è quello di ogni shell (`state/new-note.ts`): coi tipi nel vault
  // chiede prima il tipo, nel menu sotto «Nuova nota» (E5).
  const visit = vaultVisit();
  await newNoteInActiveSpace({
    anchor: newNoteEl,
    folder,
    beforeOpen: () => {
      if (folder && !state.expanded.has(folder)) expandAfterGesture(visit, folder);
    },
  });
}

/// Una cartella nuova dentro `parent` ("" è la radice): un campo in cima al
/// livello, lo stesso gesto della rinomina in posto.
///
/// Il nome passa dal kernel (`folder.create`) e non da una regola della shell:
/// recinto, nomi riservati e collisioni hanno un giudice solo, e il rifiuto
/// arriva come errore tipizzato da mostrare. Il campo resta finché il comando
/// non risponde, così un secondo Invio non parte due volte.
///
/// È anche il modulo di `folder.create` per la palette (`folderForm`): un
/// nome in un campo è un passo solo, senza l'anteprima di un comando che
/// tocca il vault, perché una cartella vuota nuova non cambia niente che ci
/// sia già.
export function startNewFolder(parent: string, name = ""): void {
  // Il campo vive nell'albero: con il pannello chiuso, o su Cerca, finirebbe
  // in una lista nascosta e resterebbe appeso (il menu File lo apre da ovunque).
  revealSidePanel("sidebar");
  showPanel("files");
  // Un nome rifiutato aspetta ancora: prima si corregge quello.
  const waiting = [...fileListEl.querySelectorAll<HTMLInputElement>("input.new-folder")].find((each) => !each.disabled && each.value.trim() !== "");
  if (waiting) return waiting.focus();
  const field = document.createElement("input");
  field.className = "new-folder";
  field.setAttribute("aria-label", t("explorer.new_folder"));
  field.placeholder = t("explorer.new_folder");
  field.value = name;
  const holderRow = (): Element | null => (parent ? entry(parent)?.querySelector(":scope > .tree-row") : null) ?? null;
  // Una cartella che adesso non ha una riga (lo spazio aperto, un gruppo chiuso)
  // ha il campo in cima all'elenco.
  const space = state.activeSpace;
  const visit = vaultVisit();
  const inside = holderRow() !== null;
  const put = (): boolean => {
    const holder = holderRow();
    if (visit !== vaultVisit() || (inside ? !holder : space !== state.activeSpace)) return false;
    if (holder) holder.after(field);
    else fileListEl.prepend(field);
    const said = problemOf(field);
    if (said) field.after(said);
    return true;
  };
  // La voce dell'albero da cui è partito il gesto, se il fuoco era lì.
  const active = document.activeElement;
  const origin = active instanceof HTMLElement && fileListEl.contains(active) ? active.closest<HTMLElement>('li[role="treeitem"]') : null;
  put();
  field.focus();

  let closed = false;
  // Un clic altrove crea la cartella, e chiudendo Fub pure, come la rinomina in
  // posto (`explorer-rename-field.ts`): solo Esc lascia perdere. Un nome
  // rifiutato resta nel campo, con la ragione, e chi chiude si ferma lì.
  const typed = (): boolean => field.value.trim() !== "" && field.value.trim() !== name.trim();
  let writing: Promise<void> | null = null;
  let refused = "";
  const undeclare = declareField({
    name: () => t("explorer.new_folder"),
    at: () => field,
    holds: () => writing !== null || (field.isConnected && typed()),
    text: () => (writing ? null : field.value),
    mark: () => writing,
    commit: async () => {
      await write();
      if (closed) return;
      field.focus();
      throw new Error(refused);
    },
  });
  // Un ridisegno dell'albero rimette il campo dov'era (`keepFields`). Se la sua
  // cartella non c'è più, il nome scritto si dice; una scrittura già partita
  // finisce, e la ragione di un rifiuto diventa un avviso.
  const release = keepInTree({
    input: field,
    put,
    lost: () => {
      if (writing) return;
      if (visit === vaultVisit() && typed()) {
        notify(t("explorer.new_folder_lost", { folder: `${parent ? `${parent}/` : ""}${field.value.trim()}` }), "guasto");
      }
      close();
    },
  });
  /// La scrittura in corso, o quella che parte adesso.
  const write = (): Promise<void> => writing ??= confirm().finally(() => { writing = null; });
  /// Toglie la frase del nome rifiutato, se c'è.
  let clearProblem: (() => void) | null = null;
  /// Esc o un nome vuoto rendono il fuoco all'albero (UX-203):
  /// alla voce da cui si era partiti, se no alla cartella che avrebbe
  /// accolto la nuova, se no alla voce che il Tab trova entrando. Senza, il
  /// campo tolto lasciava il fuoco a `body`. Un clic altrove (`blur`) lo
  /// lascia dove il clic l'ha messo.
  const giveBack = (): void => {
    const row = (origin?.isConnected ? origin : null)
      ?? (parent ? entry(parent) : undefined)
      ?? fileListEl.querySelector<HTMLElement>('li[role="treeitem"][tabindex="0"]')
      ?? fileListEl.querySelector<HTMLElement>('li[role="treeitem"]');
    row?.focus({ preventScroll: true });
  };
  const close = (restore = false) => {
    if (closed) return;
    closed = true;
    // Prima il fuoco, poi via il campo: il `blur` che ne nasce trova il campo
    // già chiuso, e non c'è un istante col fuoco su `body`. Il campo
    // disabilitato durante il comando l'ha già perso: è su `body`.
    if (restore && focusIsLost()) giveBack();
    clearProblem?.();
    undeclare();
    release();
    field.remove();
  };
  const focusIsLost = (): boolean => {
    const now = document.activeElement;
    return now === null || now === field || now === document.body;
  };
  const confirm = async () => {
    if (closed || field.disabled) return;
    const name = field.value.trim();
    if (!name) return close(true);
    clearProblem?.();
    field.disabled = true;
    const wanted = parent ? `${parent}/${name}` : name;
    try {
      await createFolder(wanted);
      if (parent && !state.expanded.has(parent)) expandAfterGesture(visit, parent);
      close();
      await refreshFromKernel(true);
      // La cartella nata prende il fuoco, se nessun altro l'ha preso intanto.
      if (focusIsLost()) entry(wanted)?.focus({ preventScroll: true });
    } catch (e) {
      const problem = t("explorer.new_folder_failed", { folder: wanted, reason: errorText(e) });
      refused = problem;
      // La cartella che lo conteneva può essere sparita intanto: resta l'avviso.
      if (!field.isConnected) {
        close();
        notify(problem, "guasto");
        return;
      }
      // Il nome scritto è la cosa da correggere: il campo resta, con la frase
      // sotto, come nella rinomina.
      const back = focusIsLost();
      field.disabled = false;
      clearProblem = showNameProblem(field, field, problem);
      if (!back) return;
      field.focus();
      field.select();
    }
  };
  field.addEventListener("keydown", (e) => {
    // Invio ed Esc della composizione scelgono il candidato, non il nome.
    if (composingKey(e)) return;
    if (e.key === "Enter") void write();
    else if (e.key === "Escape") close(true);
  });
  field.addEventListener("blur", () => {
    if (closed || field.disabled || !leftByHand()) return;
    if (typed()) void write();
    else close();
  });
}

/// Una collisione riapre il campo col nome digitato e la frase accanto: il nome
/// è la cosa da correggere, e chiuderlo la farebbe ridigitare.
export function reportRenameCollision(outcome: RenameResult, typed: string): boolean {
  if (outcome.kind !== "collision") return false;
  reopenRename(
    outcome.from,
    typed,
    t("explorer.rename_failed", {
      doc: outcome.from,
      to: outcome.to,
      reason: t("explorer.destination_open"),
    }),
  );
  return true;
}

/// Il path che una rinomina in posto dà alla voce, con la regola del titolo
/// (`placedTitle`, IMP-2800): un nome semplice resta nella cartella, uno «/»
/// in testa o la cartella stessa in testa partono dalla radice. Una nota
/// tiene la sua estensione.
export function renamedPath(from: string, newName: string, folder = false): string {
  if (folder) return normalizedName(placedTitle(parentOf(from), newName));
  return renamedPagePath(from, newName);
}

let extensionCount = 0;

/// L'estensione non si scrive nel campo della rinomina: la rinomina la tiene
/// (`renamedPath`), e il campo lo dice con un suffisso fisso accanto, fuori dal
/// testo (UX-3804). Una cartella e la pagina di una cartella, che rinomina la
/// cartella, non ne hanno. Torna l'id del suffisso, che descrive il campo, o
/// `null` se non c'è.
export function showKeptExtension(input: HTMLInputElement, id: string, folder: boolean): string | null {
  const ext = folder || isFolderPage(id) ? "" : keptExtension(id);
  if (ext === "") return null;
  const suffix = document.createElement("span");
  suffix.className = "tree-rename-ext";
  suffix.id = `rinomina-estensione-${++extensionCount}`;
  suffix.textContent = ext;
  const hint = t("explorer.rename_extension", { ext });
  // Il suggerimento della shell, non un `title` nativo (`native-title.test.ts`).
  setTooltip(suffix, hint);
  suffix.setAttribute("aria-label", hint);
  input.after(suffix);
  input.setAttribute("aria-describedby", suffix.id);
  return suffix.id;
}

/// Dà a un documento il nome scritto nel campo della rinomina.
export async function renameDoc(from: string, newPageName: string, typed?: string): Promise<void> {
  const to = renamedPath(from, newPageName);

  // Il no arriva **prima** del giro IPC (§15.5), e con la stessa regola che il
  // kernel applicherebbe (`rules/mirrored.ts`, legata alla gemella Rust dalla
  // fixture del §6.2). Non è un doppione per comodità: la destinazione di un
  // rename è un nome che *nasce*, e chiederlo al kernel vorrebbe dire un giro
  // IPC, un `PluginError` da leggere e — soprattutto — il campo di testo già
  // chiuso, cioè il nome da ridigitare.
  //
  // `normalizedName` qui sopra non serve più a *giudicare* — dalla 0068 se la
  // calcola `nameFault` — ma a **mandare**: è la forma che verrebbe scritta sul
  // disco (NFC, senza spazi ai bordi dei segmenti), ed è quella che il kernel
  // deve ricevere perché il nome che l'utente rivede sia quello che c'è.
  const failure = nameFault(to, "new");
  if (failure !== null) {
    reopenRename(
      from,
      typed ?? newPageName,
      t("explorer.bad_name", { name: newPageName, reason: nameFaultText(failure) }),
    );
    return;
  }

  // Il rename riscrive i wikilink entranti, cioè file di terzi — e fra questi
  // può esserci il documento aperto. Il buffer va messo in salvo prima, o la
  // riscrittura del kernel finirebbe sotto una copia più vecchia.
  const visit = vaultVisit();
  if (await ensureSaved(visit)) {
    if (treeGestureHolds(visit)) reopenRename(from, typed ?? newPageName);
    return;
  }
  try {
    const outcome = await renameKeepingBuffer(from, to);
    if (reportRenameCollision(outcome, typed ?? newPageName)) return;
  } catch (e) {
    // Su errore il nome precedente resta e l'input si recupera (U11): il campo
    // si riapre col testo digitato, non con un albero già ridisegnato, e la
    // ragione sta accanto al campo.
    reopenRename(from, typed ?? newPageName, t("explorer.rename_failed", { doc: from, to, reason: errorText(e) }));
    return;
  }
  // `currentDoc` lo aggiorna l'evento `document_renamed`: l'identità è il path,
  // e chi la migra è un solo punto.
}

/// Il campo del nome sulla riga di una cartella (F2, contestuale): `false` se la
/// riga non c'è.
export function renameFolderRow(path: string): boolean {
  const row = folderRowOf(path);
  if (!row) return false;
  startRename(row, path, undefined, undefined, true);
  return true;
}

/// Rinomina in posto di una cartella: cambia l'ultimo segmento, la madre resta.
/// Il nome passa dalla stessa regola di un nome che nasce, prima del giro IPC.
export async function renameFolderTo(from: string, newName: string, typed: string): Promise<void> {
  const to = renamedPath(from, newName, true);
  const failure = nameFault(to, "new");
  if (failure !== null) {
    reopenRename(from, typed, t("explorer.bad_name", { name: newName, reason: nameFaultText(failure) }), true);
    return;
  }
  const problem = await moveFolder(from, to, "explorer.folder_rename_failed");
  if (problem !== null) reopenRename(from, typed, problem, true);
}

/// Sposta una cartella dentro un'altra (drag, «Sposta in…»): stesso comando
/// della rinomina, col path intero nuovo.
export async function moveFolderInto(path: string, folderPath: string, visit = vaultVisit()): Promise<void> {
  if (folderPath === path || folderPath.startsWith(`${path}/`)) return;
  const to = folderPath ? `${folderPath}/${childName(path)}` : childName(path);
  const problem = await moveFolder(path, to, undefined, visit);
  if (problem !== null) notify(problem, "guasto");
}

/// `folder.rename`, con ciò che gli serve intorno: i buffer in salvo prima — il
/// kernel riscrive i link entranti di ogni voce che sposta —, il progresso sulla
/// riga, e le cartelle aperte e lo spazio attivo che seguono il path nuovo.
/// Torna il perché di un rifiuto, detto con `failed` (chi rinomina non legge
/// «spostare»), `null` se è andata.
async function moveFolder(
  from: string,
  to: string,
  failed: "explorer.folder_move_failed" | "explorer.folder_rename_failed" = "explorer.folder_move_failed",
  visit = vaultVisit(),
): Promise<string | null> {
  if (to === from || moving.has(from)) return null;
  if (await ensureSaved(visit)) {
    return treeGestureHolds(visit) ? t(failed, { folder: from, to, reason: t("explorer.folder_unsaved") }) : null;
  }
  moving.add(from);
  markMoving(from, true);
  try {
    const outcome = await renameFolder(from, to);
    // Prima l'organizzazione coi path nuovi: con quella vecchia lo spazio
    // attivo, già rinominato, sembrerebbe tolto.
    if (visit === vaultVisit()) await loadOrganization();
    if (visit === vaultVisit()) followFolder(from, to);
    notifyMoved(outcome, t("explorer.folder_moved", { folder: from, to }), visit, childName(to));
  } catch (e) {
    return t(failed, { folder: from, to, reason: errorText(e) });
  } finally {
    moving.delete(from);
    markMoving(from, false);
  }
  expandAfterGesture(visit, parentOf(to));
  await refreshFromKernel(true);
  return null;
}

/// Le cartelle aperte, le finestre dei livelli e lo spazio attivo sono stato
/// della shell scritto per path: una cartella che cambia path se li porta
/// dietro, o l'albero si richiuderebbe sotto le mani di chi l'ha spostata.
function followFolder(from: string, to: string): void {
  const moved = (path: string): string | null =>
    path === from ? to : path.startsWith(`${from}/`) ? `${to}${path.slice(from.length)}` : null;
  for (const path of [...state.expanded]) {
    const next = moved(path);
    if (next === null) continue;
    state.expanded.delete(path);
    state.expanded.add(next);
  }
  for (const [path, size] of [...levelWindows]) {
    const next = moved(path);
    if (next === null) continue;
    levelWindows.delete(path);
    levelWindows.set(next, size);
  }
  saveExpanded();
  const space = state.activeSpace === null ? null : moved(state.activeSpace);
  if (space !== null) {
    state.activeSpace = space;
    saveActiveSpace();
  }
}

/// L'esito di uno spostamento nell'albero, di una nota come di una cartella:
/// la frase del kernel (o `fallback`, se non ne ha una) e «Annulla» quando il
/// kernel sa disfarlo. Un percorso solo, perché lo stesso gesto risponda allo
/// stesso modo qualunque cosa si sposti (UX-045).
export function notifyMoved(outcome: CommandOutcome | undefined, fallback: string, visit = vaultVisit(), name?: string): void {
  notify(outcome?.notify ?? fallback, "info", undoGesture(outcome?.undo, visit, name));
}

/// Il gesto «Annulla» accanto all'esito di un'operazione sulle note, sulle
/// cartelle o su molte note. Come ogni gesto che sposta file, mette prima in
/// salvo il testo scritto nel frattempo: il kernel, rimettendo a posto,
/// riscrive i link entranti, e un buffer sporco li ricoprirebbe (`ensureSaved`).
/// `name` è la cartella da nominare se non riesce: di una nota lo dicono i passi.
export function undoGesture(undo: Undo | null | undefined, visit = vaultVisit(), name?: string): { label: string; run: () => void } | undefined {
  if (!undo) return undefined;
  return {
    label: t("app.undo"),
    // `ensureSaved` tace a permanenza finita: se il vault è già cambiato si va
    // dritti a `undoLastOperation`, così l'avviso dice il perché.
    run: () => void (visit === null || visit !== vaultVisit()
      ? undoLastOperation(visit, undo)
      : ensureSaved(visit).then((blocked) => (blocked ? undefined : undoLastOperation(visit, undo))))
      .catch((error: unknown) => notify(undoFailed("trash.undo_failed", undo, error, name), "guasto")),
  };
}

/// Una cartella nel cestino del vault, con tutto ciò che contiene: si chiede,
/// perché sono molte voci con un gesto solo, finché `files.confirm-trash` non
/// è spenta; un'impostazione che non si legge chiede. Il cestino è quello del
/// vault anche quando `files.trash` sceglie il sistema: è da lì che
/// l'annullamento le riporta tutte insieme.
export async function trashFolderWithConfirm(path: string): Promise<void> {
  const visit = vaultVisit();
  const ask = await settings()
    .then((entries) => entries.find((entry) => entry.spec.key === FILES_CONFIRM_TRASH)?.value !== false)
    .catch(() => true);
  const ok = !ask || await confirm(t("explorer.folder_trash_confirm", { folder: childName(path) }), {
    title: t("explorer.folder_trash_title"),
    okLabel: t("trash.move"),
  }).catch(() => false);
  if (!ok) return;
  if (await ensureSaved(visit)) return;
  try {
    const outcome = await trashFolder(path);
    notify(outcome.notify ?? t("explorer.folder_trashed", { folder: path }), "info", undoGesture(outcome.undo, visit, childName(path)));
  } catch (e) {
    notify(t("explorer.folder_trash_failed", { folder: path, reason: errorText(e) }), "guasto");
    return;
  }
  await refreshFromKernel(true);
}

/// **Il testo non salvato esce prima**, e se non ce la fa l'operazione non parte.
///
/// Vale per i gesti che **spostano un file**: il kernel, muovendo, riscrive
/// anche i wikilink entranti di file di terzi, e un buffer rimasto sporco li
/// ricoprirebbe col testo di prima al salvataggio successivo. Guarda ogni
/// documento appeso e non solo quello mosso, perché quelli riscritti dal kernel
/// sono gli **altri**: chi ha una battuta non salvata in una nota che cita
/// questa è precisamente chi ci rimette.
///
/// Chi legge un documento — aprirne un altro, un'azione di view — continua a
/// chiamare `flushPendingSave` e a proseguire: lì il testo non salvato resta nel
/// suo buffer, che è sporco, e il tentativo dopo riparte da lì.
///
/// Vero anche, senza avviso, se intanto la finestra ha cambiato vault: il gesto
/// nomina file di quello di prima, e un comando partito ora muoverebbe quelli
/// omonimi del nuovo. `visit` è la permanenza in cui il gesto è cominciato, per
/// chi prima di qui ha già aspettato.
export async function ensureSaved(visit = vaultVisit()): Promise<boolean> {
  if (!treeGestureHolds(visit)) return true;
  const pending = await flushPendingSave();
  if (!treeGestureHolds(visit)) return true;
  if (pending.length === 0) return false;
  notify(t("document.unsaved_blocks", { doc: pending.join(", ") }), "guasto");
  return true;
}

/// `p/X.md` → `p/X/X.md`: la nota diventa la folder note di una cartella nuova
/// col suo nome. I wikilink entranti li riscrive il rename del kernel; icona e
/// pin migrano sull'evento `document_renamed`, come per ogni rename.
///
/// L'estensione non si sceglie: è quella che la nota ha già (`childName`). Prima
/// era `.md` cablata, che avrebbe cambiato formato a una nota per il solo fatto
/// di spostarla in una cartella.
/// «Usa come pagina della cartella», col titolo del comando registrato: c'è se
/// il comando c'è, e soltanto per una nota dentro una cartella che non ne è
/// già la pagina (decisione 0229).
export function folderPageAction(id: string): MenuItem[] {
  const spec = state.commandSpecs.find((c) => c.id === COMMANDS.folderPage);
  if (!spec || !parentOf(id) || isFolderPage(id)) return [];
  return [{ label: spec.title, run: () => void makeFolderPage(id, spec.title) }];
}

async function makeFolderPage(id: string, title: string): Promise<void> {
  const visit = vaultVisit();
  if (await ensureSaved(visit)) return;
  try {
    const outcome = await useAsFolderPage(id);
    if (outcome.notify) notify(outcome.notify, "info", undoGesture(outcome.undo, visit));
  } catch (e) {
    notify(`${title}: ${errorText(e)}`, "guasto");
    return;
  }
  void refreshFromKernel(true);
}

export async function convertToFolder(id: string): Promise<void> {
  // Sposta un file esattamente come la rinomina — è una rinomina — e prima non
  // metteva in salvo niente affatto (difetto 0206).
  const visit = vaultVisit();
  if (await ensureSaved()) return;
  const stem = pageName(id);
  const dir = parentOf(id);
  const folderPath = dir ? `${dir}/${stem}` : stem;
  // La nota diventa la **pagina** della cartella nuova, `_index` con la sua
  // estensione (decisione 0229): così la cartella si chiama come lei e i link
  // `[[Nome]]` la trovano ancora.
  const name = childName(id);
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 ? name.slice(dot) : "";
  try {
    const outcome = await renameKeepingBuffer(id, `${folderPath}/${FOLDER_PAGE_STEM}${ext}`);
    if (outcome.kind === "collision") {
      notify(t("explorer.to_folder_failed", { doc: id, reason: t("explorer.destination_open") }), "guasto");
      return;
    }
  } catch (e) {
    notify(t("explorer.to_folder_failed", { doc: id, reason: errorText(e) }), "guasto");
    return;
  }
  expandAfterGesture(visit, folderPath);
  void refreshFromKernel(true);
}
