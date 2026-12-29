// «Ricrea il documento»: un documento di testo (`.docx` e i formati di prima) è
// sparito, e in bozza c'è ancora lavoro che il file non ha mai avuto. La bozza
// è il pacchetto intero: qui diventa un file nuovo, un `.docx` accanto a dove
// stava l'originale.
//
// Il gesto **crea** e basta: con un file rinato sotto quel nome il documento
// prende ` (2)`, come «Salva una copia .docx». La bozza si toglie soltanto
// quando il file nuovo c'è, e soltanto se tiene ancora quel lavoro.
//
// Le note hanno il loro gesto (`recreate-note.ts`): lì il testo rinato si
// confronta nella nota, qui i due documenti restano uno accanto all'altro.
import { DRAFT_HEADER } from "../host/contract-documents";
import type { DraftInfo } from "../host/contract";
import { api } from "../host/ipc";
import { errorText } from "../host/errors";
import { unsavedDrafts } from "../host/query";
import { t, type Key } from "../i18n/strings";
import { confirm } from "../platform/confirm";
import { pageName } from "../rules/organizer";
import { notify, type NoticeHandle } from "../ui/notify";
import { openDocument } from "./document-controller-open";
import { panes, view } from "./document-controller-state";
import { documentSessions } from "./document-session";
import { isPackageDraft } from "./drafts";
import { activeDoc } from "./layout";
import { withdrawRemovedNotices } from "./sheet-notices";
import { openVaultRoot, vaultVisit } from "./store";

/// Le bozze che questa versione sa rileggere: l'intestazione di adesso e un
/// pacchetto (uno zip, che in base64 comincia così). Una scritta da un Fub più
/// nuovo, o rovinata, resta dov'è e non si offre.
const READABLE = new RegExp(`^${DRAFT_HEADER} 1\nUEsDB`);

/// Un documento sparito e la sua bozza, com'era quando si è offerto.
export interface RemovedDocument {
  readonly doc: string;
  readonly vault: string | undefined;
  readonly draft: string;
}

const bytesOf = (draft: string): Uint8Array =>
  Uint8Array.from(atob(draft.slice(draft.indexOf("\n") + 1).trim()), (char) => char.charCodeAt(0));

let offered: { visit: ReturnType<typeof vaultVisit>; docs: Set<string> } = { visit: null, docs: new Set() };
/// I documenti già offerti in questa apertura del vault.
function offeredNow(): Set<string> {
  const visit = vaultVisit();
  if (offered.visit !== visit) offered = { visit, docs: new Set() };
  return offered.docs;
}

/// Mostra l'avviso con «Ricrea il documento» e rende lo stesso gesto, per gli
/// avvisi dei riquadri. Non rifiuta mai, e premuto due volte scrive una volta.
export function offerRecreateDocument({ doc, vault, draft }: RemovedDocument, message: Key): () => Promise<void> {
  offeredNow().add(doc);
  let toast: NoticeHandle | null = null;
  let running: Promise<void> | null = null;
  let done = false;

  const offer = (key: Key, params: Record<string, string> = {}, sole = false): void => {
    toast?.withdraw();
    toast = notify(t(key, { doc: pageName(doc), ...params }), "guasto", [
      { label: t("document.recreate_document"), run: recreate },
      { label: t("document.recreate_document.discard"), run: discard },
    ], { sole });
  };
  const settled = (): void => {
    done = true;
    toast?.withdraw();
    for (const pane of withdrawRemovedNotices(recreate)) {
      const frame = panes.get(pane);
      if (frame) view.drawConflict(frame, activeDoc(pane));
    }
  };
  const here = (): boolean => vaultVisit() !== null && openVaultRoot() === vault;
  /// La bozza sul disco tiene ancora questo lavoro? Un file rinato e modificato
  /// l'ha riscritta col suo. `null` se le bozze non si leggono: non si sa.
  const inDrafts = async (): Promise<boolean> =>
    (await unsavedDrafts(vault)).some((each) => each.doc === doc && each.text === draft);
  const drafted = (): Promise<boolean | null> => inDrafts().catch(() => null);
  /// Rifiuta anche se le bozze non si leggono: non si dice tolta una che può esserci.
  const dropDraft = async (): Promise<void> => {
    if (await inDrafts()) await api.discardDraft(doc, vault);
  };

  const run = async (): Promise<void> => {
    if (!here()) {
      const kept = await drafted();
      return offer("document.recreate_document.vault_closed", {
        kept: t(kept === null ? "document.recreate.maybe_draft" : kept ? "document.recreate.in_draft" : "document.recreate.only_here"),
      }, !kept);
    }
    let made: string;
    try {
      const { saveCopy } = await import("../editors/documenti/states/save-copy");
      const { createPackage } = await import("./document-session-package");
      made = await saveCopy(doc, bytesOf(draft), (id, bytes) => createPackage(api, id, bytes, vault));
    } catch (error) {
      return offer("document.recreate_document.failed", { reason: errorText(error) }, !await drafted());
    }
    settled();
    // Una bozza rimasta offrirebbe di nuovo un documento che c'è: non è una perdita.
    await dropDraft().catch((error: unknown) => console.error(error));
    if (pageName(made) !== pageName(doc)) notify(t("document.recreate_document.renamed", { doc: pageName(doc), name: pageName(made) }), "info");
    if (!here()) return;
    try {
      await openDocument(made, { visit: vaultVisit() });
    } catch (error) {
      notify(t("document.recreate_document.not_opened", { doc: pageName(made), reason: errorText(error) }), "guasto");
    }
  };

  const once = (act: () => Promise<void>): Promise<void> => {
    if (done) return Promise.resolve();
    running ??= act()
      .catch(async (error: unknown) => {
        if (done) console.error(error);
        else offer("document.recreate_document.failed", { reason: errorText(error) }, !await drafted());
      })
      .finally(() => { running = null; });
    return running;
  };
  const recreate = (): Promise<void> => once(run);
  /// Senza questo gesto un documento tolto apposta si offrirebbe a ogni apertura.
  const discard = (): Promise<void> => once(async () => {
    const sure = await confirm(t("document.recreate_document.discard_confirm", { doc: pageName(doc) }), {
      title: t("document.recreate_document.discard"),
      okLabel: t("document.recreate_document.discard"),
      danger: true,
    });
    if (!sure) return offer(message);
    await dropDraft();
    settled();
  });

  offer(message);
  return recreate;
}

/// La bozza di `doc`, se il documento si può ricreare da lì.
export async function leftDraftOf(doc: string, vault: string | undefined): Promise<string | null> {
  const found = (await unsavedDrafts(vault)).find((each) => each.doc === doc);
  return found && isPackageDraft(found) && READABLE.test(found.text) ? found.text : null;
}

/// All'apertura di un vault: i documenti che non ci sono più e hanno una bozza.
/// Ognuno una volta per apertura (sul telefono le bozze si richiedono a ogni
/// ritorno nell'app); un documento che c'è riprende la sua bozza quando si apre.
export function offerLeftDocuments(drafts: readonly DraftInfo[], vault: string | undefined): void {
  if (vaultVisit() === null) return;
  for (const each of drafts) {
    if (each.exists || !isPackageDraft(each) || !READABLE.test(each.text) || documentSessions.isDirty(each.doc) || offeredNow().has(each.doc)) continue;
    offerRecreateDocument({ doc: each.doc, vault, draft: each.text }, "document.recreate_document.left");
  }
}
