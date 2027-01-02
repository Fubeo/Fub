// Il gestore del documento: le superfici (montarle, metterle da parte,
// riprenderle, seguirne la rinomina, i componenti spenti, i file senza editor).

import { commitBuffer, commitLeaving, Leaving } from "./document-session-held";
import { readsSyntaxForms, setComponentEditors } from "../editors/core/bootstrap";
import { uisForFile } from "../editors/core/component-surfaces";
import { refreshComponents, type Components } from "./components";
import { type EditorSurface, type SurfaceReference } from "../editors/core/registry";
import { draggedEntries, ENTRIES_DRAG_TYPE, NOTE_DRAG_TYPE } from "../ui/drag-types";
import { looksLikeWebShortcut, webShortcut } from "../rules/web-shortcut";
import { pdfIdWithoutFragment } from "../editors/media/pdf-ids";
import { formatBytes, mediaKindOfId } from "../editors/media/media-types";
import { depositFiles, relativeUrl } from "../editors/media/attachment-target";
import { plainProperty } from "../rules/property-value";
import { applyNoteCssClasses } from "../theme/snippets";
import { api } from "../host/ipc";
import { resolvedReference, syntaxForms } from "../host/query";
import { theseDocuments, type SyntaxForm } from "../host/contract";
import { linkPreference } from "./note-links";
import { state } from "./store";
import type { ComponentRefusal, ComponentRow } from "../host/contract";
import {
  documentSessions,
  type DocumentSurface,
  type DocumentSurfaceDescriptor,
  type DocumentSurfaceUpdate,
  type DocumentSurfaceSource,
} from "./document-session";
import type { RefusedText } from "./document-session-contract";
import { type NavigateTarget } from "./document-bridge";
import {
  activateTab,
  activeDoc,
  openIn,
  pane as paneState,
  panesWithDoc,
  panes as layoutPanes,
  sameOverride,
  tabOverride,
  activeTab,
  layout,
  type Layout,
  type Tab,
} from "./layout";
import { coversHeld } from "./leave-pane";
import { handToSystem, openVaultRoot, vaultArg } from "./vault";
import { notify } from "../ui/notify";
import { errorText } from "../host/errors";
import { pageName } from "../rules/mirrored";
import { onLanguage, t } from "../i18n/strings";
import { openLifetime } from "../ui/lifetime";
import { Pane, ParkedFate, ParkedSurface, MAX_PARKED, PARKED_HOST, strays, panes, deps, view, surfaceRegistry } from "./document-controller-state";
import { attachmentDeposit, cardEditors } from "./document-controller-ports";
import { openExport } from "./document-controller-export";
import { synchronize, focusedVisiblyIn, mountsWithoutText } from "./document-controller-draw";
import { openDocument, openWikilink, openFigure } from "./document-controller-open";
import { theme, noteReference, selectedMode, markMode, reveal, followRenameInModes } from "./document-controller-modes";
import { heldReadOnly, heldWhy } from "./document-controller-save";
import { followWidthSteps, unfollowWidthSteps } from "../ui/width-steps";

/// Gli allegati depositati entrano nel documento come rimandi: come si
/// scrivono lo decide la superficie, nella sintassi del suo formato. Torna
/// falso se la nota non è più qui o non si può modificare.
export function insertAttachmentLinks(r: Pane, doc: string, links: readonly string[]): boolean {
  if (r.shown?.k !== "doc" || r.shown.doc !== doc || !r.surface?.insertReferences || heldReadOnly(doc)) return false;
  const references = links.map((link): SurfaceReference => ({ kind: "attachment", link }));
  if (!r.surface.insertReferences(references)) {
    throw new Error(t("errors.document.no_editor"));
  }
  return true;
}

/// Trascinare, rilasciare e incollare file o note: soltanto su una superficie
/// che sa scrivere un rimando nel suo documento.
export function mountDocumentAttachments(r: Pane, doc: string): void {
  const surface = r.surface;
  if (!surface?.insertReferences) return;
  const life = openLifetime();
  r.disposeAttachments = () => life.close();
  const insert = (links: readonly string[]): boolean =>
    (life.closed ? false : insertAttachmentLinks(r, doc, links));
  const fail = (error: unknown) => {
    if (!life.closed) notify(t("document.attachment_failed", { reason: errorText(error) }), "guasto");
  };
  // Un collegamento che l'editor non riesce a scrivere si dice: mai un rifiuto
  // che nessuno ascolta.
  const linkFailed = (error: unknown) => {
    if (!life.closed) notify(t("document.link_drop_failed", { reason: errorText(error) }), "guasto");
  };
  const takes = (): boolean => !life.closed && r.surface === surface && !heldReadOnly(doc);
  const accept = (files: readonly File[]) => {
    if (!takes()) {
      fail(new Error(heldWhy(doc) ?? t("document.attachment_note_closed")));
      return;
    }
    void attachmentDeposit(doc).then((target) => {
      if (takes()) {
        return depositFiles(files, target, insert, takes).then((outcome) => {
          // Gli avvisi del deposito valgono anche se la nota si è chiusa nel
          // frattempo: i file entrati restano nel vault e chi trascina deve
          // sapere quali sono falliti o rimasti senza collegamento.
          if (outcome.refused.length === 1) {
            const { name, error } = outcome.refused[0]!;
            const reason = errorText(error);
            const trimmed = name.trim();
            const detail = trimmed && !reason.includes(trimmed)
              ? (reason ? `${trimmed}: ${reason}` : trimmed)
              : reason;
            notify(t("document.attachment_failed", { reason: detail }), "guasto");
          } else if (outcome.refused.length > 1) {
            notify(t("document.attachments_refused", {
              names: outcome.refused.map((each) => each.name).join(", "),
            }), "guasto");
          }
          if (outcome.unlinked.length > 0) {
            notify(t("document.attachments_unlinked", { names: outcome.unlinked.join(", ") }), "guasto");
          }
          if (outcome.skipped.length > 0) {
            notify(t("document.attachments_skipped", { names: outcome.skipped.join(", ") }), "guasto");
          }
        });
      }
    }).catch(fail);
  };
  life.listen(r.editorEl, "dragover", (event) => {
    const types = event.dataTransfer?.types ?? [];
    if (!types.includes("Files") && !types.includes(NOTE_DRAG_TYPE) && !types.includes(ENTRIES_DRAG_TYPE)) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer!.dropEffect = "copy";
  }, { capture: true });
  life.listen(r.editorEl, "drop", (event) => {
    // Una nota dall'albero diventa un collegamento dove cade, non il suo
    // percorso scritto in chiaro.
    const note = event.dataTransfer?.getData(NOTE_DRAG_TYPE);
    if (note) {
      event.preventDefault();
      event.stopPropagation();
      const { clientX: x, clientY: y } = event;
      void linkPreference().then((preference) => noteReference(doc, note, preference)).then((reference) => {
        if (life.closed || r.surface !== surface) return;
        surface.insertReferences?.([reference], { x, y });
      }).catch(linkFailed);
      return;
    }
    // Più voci, o un file del vault: ogni nota un collegamento, ogni file un
    // rimando relativo al documento che lo riceve, nell'ordine dell'albero.
    const entries = draggedEntries(event.dataTransfer?.getData(ENTRIES_DRAG_TYPE));
    if (entries.length) {
      event.preventDefault();
      event.stopPropagation();
      const { clientX: x, clientY: y } = event;
      // Senza un punto vero (un rilascio sintetico) si scrive al cursore.
      const at = Number.isFinite(x) && Number.isFinite(y) ? { x, y } : undefined;
      void linkPreference().then((preference) => Promise.all(entries.map(async (each): Promise<SurfaceReference> =>
        each.note ? noteReference(doc, each.id, preference) : { kind: "attachment", link: relativeUrl(doc, each.id) },
      ))).then((references) => {
        if (life.closed || r.surface !== surface) return;
        surface.insertReferences?.(references, at);
      }).catch(linkFailed);
      return;
    }
    if (!event.dataTransfer?.files.length) return;
    event.preventDefault();
    event.stopPropagation();
    const files = Array.from(event.dataTransfer.files);
    const shortcuts = files.filter((file) => looksLikeWebShortcut(file.name, file.size));
    if (!shortcuts.length) {
      accept(files);
      return;
    }
    // Un `.webloc` o un `.url` diventa un link alla pagina dove cade; uno che
    // non si legge entra come gli altri file, allegato.
    const { clientX: x, clientY: y } = event;
    const at = Number.isFinite(x) && Number.isFinite(y) ? { x, y } : undefined;
    void Promise.all(shortcuts.map(async (file) => ({ file, link: webShortcut(file.name, await file.text().catch(() => "")) }))).then((read) => {
      if (life.closed || r.surface !== surface) return;
      const links = read.flatMap(({ link }): SurfaceReference[] => (link ? [{ kind: "web", ...link }] : []));
      if (links.length) surface.insertReferences?.(links, at);
      const rest = files.filter((file) => !read.some((each) => each.file === file && each.link));
      if (rest.length) accept(rest);
    }).catch(fail);
  }, { capture: true });
  life.listen(r.editorEl, "paste", (event) => {
    if (!event.clipboardData?.files.length) return;
    event.preventDefault();
    event.stopPropagation();
    accept(Array.from(event.clipboardData.files));
  }, { capture: true });
}

export function refreshNoteClasses(r: Pane, doc: string): void {
  const generation = ++r.noteClassGeneration;
  void api.queryIndex({
    kind: "documents", matching: theseDocuments([doc]), sort: null,
    select: { kind: "keys", keys: ["cssclasses", "cssclass"] },
    page: { offset: 0, limit: 1 }, excerpts: "omit",
  }, ...vaultArg(openVaultRoot())).then((result) => {
    if (r.noteClassGeneration !== generation || r.shown?.k !== "doc" || r.shown.doc !== doc) return;
    if (result.kind !== "documents") throw new Error(`expected document properties, got ${result.kind}`);
    const properties = result.value.items[0]?.properties;
    const classes = plainProperty(properties?.find((item) => item.key === "cssclasses")?.value)
      ?? plainProperty(properties?.find((item) => item.key === "cssclass")?.value);
    applyNoteCssClasses(r.root, classes);
  }).catch((error: unknown) => {
    if (r.noteClassGeneration === generation) notify(t("document.properties_unavailable", { reason: errorText(error) }), "guasto");
  });
}

/// L'elenco dei comandi è cambiato (arrivato dopo l'apertura del vault, o un
/// componente acceso o spento): un riquadro il cui documento ha cambiato
/// legame coi byte si rimonta, senza gesto; gli altri non si toccano, e una
/// scheda di testo tiene buffer e cursore. Anche un riquadro rimasto senza
/// tab mostrata (una lettura fallita) riprova.
export function commandsChanged(): void {
  let stale = false;
  for (const id of layoutPanes()) {
    const r = panes.get(id);
    const tab = activeTab(id);
    if (!r || tab?.k !== "doc") continue;
    if (r.shown === null) {
      stale = true;
      continue;
    }
    if (r.shown.k !== "doc" || r.bytes === mountsWithoutText(r.shown.doc)) continue;
    dismissSurface(r);
    r.shown = null;
    stale = true;
  }
  if (stale) {
    void synchronize().catch((e) => {
      notify(t("panes.redraw_failed", { reason: errorText(e) }), "guasto");
    });
  }
}

/// Un formato del vault gestisce il file: lo dicono le estensioni dei
/// provider registrati nel backend, non la tabella dei media della shell.
export function handledByVault(doc: string): boolean {
  const base = pdfIdWithoutFragment(doc).split("/").pop() ?? "";
  const point = base.lastIndexOf(".");
  return point > 0 && state.handledExtensions.includes(base.slice(point + 1).toLowerCase());
}

/// Un file che nessun formato del vault gestisce si apre soltanto se una
/// superficie registrata sa mostrarlo: dai suoi byte (un'immagine, un PDF) o
/// come testo con un profilo suo (un SVG). L'esploratore chiede qui, invece di
/// ripetere la classificazione della shell.
///
/// Un file di un componente si apre sempre: col componente spento nel
/// riquadro «solo come file».
export function canShowFile(id: string): boolean {
  return uisForFile(id).length > 0 || (surfaceRegistry?.opensWithoutFormat(id) ?? false);
}

/// Il file si mostra dai byte e non ha un testo da condividere: una finestra
/// staccata, che monta soltanto un `TextEngine`, non ha niente da scrivere.
export function showsFileBytes(id: string): boolean {
  // Un PDF col lettore spento resta un file di byte.
  return mediaKindOfId(pdfIdWithoutFragment(id)) === "pdf" || (surfaceRegistry?.showsBytes(id) ?? false);
}

/// Il profilo di testo con cui il registro mostrerebbe questo documento, o
/// `null` se la sua superficie non è di testo: una tela, un foglio, una base
/// hanno un motore che una finestra con il solo `TextEngine` non sa montare.
export function textProfileFor(id: string, source: DocumentSurfaceDescriptor): string | null {
  const resolved = surfaceRegistry?.resolve({ formatId: source.formatId, sourceKind: source.sourceKind, documentId: id });
  return resolved?.family === "text" ? resolved.profile : null;
}

/// La famiglia del riquadro «solo come file». Non viene dal registro: non è
/// un editor, è il posto di uno che è spento.
export const FILE_ONLY_FAMILY = "file-only";

const FILE_ONLY_MODES = [
  { id: "file", label: () => t("file_only.mode"), presentation: "surface", contextMode: "reading", looks: ["tema"] },
] as const;

/// I pezzi di interfaccia che restano registrati anche col componente spento:
/// quelli di un editor aperto il cui salvataggio non è riuscito, che resta a
/// mostrare l'errore della sessione finché le modifiche non sono al sicuro.
export const heldEditors = new Set<string>();

/// Il registro segue la mappa: i pezzi accesi si registrano, gli altri si
/// tolgono, tranne quelli tenuti.
export function applyComponentEditors(current: Components | null): void {
  if (!surfaceRegistry) return;
  const on = (ui: string) => !current || current.uiOn(ui) || heldEditors.has(ui);
  setComponentEditors(surfaceRegistry, on, current?.uis ?? []);
}

/// I pezzi spenti di cui il file ha bisogno per il suo editor.
function offFor(doc: string, current: Components): string[] {
  return uisForFile(doc).filter((ui) => !current.uiOn(ui));
}

/// Il documento che il riquadro mostra in un editor, non nel posto vuoto di
/// uno; `null` altrimenti.
function editorDoc(r: Pane): string | null {
  return r.shown?.k === "doc" && r.surface && r.surface.family !== FILE_ONLY_FAMILY ? r.shown.doc : null;
}

/// Le forme sintattiche di una nota vengono dai componenti accesi: le
/// superfici rimaste montate le rileggono, con lo stesso testo, cursore e
/// annullo. Una lettura fallita lascia quelle di prima.
async function rereadForms(): Promise<void> {
  const vault = openVaultRoot();
  const asked = new Map<string, Promise<SyntaxForm[] | null>>();
  await Promise.all([...panes.values()].map(async (r) => {
    const { shown, surface } = r;
    if (shown?.k !== "doc" || !surface?.setSyntaxForms || !(shown.override || readsSyntaxForms(shown.doc))) return;
    const doc = shown.doc;
    let reading = asked.get(doc);
    if (!reading) {
      reading = syntaxForms(doc).catch((error: unknown) => {
        console.error(error);
        return null;
      });
      asked.set(doc, reading);
    }
    const forms = await reading;
    if (!forms || r.surface !== surface || r.shown !== shown || shown.doc !== doc || openVaultRoot() !== vault) return;
    surface.setSyntaxForms(forms);
  }));
}

/// Ciò che è acceso è cambiato. Un riquadro «solo come file» il cui
/// componente è tornato si rimonta nel suo editor; un editor il cui
/// componente si è spento prima salva ciò che la sessione ha in sospeso, poi
/// passa a «solo come file». Se il salvataggio non riesce l'editor resta, con
/// l'errore della sessione: niente si perde. Vale per ogni strada della
/// scelta, anche la riga di comando, dove non c'è nessuno a cui chiedere.
/// Gira nella coda dei disegni, e chi la accoda ridisegna dopo.
export async function componentsChanged(next: Components): Promise<void> {
  if (next.root !== openVaultRoot()) return;
  // Le forme sintattiche di una nota vengono dai componenti montati, e una
  // superficie le legge al montaggio: quelle da parte si rimontano al ritorno.
  for (const r of panes.values()) dropParked(r, (doc) => offFor(doc, next).length === 0);
  const leaving = [...panes.values()].filter((r) => {
    const doc = editorDoc(r);
    return doc !== null && offFor(doc, next).length > 0;
  });
  for (const r of leaving) {
    for (const ui of offFor(editorDoc(r)!, next)) heldEditors.add(ui);
  }
  applyComponentEditors(next);
  for (const r of panes.values()) {
    if (r.shown?.k !== "doc" || r.surface?.family !== FILE_ONLY_FAMILY) continue;
    if (offFor(r.shown.doc, next).length === 0 || r.surface.profile !== offFor(r.shown.doc, next)[0]) {
      detachSurface(r);
      destroySurface(r);
      r.shown = null;
    }
  }
  const flushed = new Map<string, Promise<boolean>>();
  for (const r of leaving) {
    const doc = editorDoc(r);
    if (doc === null) continue;
    const surface = r.surface;
    let saving = flushed.get(doc);
    if (!saving) {
      saving = documentSessions.flush(doc).catch((error: unknown) => {
        console.error(error);
        return true;
      });
      flushed.set(doc, saving);
    }
    const dirty = await saving;
    if (r.surface !== surface || r.shown?.k !== "doc" || r.shown.doc !== doc) continue;
    if (dirty || stillWriting(doc)) continue;
    dismissSurface(r);
    r.shown = null;
  }
  // Tenuti restano soltanto i pezzi degli editor che non hanno salvato.
  heldEditors.clear();
  await rereadForms();
  for (const r of panes.values()) {
    const doc = editorDoc(r);
    if (doc !== null) for (const ui of offFor(doc, next)) heldEditors.add(ui);
  }
  applyComponentEditors(next);
}

/// Monta nel riquadro il posto «solo come file» di `doc`: nome, dimensione,
/// «Accendi …» col nome della riga spenta che servirebbe, e «Apri con un'altra
/// app». Il profilo della pseudo-superficie è il pezzo spento: cambia quale,
/// e il riquadro si ridisegna.
export function showFileOnly(r: Pane, doc: string, current: Components, ui: string): void {
  const host = document.createElement("div");
  host.className = "document-surface document-surface-file-only";
  host.tabIndex = 0;
  r.editorEl.replaceChildren(host);
  const row: ComponentRow | null = current.offRowFor(ui);
  const vault = openVaultRoot();
  let active = true;
  let size: string | null = null;
  let busy = false;
  let problem: string | null = null;
  const draw = (): void => {
    if (!active) return;
    view.drawFileOnly(r, host, {
      doc,
      name: doc.split("/").pop() ?? doc,
      size,
      component: row?.nome || null,
      busy,
      problem,
      switchOn: () => void switchOn(),
      openOutside: () => void handToSystem(pdfIdWithoutFragment(doc), true),
    });
  };
  const switchOn = async (): Promise<void> => {
    if (!row || busy) return;
    busy = true;
    problem = null;
    draw();
    try {
      const answer = await api.componentsApply({ azione: "accendi", id: row.id }, true, ...vaultArg(vault));
      if (answer.risposta === "rifiuto") problem = refusalText(answer, row.nome);
      // Acceso: lo dice la mappa, che si rilegge con gli eventi della scelta,
      // e il riquadro torna al suo editor da `componentsChanged`.
      else await refreshComponents();
    } catch (error) {
      problem = t("file_only.failed", { name: row.nome, reason: errorText(error) });
    }
    busy = false;
    draw();
  };
  const stopLanguage = onLanguage(draw);
  const surface: EditorSurface = {
    family: FILE_ONLY_FAMILY,
    profile: ui,
    surfaceId: r.id,
    modes: FILE_ONLY_MODES,
    setMode(mode) {
      host.dataset.mode = mode;
    },
    focus() {
      host.focus();
    },
    setTheme(next) {
      host.dataset.theme = next;
    },
    destroy() {
      if (!active) return;
      active = false;
      stopLanguage();
      host.remove();
    },
  };
  r.surface = surface;
  surface.setMode("file");
  markMode(r, "file");
  if (theme) surface.setTheme?.(theme);
  draw();
  void fileSize(pdfIdWithoutFragment(doc), vault).then((bytes) => {
    if (bytes === null) return;
    size = formatBytes(bytes);
    draw();
  });
}

/// La dimensione del file, dall'apertura della sua risorsa: `null` se l'host
/// non la dice.
async function fileSize(id: string, vault: string | undefined): Promise<number | null> {
  try {
    const resource = await api.resourceOpen(id, vault ?? null);
    void Promise.resolve(api.resourceClose(resource.handle)).catch(() => {});
    return resource.len;
  } catch {
    return null;
  }
}

/// Perché «Accendi …» non si è fatto, detto a chi legge.
function refusalText(refusal: ComponentRefusal, name: string): string {
  return refusal.rifiuto === "sconosciuto"
    ? t("file_only.refused_unknown", { name })
    : t("file_only.refused", { name });
}

export async function followRemote(target: NavigateTarget, from: string): Promise<void> {
  try {
    if (target.kind === "tag") {
      deps.searchTag(target.tag);
      return;
    }
    if (target.kind === "wikilink") {
      // Il clic su un link nella finestra staccata è un gesto come qui.
      await openWikilink(target.page, target.heading ?? undefined, target.block ?? undefined, from, { gesture: true });
      return;
    }
    if (target.kind === "figure") {
      await openFigure(target.doc);
      return;
    }
    const resolved = await resolvedReference({ kind: "path", value: target.path }, from);
    if (!resolved) throw new Error(t("preview.target_missing"));
    if (!await openDocument(resolved.doc, { gesture: true })) return;
    if (resolved.at) await reveal(resolved.doc, { span: resolved.at.span });
  } catch (error) {
    const page = target.kind === "wikilink" ? target.page
      : target.kind === "path" ? target.path
      : target.kind === "figure" ? target.doc
      : target.tag;
    notify(t("preview.open_failed", { page, reason: errorText(error) }), "guasto");
  }
}

/// Una lettura fallita non lascia la tab «mostrata»: la superficie d'errore
/// dice il motivo, ma la prossima sincronizzazione deve poter riprovare invece
/// di trovarla già a posto. Un disco che non risponde è spesso un momento, non
/// il contenuto del documento.
export function forgetFailedRead(r: Pane): void {
  r.shown = null;
}

/// La politica d'errore di ogni formato: un documento che non si legge, una
/// superficie che non si monta o che non accetta il testo mostrano la
/// superficie d'errore col motivo, invece di un riquadro vuoto o del contenuto
/// di prima.
///
/// La superficie d'errore resta iscritta alla sessione del documento, se c'è:
/// quando il testo cambia (l'altra app lo ripara, un undo lo riporta indietro)
/// il riquadro riprova a montare la superficie vera.
export function showSurfaceError(r: Pane, doc: string, error: unknown): void {
  const surface = surfaceRegistry.mount(
    { formatId: null, sourceKind: "text", documentId: doc, override: { family: "error" } },
    { paneId: r.id, documentId: doc, parent: r.editorEl, errorReason: errorText(error) },
  );
  r.surface = surface;
  surface.setMode("error");
  markMode(r, "error");
  if (theme) surface.setTheme?.(theme);
  // Di un documento che non si apre non resta detto «Salvato».
  view.drawSave();
  if (documentSessions.text(doc) === null) return;
  r.disposeSurface = documentSessions.attachSurface(doc, {
    id: surface.surfaceId,
    sync: () => retryShow(r, doc),
  });
}

/// Rimonta la superficie di un riquadro fermo sulla superficie d'errore, se
/// mostra ancora quel documento.
function retryShow(r: Pane, doc: string): void {
  const tab = r.shown;
  if (tab?.k !== "doc" || tab.doc !== doc) return;
  detachSurface(r);
  destroySurface(r);
  r.shown = null;
  void synchronize().catch((error) => console.error(error));
}

/// Una superficie che non accetta più il testo della sessione (un canvas
/// diventato JSON invalido, uno sheet rotto da una sync) non deve restare a
/// mostrare il contenuto di prima: chi la guarda crederebbe di modificare un
/// documento che non si salva. Passa alla superficie d'errore.
export function failSurface(r: Pane, doc: string, error: unknown): void {
  detachSurface(r);
  destroySurface(r);
  showSurfaceError(r, doc, error);
}

/// La sottoscrizione di un riquadro alla sessione del documento mostrato.
/// L'identità di registrazione è l'id del riquadro: stabile per quanto il
/// riquadro vive, opaco per la sessione. Attacare due volte con lo stesso id
/// è la stessa superficie rimontata, non due superfici.
export function attachSurface(r: Pane, doc: string, known?: DocumentSurface | null): void {
  const surface = r.surface;
  if (!surface) return;
  r.registration = known ?? registrationOf(surface);
  r.disposeSurface = documentSessions.attachSurface(doc, r.registration);
  surface.setReadOnly?.(heldReadOnly(doc));
}

/// Ciò che la sessione sa di una superficie. Vale finché la superficie vive, in
/// vista o da parte: chi la tiene adesso si cerca a ogni aggiornamento.
function registrationOf(surface: EditorSurface): DocumentSurface {
  const buffer = surface.buffer;
  return {
    id: surface.surfaceId,
    sync: (update) => {
      for (const r of panes.values()) {
        if (r.surface !== surface) continue;
        // Con una gemella che finisce di scrivere la sessione non sa chi delle
        // due ha scritto, e lo dice a entrambe.
        if (update.kind === "operation" && hasTwin(r) && buffer?.getDoc() === update.text) return;
        return applySurfaceUpdate(r, update);
      }
      const entry = heldEntries().find((each) => each.surface === surface);
      if (!entry || (update.kind === "operation" && buffer?.getDoc() === update.text)) return;
      entry.base = sessionBase(entry.tab.doc);
      buffer?.syncDoc(update.kind === "operation" ? { text: update.text, operation: update.operation } : update.text);
    },
    // Il testo che la superficie tiene ancora (una scheda prima della pausa):
    // la sessione lo mette in bozza e lo fa registrare prima di leggere il buffer.
    pendingText: buffer?.pendingText ? () => buffer.pendingText?.() ?? null : undefined,
    commitPending: buffer?.commitPending ? (keepOpen) => commitBuffer(buffer, keepOpen) : undefined,
    watchPending: buffer?.watchPending ? (listener) => buffer.watchPending!(listener) : undefined,
    inFlight: buffer?.inFlight,
  };
}

/// Le superfici da parte che hanno ancora da scrivere, di ogni riquadro.
function heldEntries(): ParkedSurface[] {
  return [...panes.values()].flatMap((r) => r.parked).concat(strays).filter((entry) => entry.leaving.held);
}

function hasTwin(r: Pane): boolean {
  return heldEntries().some((entry) => entry.surface.surfaceId === r.surface?.surfaceId);
}

/// Se una superficie di `doc` ha del testo che la sessione non ha ancora.
export function stillWriting(doc: string): boolean {
  const session = documentSessions.get(doc);
  return session !== undefined && (session.hasPending() || session.writesInFlight());
}

/// Prima di staccarsi la superficie registra il testo che tiene ancora: va alla
/// sessione del documento che il riquadro mostra, finché è attaccata. Con `wait`
/// rende la promessa della sessione se le resta da scrivere.
export function detachSurface(r: Pane, wait = false): Promise<void> | void {
  const dispose = r.disposeSurface;
  if (dispose && !wait) void commitLeaving(r.surface?.buffer);
  r.disposeSurface = null;
  r.registration = null;
  return dispose?.(wait);
}

/// Il riquadro lascia la superficie, che non tornerà: si smonta adesso, o
/// appena ha finito di scrivere. Va chiamata con `r.shown` ancora sulla scheda
/// che si lascia.
export function dismissSurface(r: Pane): void {
  const tab = r.shown;
  if (!r.surface || tab?.k !== "doc") {
    void detachSurface(r, true);
    destroySurface(r);
    return;
  }
  const entry = leave(r, tab, 0, r.remount ? "leave" : "finish");
  if (entry.leaving.held) shelve(r, entry);
  else destroySurface(r);
}

export function destroySurface(r: Pane): void {
  releaseSurfaceExtras(r);
  r.remount = false;
  r.surface?.destroy();
  r.surface = null;
  r.editorEl.replaceChildren();
}

/// Ciò che il riquadro appende alla superficie che mostra — le classi della
/// nota, il rilascio dei file, il registratore, le slide, la stampa — se ne va
/// con lei, smontata o messa da parte.
function releaseSurfaceExtras(r: Pane): void {
  r.noteClassGeneration++;
  applyNoteCssClasses(r.root, null);
  r.disposeAttachments?.();
  r.disposeAttachments = null;
  r.disposeRecorder?.();
  r.disposeRecorder = null;
  r.disposeSlides?.();
  r.disposeSlides = null;
  r.disposePrint?.();
  r.disposePrint = null;
  if (openExport?.pane === r) openExport.close();
}

// --- le superfici da parte (`ParkedSurface`) --------------------------------

/// La revisione dei byte da cui il testo della sessione di `doc` discende
/// adesso, o `null` se la sessione non ne ha una.
export function sessionBase(doc: string): string | null {
  const base = documentSessions.inspect(doc)?.base;
  return base?.kind === "descends_from" ? base.value : null;
}

/// Quanto pesa la superficie fra quelle da parte del riquadro, o `null` se
/// non si tiene da parte. Una nota sì, se il file non è di un componente: un
/// file di un componente segue l'acceso e lo spento dei componenti, che
/// smontano e rimontano da sé. Le altre superfici lo dichiarano
/// (`EditorSurface.parking`), e un cambio dei componenti le smonta comunque
/// (`componentsChanged`).
function parkingWeight(surface: EditorSurface, doc: string): number | null {
  if (surface.parking) return surface.parking.weight;
  if (surface.family !== "text" || (surface.profile !== "markdown" && surface.profile !== "plain-text")) return null;
  return uisForFile(doc).length > 0 ? null : 1;
}

/// Mette da parte la superficie del riquadro, se è montata, si tiene da parte
/// (`parkingWeight`) e la sua scheda resta aperta; `false` altrimenti, e chi
/// chiama la smonta come prima. Va chiamata con `r.shown` ancora sulla scheda
/// che si lascia.
export function parkSurface(r: Pane): boolean {
  const surface = r.surface;
  const tab = r.shown;
  if (!surface || tab?.k !== "doc" || !r.disposeSurface || r.bytes || r.remount) return false;
  const weight = parkingWeight(surface, tab.doc);
  if (weight === null) return false;
  // Una scheda chiusa o portata altrove non torna: la sua superficie si smonta.
  const stays = paneState(r.id)?.tabs.some((each) => sameParked(each, tab)) ?? false;
  if (!stays) return false;
  // Staccata e nascosta: non riceve più il testo né input. La sola lettura
  // non si cambia qui: commutarla costa un ridisegno dell'editor a ogni
  // cambio, e al ritorno `attachSurface` la rimette comunque al valore giusto.
  shelve(r, leave(r, tab, weight, "rest"));
  return true;
}

/// Stacca la superficie del riquadro, che da adesso nessuno ha davanti: un testo
/// suo che non entra lo ridice l'avviso (`Leaving`), col nome che il file ha
/// allora.
function leave(r: Pane, tab: Extract<Tab, { k: "doc" }>, weight: number, fate: ParkedFate): ParkedSurface {
  const surface = r.surface!;
  const { registration, disposeSurface: detach } = r;
  const entry: Omit<ParkedSurface, "leaving"> = {
    tab, surface, host: r.editorEl, weight, fate, registration, detach,
    sourceView: r.sourceView, base: null, theme, redraw: false,
  };
  const leaving = new Leaving(surface.buffer, () => detachSurface(r, true), (refused) => tellRefused(entry.tab.doc, refused), sweepParked);
  return Object.assign(entry, { leaving, base: sessionBase(tab.doc) });
}

/// L'avviso di un testo di `doc` che non è entrato, e non è più davanti a nessuno.
function tellRefused(doc: string, { reason, text }: RefusedText): void {
  const name = pageName(doc);
  notify(text === null ? t("document.held", { doc: name, reason }) : t("document.refused_text", { name, text }), "guasto");
}

/// Mette `entry` fra le superfici da parte del riquadro: finché ha da scrivere
/// resta comunque.
function shelve(r: Pane, entry: ParkedSurface): void {
  releaseSurfaceExtras(r);
  r.remount = false;
  const host = r.editorEl;
  host.classList.replace("pane-editor", PARKED_HOST);
  host.hidden = true;
  const next = document.createElement("div");
  next.className = "pane-editor";
  followWidthSteps(next);
  r.viewEl.before(next);
  r.editorEl = next;
  r.surface = null;
  r.parked.push(entry);
  trimParked(r);
}

/// Se `entry` tiene un testo rifiutato e non può tornare davanti: `r` è il suo
/// riquadro, `null` se non c'è più. La scheda chiusa di un documento che nessun
/// altro mostra torna invece con la domanda «Modifiche non salvate».
function forsaken(r: Pane | null, entry: ParkedSurface): boolean {
  if (!entry.leaving.held || !entry.leaving.refused) return false;
  if (!r || entry.fate === "leave") return true;
  if (paneState(r.id)?.tabs.some((tab) => sameParked(tab, entry.tab))) return false;
  return panesWithDoc(entry.tab.doc).length > 0 || cardEditors.holds(entry.tab.doc);
}

/// Smonta `entry` e ridice ciò che teneva: nessuno lo rivedrebbe.
function letGo(entry: ParkedSurface): void {
  const refused = entry.leaving.refused!;
  destroyParked(entry);
  tellRefused(entry.tab.doc, refused);
}

/// Aspetta che le superfici da parte di `doc` abbiano avuto una risposta, e dice
/// se qualcuna non tiene più niente: il suo testo è entrato, o si è ridetto.
export async function letForsakenGo(doc: string): Promise<boolean> {
  const waiting = heldEntries().filter((entry) => entry.tab.doc === doc);
  await Promise.all(waiting.map((entry) => entry.leaving.answered));
  return waiting.some((entry) => !entry.leaving.held);
}

/// Smonta le meno recenti finché il peso torna nel limite, tranne quelle che
/// hanno ancora da scrivere.
function trimParked(r: Pane): void {
  while (parkedWeight(r) > MAX_PARKED) {
    const at = r.parked.findIndex((entry) => !entry.leaving.held);
    if (at < 0) return;
    destroyParked(r.parked.splice(at, 1)[0]!);
  }
}

/// Una superficie da parte ha finito di scrivere: ciò che aspettava lei si
/// smonta adesso.
function sweepParked(): void {
  for (const r of panes.values()) {
    pruneParked(r, paneState(r.id)?.tabs ?? []);
    trimParked(r);
  }
  for (const entry of strays.splice(0)) {
    if (forsaken(null, entry)) letGo(entry);
    else if (entry.leaving.held) strays.push(entry);
    else destroyParked(entry);
  }
}

/// Il riquadro se ne va: le sue superfici da parte si smontano, e quelle che
/// hanno ancora da scrivere restano finché non hanno finito.
export function abandonParked(r: Pane): void {
  strays.push(...r.parked.filter((entry) => entry.leaving.held));
  for (const entry of r.parked) if (!entry.leaving.held) destroyParked(entry);
  r.parked = [];
  sweepParked();
}

/// Porta davanti le schede dei documenti `docs` il cui testo non registrato sta
/// in una superficie da parte: chi non può chiudere Fub ha davanti ciò che lo
/// ferma, con la cella ancora aperta.
export async function showHeldDocuments(docs: readonly string[]): Promise<void> {
  let moved = false;
  for (const doc of new Set(docs)) {
    const id = [...panes.values()].find((r) => r.parked.some((entry) => entry.leaving.held && entry.fate !== "leave" && entry.tab.doc === doc))?.id;
    if (id === undefined) continue;
    const index = paneState(id)?.tabs.findIndex((tab) => tab.k === "doc" && tab.doc === doc) ?? -1;
    const show = (l: Layout): void => (index >= 0 ? activateTab(id, index, l) : openIn(id, doc, l));
    // Se davanti c'è già del testo che ferma la chiusura, resta quello.
    if (coversHeld(show)) continue;
    show(layout);
    moved = true;
  }
  if (moved) await synchronize();
}

/// Il peso delle superfici da parte del riquadro.
function parkedWeight(r: Pane): number {
  return r.parked.reduce((sum, entry) => sum + entry.weight, 0);
}

/// Rimostra la superficie messa da parte per `tab` nel riquadro, che in quel
/// momento non ne mostra nessuna. `false` se non si è potuto: la superficie da
/// parte è già smontata, e chi chiama monta la scheda da capo.
export function unparkSurface(r: Pane, tab: Extract<Tab, { k: "doc" }>, entry: ParkedSurface): boolean {
  const { surface } = entry;
  const buffer = surface.buffer;
  const text = documentSessions.text(tab.doc);
  if (!buffer || text === undefined) {
    destroyParked(entry);
    return false;
  }
  entry.leaving.end();
  // Il contenitore vuoto lasciato dalla scheda di prima se ne va; quello della
  // superficie torna visibile dov'era, senza spostarsi.
  unfollowWidthSteps(r.editorEl);
  r.editorEl.remove();
  entry.host.classList.replace(PARKED_HOST, "pane-editor");
  entry.host.hidden = false;
  r.editorEl = entry.host;
  r.surface = surface;
  r.sourceView = entry.sourceView;
  try {
    if (theme && theme !== entry.theme) surface.setTheme?.(theme);
    const mode = selectedMode(r);
    if (!mode) throw new Error(`surface ${surface.surfaceId} declares no modes`);
    surface.setMode(mode.id);
    markMode(r, mode.id);
    // Il testo cambiato mentre era da parte arriva come ogni aggiornamento
    // venuto da fuori: non entra nella cronologia locale. Anche i byte
    // cambiati sotto lo stesso testo (un salvataggio, un'altra app): chi
    // legge i byte, come il foglio, li rilegge.
    if (buffer.getDoc() !== text || sessionBase(tab.doc) !== entry.base
      || (entry.redraw && mode.presentation === "rendered")) buffer.syncDoc(text);
  } catch (error) {
    console.error(error);
    // Si monta da capo: ciò che teneva se ne va con lei.
    const text = buffer.openText?.() ?? null;
    void entry.detach?.();
    destroySurface(r);
    if (text !== null) tellRefused(tab.doc, { reason: errorText(error), text });
    return false;
  }
  attachSurface(r, tab.doc, entry.registration);
  refreshNoteClasses(r, tab.doc);
  mountDocumentAttachments(r, tab.doc);
  return true;
}

// --- la rinomina sotto una superficie montata --------------------------------

/// Una superficie che resta montata quando il file cambia nome. Una di testo
/// (Markdown o testo semplice) segue la sessione: la sessione è la stessa
/// (`rename`) e la superficie legge l'identità da lei. Un'altra lo dichiara
/// (`followRename`, il documento di Word): un file di un componente resta coi
/// componenti di prima, perché l'estensione è la stessa. Un cambio di
/// estensione può chiedere un'altra superficie: lì il riquadro rimonta, e
/// `renameCaret` riporta fuoco e cursore.
function surfaceFollowsRename(surface: EditorSurface, from: string, to: string): boolean {
  if (extensionOf(from) !== extensionOf(to)) return false;
  if (surface.followRename) return true;
  if (surface.family !== "text" || (surface.profile !== "markdown" && surface.profile !== "plain-text")) return false;
  return uisForFile(from).length === 0 && uisForFile(to).length === 0;
}

function extensionOf(doc: string): string {
  const base = doc.split("/").pop() ?? "";
  const point = base.lastIndexOf(".");
  return point > 0 ? base.slice(point + 1).toLowerCase() : "";
}

/// Il file mostrato ha cambiato nome (da questa finestra o da fuori): la scheda
/// è la stessa, solo il nome cambia. Le superfici che reggono il nome nuovo
/// passano alla scheda nuova **senza rimontarsi**: rimontarle buttava via il
/// fuoco (le battute dopo una rinomina da fuori finivano sul body, IMP-046),
/// il cursore, la cronologia locale e lo scorrimento. La registrazione nella
/// sessione si rifà col nome nuovo, perché gli aggiornamenti e le battute
/// cercano la sessione per nome. Lo stesso per le superfici da parte.
///
/// Una superficie che non regge il nome nuovo si rimonta al giro di disegno
/// che `rename` annuncia: se aveva il fuoco, il riquadro si segna il cursore
/// (`renameCaret`) e il montaggio nuovo lo riprende.
export function followRenameInPanes(from: string, to: string): void {
  followRenameInModes(from, to);
  for (const r of panes.values()) {
    const shown = r.shown;
    const surface = r.surface;
    // Una che aspetta già il rimontaggio lo aspetta ancora.
    const follows = surface !== null && !r.remount && surfaceFollowsRename(surface, from, to);
    if (shown?.k === "doc" && shown.doc === from && surface?.holding && follows) {
      // Il documento lo tiene la superficie, che segue già la sua sessione:
      // qui cambia solo la scheda.
      r.shown = { ...shown, doc: to };
      surface.followRename?.(to);
      refreshNoteClasses(r, to);
    } else if (shown?.k === "doc" && shown.doc === from && surface && r.disposeSurface && !r.bytes && follows) {
      // La registrazione resta la stessa, e la sessione anche: ciò che la
      // superficie sta ancora scrivendo ci arriva col nome nuovo.
      r.shown = { ...shown, doc: to };
      surface.followRename?.(to);
      // Gli allegati e il registratore scrivono nel documento per nome.
      r.disposeAttachments?.();
      r.disposeAttachments = null;
      r.disposeRecorder?.();
      r.disposeRecorder = null;
      surface.setReadOnly?.(heldReadOnly(to));
      refreshNoteClasses(r, to);
      mountDocumentAttachments(r, to);
    } else if (shown?.k === "doc" && shown.doc === from && surface) {
      // Il giro di disegno rimonta questa superficie: chi ci scriveva ritrova
      // fuoco e cursore nel montaggio nuovo. Chi stava altrove resta dov'è.
      r.renameCaret = r.editorEl.contains(document.activeElement) ? { doc: to, at: caretOf(surface) } : null;
      // Se ne va, ma ciò che sta ancora scrivendo è del file col nome nuovo.
      r.shown = { ...shown, doc: to };
      surface.followRename?.(to);
      r.remount = true;
    }
    for (const entry of r.parked) if (surfaceFollowsRename(entry.surface, from, to)) renameParked(entry, from, to);
  }
  for (const entry of heldEntries()) {
    if (entry.tab.doc === from && !surfaceFollowsRename(entry.surface, from, to)) entry.fate = "leave";
    renameParked(entry, from, to);
  }
}

function renameParked(entry: ParkedSurface, from: string, to: string): void {
  if (entry.tab.doc !== from) return;
  entry.surface.followRename?.(to);
  entry.tab = { ...entry.tab, doc: to };
}

/// Il cursore di una superficie che lo dice, in byte del sorgente: l'inizio
/// della selezione principale (il cursore stesso, se è vuota). `null`
/// per chi non ha intervalli del sorgente (un documento di Word, una tela).
function caretOf(surface: EditorSurface): number | null {
  try {
    return surface.selections?.()?.primary.start ?? null;
  } catch (error) {
    console.error(error);
    return null;
  }
}

/// Dopo una rinomina che ha rimontato la superficie: se chi scriveva aveva il
/// fuoco lì, il montaggio nuovo lo riprende, col cursore dove la superficie
/// sa metterlo (`reveal`). Un fuoco andato intanto altrove (un altro
/// pannello, un dialogo) non si tocca. Vale una volta, per quel documento.
export function restoreRenameCaret(r: Pane, doc: string): void {
  const caret = r.renameCaret;
  r.renameCaret = null;
  const surface = r.surface;
  if (!caret || caret.doc !== doc || !surface) return;
  const now = document.activeElement;
  if (now instanceof HTMLElement && now !== document.body && now.isConnected && !r.root.contains(now)) return;
  if (caret.at !== null && surface.reveal?.({ span: { start: caret.at, end: caret.at } })) {
    if (focusedVisiblyIn(r.editorEl)) return;
  }
  surface.focus?.();
}

/// La stessa scheda di una superficie da parte: lo stesso documento con la
/// stessa scelta di superficie, come `show` decide se rimontare.
function sameParked(tab: Tab, parked: Extract<Tab, { k: "doc" }>): boolean {
  return tab.k === "doc" && tab.doc === parked.doc && sameOverride(tabOverride(tab), tabOverride(parked));
}

/// Toglie dal riquadro la superficie da parte per `tab`, se c'è, e la dà a chi
/// chiama.
export function takeParked(r: Pane, tab: Tab): ParkedSurface | null {
  const at = r.parked.findIndex((entry) => entry.fate !== "leave" && sameParked(tab, entry.tab));
  return at < 0 ? null : r.parked.splice(at, 1)[0]!;
}

/// Smonta le superfici da parte di schede che il riquadro non ha più (chiuse,
/// rinominate, con un'altra superficie scelta), se non hanno più da scrivere.
export function pruneParked(r: Pane, tabs: readonly Tab[]): void {
  if (r.parked.length === 0) return;
  const keep: ParkedSurface[] = [];
  for (const entry of r.parked) {
    if (forsaken(r, entry)) letGo(entry);
    else if (entry.leaving.held || (entry.fate === "rest" && tabs.some((tab) => sameParked(tab, entry.tab)))) keep.push(entry);
    else destroyParked(entry);
  }
  r.parked = keep;
}

/// Smonta tutte le superfici da parte del riquadro, e quelle che hanno ancora
/// da scrivere appena hanno finito. Fino ad allora tornano davanti solo se
/// `returns` lo dice del loro documento (`ParkedFate`).
function dropParked(r: Pane, returns: (doc: string) => boolean): void {
  for (const entry of r.parked) if (entry.fate !== "leave") entry.fate = returns(entry.tab.doc) ? "finish" : "leave";
  pruneParked(r, []);
}

export function destroyParked(entry: ParkedSurface): void {
  entry.leaving.end();
  void entry.detach?.();
  try {
    entry.surface.destroy();
  } catch (error) {
    console.error(error);
  }
  // Nascosta, la superficie da parte non riceve più notifiche di larghezza:
  // l'osservatore la lascia qui, non quando sparisce.
  unfollowWidthSteps(entry.host);
  entry.host.remove();
}

/// Applica alla superficie di questo riquadro il dato che la sessione ha
/// diffuso, se ne tiene il testo. `syncDoc` e non `setDoc`: il documento è lo
/// stesso, è cambiato il testo sotto — e chi lo sta guardando non perde il
/// punto in cui era. Il cambio non entra nella history locale: un
/// aggiornamento arrivato da un altro riquadro non diventa un undo di questo.
/// Le classi della nota non si rileggono qui: vengono dall'indice, che cambia
/// al salvataggio e lo dice con `index_updated`; chiederle a ogni battuta era
/// un IPC per carattere.
function applySurfaceUpdate(r: Pane, update: DocumentSurfaceUpdate): void {
  if (r.shown?.k !== "doc") return;
  const doc = r.shown.doc;
  try {
    r.surface?.buffer?.syncDoc(
      update.kind === "operation" ? { text: update.text, operation: update.operation } : update.text,
    );
  } catch (error) {
    failSurface(r, doc, error);
  }
}

/// Il testo di un documento: dal buffer se qualcuno lo tiene già aperto, dal
/// disco altrimenti.
///
/// È qui che la regola del buffer unico si vede: aprire in un secondo riquadro
/// una nota con modifiche non salvate mostra **quelle modifiche**, non il file
/// su disco. L'alternativa — rileggere sempre dal disco — darebbe due riquadri
/// che mostrano due testi diversi dello stesso documento.
export async function readBuffer(doc: string): Promise<DocumentSurfaceSource> {
  return documentSessions.readForSurface(doc);
}

/// La sessione possiede il testo; questa notifica aggiorna soltanto la resa
/// delle superfici già aperte, senza ricreare buffer o cronologia.
export function redrawReading(doc: string): void {
  // Una superficie da parte si ridisegna quando torna, se mostra la lettura.
  for (const r of panes.values()) {
    for (const entry of r.parked) if (entry.tab.doc === doc) entry.redraw = true;
  }
  for (const id of panesWithDoc(doc)) {
    const r = panes.get(id);
    if (!r || selectedMode(r)?.presentation !== "rendered" || activeDoc(id) !== doc) {
      continue;
    }
    // `syncDoc` col testo corrente ridisegna senza toccare cronologia o
    // selezione: la superficie conserva il punto e ricuce gli embed.
    const buffer = r.surface?.buffer;
    buffer?.syncDoc(buffer.getDoc());
  }
}
