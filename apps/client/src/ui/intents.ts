// Gli intenti che la shell sa eseguire: navigare, rivelare, cercare.
//
// Arrivano da due parti — un `ViewUpdate` di una view e un `CommandEffect` di
// un comando — e sono gli stessi perché sono intenti della **shell**, non di
// chi li manda. Una copia per sorgente sarebbe una copia da tenere allineata:
// il giorno che la si dimentica, un comando naviga e una view no.
import type { CommandEffect, ViewUpdate } from "../host/contract";
import { t } from "../i18n/strings";
import { openDocument, openFromView } from "../state/document-controller-open";
import { reveal, runEditorAction } from "../state/document-controller-modes";
import { EDITOR_ACTION_NS, editorActionOf, editorActionParams } from "../editors/core/editor-actions";
import { openVaultRoot, state } from "../state/store";
import { searchFor } from "../state/search-port";
import { errorText } from "../host/errors";
import { notify } from "./notify";
import { openPrimaryView } from "./primary-views";
import { writeClipboardText } from "../platform/clipboard";
import { openWebLink } from "./web-viewer";
import { revealSidePanel } from "./side-panels";

/// Il namespace con cui `settings.export` consegna ciò che ha esportato
/// (`fub_features::SETTINGS_NS`). Il comando non scrive un file e non può:
/// nessuna capacità dell'`HostApi` tocca il filesystem fuori dal vault
/// (decisione 0013), e dove salvare lo sa **chi ha il dialogo di sistema**.
export const SETTINGS_EXPORT_NS = "settings.export";

/// Il namespace con cui un provider del core chiede di mettere un testo negli
/// appunti (`fub_abi::ui::CLIPBOARD_TEXT_NS`, payload `{ text }`). Che venga
/// soltanto dal core lo garantisce il kernel, prima che l'intento arrivi qui.
export const CLIPBOARD_TEXT_NS = "fub.clipboard.text";

/// Un comando del core chiede di aprire una pagina web
/// (`fub_abi::ui::WEB_OPEN_NS`, payload `{ url }`): «Apri nel sito» della
/// pubblicazione. Va dove va un link web di una nota.
export const WEB_OPEN_NS = "fub.web.open";

/// Una vista chiede di portare in vista una scheda dell'ispettore
/// (`fub_abi::ui::INSPECTOR_TAB_NS`, payload `{ view }`): «e altri N» sotto la
/// Struttura porta ai Collegamenti.
export const INSPECTOR_TAB_NS = "fub.inspector.tab";

/// Una vista chiede di aprire le Impostazioni sulla sezione di una riga
/// (`fub_abi::ui::SETTINGS_OPEN_NS`, payload `{ key }`): la Cronologia vuota col
/// versioning spento porta a «Versioning».
export const SETTINGS_OPEN_NS = "fub.settings.open";

/// Il vault è stato sostituito da uno snapshot (`fub_abi::ui::VAULT_RESTORED_NS`):
/// ogni buffer, sessione e vista in memoria è del contenuto di prima, e l'unica
/// risposta che non ne salva un pezzo per sbaglio è ricaricare la finestra.
export const VAULT_RESTORED_NS = "fub.vault.restored";

/// L'esito di `settings.import_obsidian` (`fub_abi::ui::OBSIDIAN_IMPORTED_NS`): le impostazioni le ha già scritte
/// l'host; segnalibri (`bookmarks`), frammenti CSS (`snippets`) e spazi di
/// lavoro (`workspaces`) sono della shell e si portano qui
/// (`state/obsidian-bookmarks.ts`, `theme/snippets.ts`,
/// `state/obsidian-workspaces.ts`).
export const OBSIDIAN_IMPORTED_NS = "fub.settings.imported";

/// La chiave con cui un avviso sopravvive alla ricarica che lo ha causato.
const NOTICE_AFTER_RELOAD = "fub.notice-after-reload";

let reload: () => void = () => window.location.reload();

/// Ricarica la finestra, lasciando `notice` da dire alla prima riapertura.
export function reloadWithNotice(notice: string | null): void {
  if (notice !== null) {
    try {
      sessionStorage.setItem(NOTICE_AFTER_RELOAD, notice);
    } catch {
      // Senza storage la ricarica resta giusta: si perde solo l'avviso.
    }
  }
  reload();
}

/// Solo per i banchi: una ricarica vera smonterebbe l'ambiente di test.
export function setReloaderForTests(fn: () => void): void {
  reload = fn;
}

/// L'avviso lasciato da una ricarica voluta, una volta sola.
export function takeNoticeAfterReload(): string | null {
  try {
    const notice = sessionStorage.getItem(NOTICE_AFTER_RELOAD);
    sessionStorage.removeItem(NOTICE_AFTER_RELOAD);
    return notice;
  } catch {
    return null;
  }
}

/// I due tipi veri del confine, meno i casi che qui non c'entrano: `replace` e
/// `patch` riguardano la view che li ha mandati, e li gestisce chi la monta.
/// Scritto come unione dei tipi rispecchiati e non a mano, così un caso nuovo
/// in Rust arriva fin qui, e il `default` dello `switch` non compila finché
/// non ha il suo ramo.
export type ShellIntent = Exclude<ViewUpdate, { kind: "replace" } | { kind: "patch" }> | CommandEffect;

/// Esegue un intento della shell.
///
/// `vault` è quello del gesto che l'ha dato: un comando può rispondere quando la
/// finestra ne ha già aperto un altro.
export async function applyIntent(intent: ShellIntent, vault = openVaultRoot()): Promise<void> {
  switch (intent.kind) {
    case "navigate":
      // Da una view (`doc_id`) la nota si apre accanto alla view; da un
      // comando (`doc`) nel riquadro col fuoco, come sempre.
      if ("doc_id" in intent) await openFromView(intent.doc_id);
      else await openDocument(intent.doc);
      break;
    case "reveal":
      // Il punto si porta nel riquadro che mostra quel documento, o in quello
      // col fuoco dopo averlo aperto: mai in un riquadro che ne mostra un altro.
      await reveal("doc" in intent ? intent.doc : intent.doc_id, { span: intent.span });
      break;
    case "run_search":
      searchFor(intent.query);
      break;
    case "custom":
      if (intent.ns === SETTINGS_EXPORT_NS) {
        await collectExport(intent.payload);
        break;
      }
      if (intent.ns === CLIPBOARD_TEXT_NS) {
        await copyText(intent.payload);
        break;
      }
      if (intent.ns === WEB_OPEN_NS) {
        openPage(intent.payload);
        break;
      }
      if (intent.ns === INSPECTOR_TAB_NS) {
        await showInspectorTab(intent.payload);
        break;
      }
      if (intent.ns === SETTINGS_OPEN_NS) {
        await openSettingsOn(intent.payload);
        break;
      }
      if (intent.ns === EDITOR_ACTION_NS) {
        editorAction(intent.payload);
        break;
      }
      if (intent.ns === OBSIDIAN_IMPORTED_NS) {
        // Il primo che trova un altro vault aperto si ferma, lo dice, e ferma gli altri.
        await importBookmarks(intent.payload, vault)
          && await importSnippets(intent.payload, vault)
          && await importWorkspaces(intent.payload, vault);
        break;
      }
      if (intent.ns === VAULT_RESTORED_NS) {
        reloadWithNotice(t("vault.restored"));
        break;
      }
      // Intento con namespace che questa shell non prevede: da contratto
      // non fa nulla (degrado garbato) — chi lo emette conta su una shell
      // che lo capisce, non su questa.
      console.info(`Fub: intento custom ignorato (ns: ${intent.ns}).`);
      break;
    case "open_view":
      // Solo l'area principale ha istanze aperte da altri: una view di barra
      // laterale ne ha una, montata dalla shell, e `openPrimaryView` lo dice.
      openPrimaryView(intent.view, intent.params);
      break;
    case "plan":
      // Un piano arrivato fuori dal giro dell'anteprima: non si applica da
      // sé, e la palette lo ha già mostrato quando l'ha chiesto.
      break;
    case "none":
    case "done":
      break;
    default: {
      // Un caso nuovo del contratto non compila finché non ha un ramo qui; uno
      // arrivato da un backend più nuovo di questa shell si dice e non fa nulla.
      const unknown: never = intent;
      console.info(`Fub: intento ignorato (kind: ${(unknown as { kind: string }).kind}).`);
    }
  }
}

/// Apre l'ispettore sulla scheda chiesta. L'ispettore (`ui/views.ts`) si
/// carica qui e non in testa: lui stesso esegue gli intenti, e al montaggio
/// cerca il suo posto nella pagina. Senza quella scheda (la vista è spenta
/// fra le funzioni) lo dice, come «Mostra le note che lo usano».
async function showInspectorTab(payload: unknown): Promise<void> {
  const view = typeof payload === "object" && payload !== null ? (payload as { view?: unknown }).view : null;
  if (typeof view !== "string" || view === "") return;
  revealSidePanel("inspector");
  const { selectInspectorTab } = await import("./views");
  if (selectInspectorTab(view)) return;
  if (view === "backlinks") notify(t("explorer.used_by_missing"), "info");
  else console.info(`Fub: l'ispettore non ha la scheda «${view}».`);
}

/// Le Impostazioni sulla sezione della riga chiesta. Il pannello si carica qui
/// e non in testa, come l'ispettore: è grande, e chi esegue gli intenti lo
/// precede. Una riga che non c'è apre le Impostazioni e basta.
async function openSettingsOn(payload: unknown): Promise<void> {
  const key = typeof payload === "object" && payload !== null ? (payload as { key?: unknown }).key : null;
  if (typeof key !== "string" || key === "") return;
  const { openSettingsAt } = await import("../panels/settings");
  await openSettingsAt(key);
}

/// Solo `http(s)`: un altro schema non è una pagina, e non si apre.
function openPage(payload: unknown): void {
  const url = typeof payload === "object" && payload !== null ? (payload as { url?: unknown }).url : null;
  if (typeof url !== "string" || !/^https?:\/\//i.test(url)) {
    notify(t("intent.web_open_refused"), "guasto");
    return;
  }
  openWebLink(url, false);
}

/// Se l'import da Obsidian cominciato in `vault` può ancora scriverci; altrimenti
/// lo dice. Si chiede dopo ogni attesa.
async function importStillIn(vault: string | undefined): Promise<boolean> {
  const { stillInVault } = await import("../state/bookmarks");
  return stillInVault(vault, "intent.import_stopped");
}

/// I segnalibri di un import da Obsidian. Falso se ci si è fermati. Un esito senza segnalibri (il file
/// non c'è) non dice niente: l'avviso delle impostazioni è già arrivato.
async function importBookmarks(payload: unknown, vault: string | undefined): Promise<boolean> {
  const items = (payload as { bookmarks?: unknown } | null)?.bookmarks;
  if (!Array.isArray(items) || items.length === 0) return true;
  const { importObsidianBookmarks } = await import("../state/obsidian-bookmarks");
  if (!await importStillIn(vault)) return false;
  const done = await importObsidianBookmarks(items);
  if (done.refused) {
    notify(t("bookmarks.import_failed"), "guasto");
    return true;
  }
  const lost = done.lost.length ? done.lost.join(", ") : "";
  notify(
    t(lost ? "bookmarks.imported_lost" : "bookmarks.imported", { added: done.added, same: done.same, lost }),
    "info",
  );
  if (done.added > 0) {
    const { openBookmarksPanel } = await import("../state/bookmarks-ui");
    // Il pannello mostrerebbe quelli dell'altro vault.
    if (vault === openVaultRoot()) openBookmarksPanel();
  }
  return true;
}

/// I frammenti CSS di un import da Obsidian, con lo stesso silenzio quando
/// non ce ne sono.
async function importSnippets(payload: unknown, vault: string | undefined): Promise<boolean> {
  const snippets = (payload as { snippets?: { files?: unknown; enabled?: unknown } } | null)?.snippets;
  const files = Array.isArray(snippets?.files) ? snippets.files : [];
  const enabled = Array.isArray(snippets?.enabled) ? snippets.enabled : [];
  if (files.length === 0 && enabled.length === 0) return true;
  const { importObsidianSnippets } = await import("../theme/snippets");
  if (!await importStillIn(vault)) return false;
  try {
    const done = await importObsidianSnippets(snippets, vault);
    if (!done) return importStillIn(vault);
    const lost = done.lost.join(", ");
    notify(
      t(lost ? "settings.css.imported_lost" : "settings.css.imported", { added: done.added, on: done.on, same: done.same, lost }),
      "info",
    );
  } catch (error) {
    notify(t("settings.css.import_failed", { reason: errorText(error) }), "guasto");
  }
  return true;
}

/// Gli spazi di lavoro di un import da Obsidian, con lo stesso silenzio.
async function importWorkspaces(payload: unknown, vault: string | undefined): Promise<boolean> {
  const named = (payload as { workspaces?: unknown } | null)?.workspaces;
  if (!named || typeof named !== "object" || Object.keys(named).length === 0) return true;
  const { importObsidianWorkspaces } = await import("../state/obsidian-workspaces");
  if (!await importStillIn(vault)) return false;
  const done = await importObsidianWorkspaces(named, vault);
  if (!done) return importStillIn(vault);
  if (done.refused) notify(t("workspaces.save_failed"), "guasto");
  const lost = done.lost.join(", ");
  notify(t(lost ? "workspaces.imported_lost" : "workspaces.imported", { added: done.added, same: done.same, lost }), "info");
  return true;
}

/// Un'azione dell'editor chiesta da un comando (la barra di formattazione
/// dalla palette): si esegue nel riquadro col fuoco, e se lì non c'è una
/// superficie che la sa fare lo si dice invece di non fare niente.
function editorAction(payload: unknown): void {
  const action = editorActionOf(payload);
  if (!action) {
    console.info("Fub: azione dell'editor senza id, ignorata.");
    return;
  }
  const outcome = runEditorAction(action, editorActionParams(payload));
  if (outcome === "unavailable") notify(t("format_bar.unavailable"));
  else if (outcome === "nothing") {
    const title = state.commandSpecs.find((spec) => spec.id === action)?.title ?? action;
    notify(t("format_bar.not_done", { action: title }));
  }
}

/// Un testo negli appunti, e lo si dice: una copia silenziosa è una copia
/// che l'utente non sa di avere, e una fallita è una che crede di avere.
async function copyText(payload: unknown): Promise<void> {
  const text = (payload as { text?: unknown } | null)?.text;
  if (typeof text !== "string") {
    console.info("Fub: intento appunti senza testo, ignorato.");
    return;
  }
  try {
    await writeClipboardText(text);
    notify(t("clipboard.copied"));
  } catch {
    notify(t("clipboard.failed"), "guasto");
  }
}

/// L'export delle impostazioni: negli appunti, e lo si dice.
///
/// Gli appunti e non un file, perché è ciò che questa shell sa fare senza
/// chiedere niente a nessuno; il giorno che ci sarà un dialogo di salvataggio,
/// il payload che arriva qui è già quello giusto. Quel che conta è che
/// **qualcuno lo raccolga**: un comando che consegna un intento a una shell che
/// lo ignora è un export che finisce nel vuoto, con l'utente convinto di aver
/// esportato.
async function collectExport(payload: unknown): Promise<void> {
  const json = JSON.stringify(payload, null, 2);
  try {
    await writeClipboardText(json);
    notify(t("settings.exported_clipboard"));
  } catch {
    // Senza permesso sugli appunti resta la console, che per un JSON di venti
    // righe è più di niente — e il messaggio dice dov'è finito.
    console.info(json);
    notify(t("settings.exported_console"), "guasto");
  }
}
