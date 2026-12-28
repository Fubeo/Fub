// «Ricrea la nota»: il file è sparito mentre qualcuno aveva testo non salvato,
// e quel testo si rimette al suo posto. Il gesto sta in due punti, l'avviso a
// galla e quello di ogni riquadro che mostrava la nota: qui ce n'è uno solo per
// rimozione, condiviso.
//
// Il gesto **crea** e basta. Se intanto un file con quel nome è rinato (la
// sincronizzazione, un'altra app, un'altra finestra) non si tocca: con lo
// stesso testo non c'è altro da fare, con un altro testo la nota si apre col
// testo di chi scriveva e il conflitto di sempre fa scegliere. Un foglio di
// calcolo da qui non si scrive mai: il suo testo è il giornale delle celle, che
// senza il file non basta a rifarlo.
//
// L'offerta resta finché il testo non è al sicuro su disco, e ciò che si dice
// di dove sta (in bozza, nella Cronologia, soltanto qui) si è controllato.
import { api } from "../host/ipc";
import { errorText, isErrorKind } from "../host/errors";
import { unsavedDrafts } from "../host/query";
import { t, type Key } from "../i18n/strings";
import { pageName } from "../rules/organizer";
import { leavesFor } from "./leave-pane";
import { notify, type NoticeHandle } from "../ui/notify";
import { openDocument } from "./document-controller-open";
import { drawPaneConflict, keepDiscardedText } from "./document-controller-save";
import { panes, view } from "./document-controller-state";
import { redrawReading } from "./document-controller-surfaces";
import { documentSessions } from "./document-session";
import { activeDoc } from "./layout";
import { withdrawRemovedNotices } from "./sheet-notices";
import { openVaultRoot, vaultVisit } from "./store";

/// Le cartelle di lavoro: il loro testo è il giornale delle celle e non il
/// file. A byte farebbe un file rotto, e innestarlo è una scelta da chiedere.
const WORKBOOK = /\.(?:xlsx|xlsm|xltx|xltm)$/iu;

export interface RemovedText {
  readonly doc: string;
  /// Il vault in cui la nota è sparita: è lì che torna, anche se intanto se ne
  /// è aperto un altro (FUB-001).
  readonly vault: string | undefined;
  readonly text: string;
}

/// Mostra l'avviso a galla con «Ricrea la nota» e rende lo stesso gesto, per
/// gli avvisi dei riquadri. Il gesto non rifiuta mai: ciò che non riesce lo
/// dice lui. Premuto due volte, scrive una volta sola.
export function offerRecreate(removed: RemovedText, message: Key): () => Promise<void> {
  const { doc, vault, text } = removed;
  let toast: NoticeHandle | null = null;
  let running: Promise<void> | null = null;
  let done = false;

  /// Il testo è già nella Cronologia: ripremere non ne fa un'altra copia.
  let inHistory = false;

  /// Dice com'è andata lasciando il gesto a portata di mano: un avviso solo,
  /// al posto di quello di prima. `sole`: il testo può non essere altrove, e
  /// l'avviso non cade per far posto ad altri.
  const offer = (key: Key, params: Record<string, string> = {}, sole = true): void => {
    toast?.withdraw();
    toast = notify(t(key, { doc: pageName(doc), ...params }), "guasto", { label: t("document.recreate"), run: recreate }, { sole });
  };
  /// Il testo è al sicuro: l'offerta se ne va da ogni posto che la mostrava.
  const settled = (): void => {
    done = true;
    toast?.withdraw();
    for (const pane of withdrawRemovedNotices(recreate)) {
      const frame = panes.get(pane);
      if (frame) view.drawConflict(frame, activeDoc(pane));
    }
  };

  /// La finestra è nel vault della nota, e non lo sta lasciando.
  const here = (): boolean => vaultVisit() !== null && openVaultRoot() === vault;

  /// La bozza della rimozione c'è ancora, con questo testo? Una nota rinata e
  /// salvata se l'è portata via, e può non essersi mai scritta. `null` se non
  /// si può sapere: il vault è chiuso.
  const drafted = (): Promise<boolean | null> =>
    unsavedDrafts(vault).then((drafts) => drafts.some((draft) => draft.doc === doc && draft.text === text), () => null);
  /// Mette il testo nella Cronologia della nota, come fa «Usa la versione su
  /// disco». `false` se la Cronologia è spenta o non riesce, e per un foglio,
  /// il cui testo non è una versione del file.
  const keepInHistory = async (): Promise<boolean> => {
    if (inHistory || WORKBOOK.test(doc)) return inHistory;
    try {
      await keepDiscardedText(doc, text, "document.recreate.kept_note", vault);
      inHistory = true;
    } catch (error) {
      console.error(error);
    }
    return inHistory;
  };
  /// Offre ancora il gesto dicendo dov'è il testo, dopo averlo controllato:
  /// in bozza (se `draft` lo dice), nella Cronologia, o soltanto qui.
  const offerKept = async (key: Key, draft: boolean | null): Promise<void> => {
    const kept: Key = draft ? "document.recreate.in_draft"
      : await keepInHistory() ? "document.recreate.in_history"
      : draft === null ? "document.recreate.maybe_draft" : "document.recreate.only_here";
    offer(key, { kept: t(kept) }, !draft && !inHistory);
  };

  const run = async (): Promise<void> => {
    const asked = vaultVisit();
    let found: Found;
    try {
      found = await create(removed);
    } catch (error) {
      const missing = isErrorKind(error, "not_found");
      if (asked === null || vaultVisit() !== asked || !here()) {
        // Nel mezzo il vault è stato chiuso e riaperto: la risposta era di
        // prima, e si richiede.
        if (here()) return run();
        // Di un vault che non è aperto l'host non sa niente, e risponde come
        // per un file che manca (o che lo sta chiudendo): non si racconta che
        // cosa ne è del file.
        if (missing || isErrorKind(error, "conflict")) return offerKept("document.recreate.vault_closed", await drafted());
      }
      if (missing && WORKBOOK.test(doc)) return offerKept("document.recreate.sheet_missing", await drafted());
      offer("document.recreate.failed", { reason: errorText(error) });
      return;
    }
    if (found.kind === "created" || found.text === text) {
      settled();
      // Il disco ha questo testo: la bozza che lo teneva non serve più, e alla
      // riapertura sarebbe un conflitto falso (IMP-047). Uno scarto non
      // riuscito non fa sembrare persa la nota.
      await documentSessions.discardRemovedDraft(doc, vault, text).catch((error: unknown) => console.error(error));
      // In un altro vault aprire la nota mostrerebbe un documento omonimo.
      if (!here()) return;
      try {
        await openDocument(found.id, { visit: vaultVisit() });
      } catch (error) {
        notify(t("document.recreate.not_opened", { doc: pageName(found.id), reason: errorText(error) }), "guasto");
      }
      return;
    }
    // Il riquadro mostra già del testo non confermato: resta lui, e l'offerta pure.
    // In un altro vault `doc` è il nome di un'altra nota: ai suoi campi non si
    // chiede niente, né prima né dopo l'attesa.
    if (!here()) return offerKept("document.recreate.reborn_elsewhere", await drafted());
    if (!await leavesFor(doc)) {
      if (!here()) return offerKept("document.recreate.reborn_elsewhere", await drafted());
      const reason = t("document.recreate.held");
      return offer("document.recreate.reborn_not_opened", { reason }, !await drafted());
    }
    // Il testo che una superficie tiene ancora entra nel buffer: è una modifica
    // come le altre, e senza questo passo il conflitto lo coprirebbe.
    const refused = here() ? await documentSessions.recordHeld(doc) : [];
    if (!here()) return offerKept("document.recreate.reborn_elsewhere", await drafted());
    // La nota rinata è già aperta e ha modifiche sue: metterci sopra questo
    // testo le farebbe sparire. La bozza è una per nota e adesso è di quelle
    // modifiche: questo testo va prima in un posto suo.
    if (refused.length > 0 || (documentSessions.isDirty(doc) && documentSessions.text(doc) !== text)) {
      return offerKept("document.recreate.busy", false);
    }
    // Senza base il testo rientra fermo, in conflitto: niente si scrive finché
    // chi scrive non sceglie. Da qui si segue la sua sessione e non il nome,
    // che dopo un'attesa può essere di un'altra nota.
    const restored = documentSessions.restore(doc, text, null);
    let failure: unknown = null;
    const opened = await openDocument(doc, { visit: vaultVisit() }).catch((error: unknown) => { failure = error; return false; });
    // La bozza si riscrive: quella della rimozione può non esserci più.
    const safe = await restored?.protect() ?? false;
    if (!restored?.alive()) {
      // La sessione si è chiusa prima di mettere il testo al sicuro: il vault è
      // cambiato, o la nota è sparita di nuovo.
      return offerKept(here() ? "document.recreate.reborn_closed" : "document.recreate.reborn_elsewhere", await drafted());
    }
    if (!opened) {
      offer("document.recreate.reborn_not_opened", { reason: errorText(failure) }, !safe);
      return;
    }
    const now = restored.id();
    drawPaneConflict(now);
    redrawReading(now);
    if (!safe) {
      offer("document.recreate.reborn_undrafted");
      return;
    }
    settled();
    notify(t("document.recreate.reborn", { doc: pageName(now) }), "info");
  };

  const recreate = (): Promise<void> => {
    if (done) return Promise.resolve();
    running ??= run()
      // Un guasto non previsto non toglie l'offerta: il testo è ancora qui.
      .catch((error: unknown) => { if (!done) offer("document.recreate.failed", { reason: errorText(error) }); else console.error(error); })
      .finally(() => { running = null; });
    return running;
  };

  offer(message, {}, false);
  return recreate;
}

/// Che cosa c'è al posto della nota: il file nato adesso (col nome che l'host
/// gli ha dato) o quello che c'era già, lasciato com'è.
type Found =
  | { readonly kind: "created"; readonly id: string }
  | { readonly kind: "there"; readonly id: string; readonly text: string };

/// Crea il file col testo, se non c'è. L'esclusiva è dell'host: vale anche per
/// un file nato mentre la scrittura era in volo. Un foglio si legge soltanto, e
/// rifiuta con `not_found` se manca.
async function create({ doc, vault, text }: RemovedText): Promise<Found> {
  if (WORKBOOK.test(doc)) return { kind: "there", id: doc, text: (await api.readDocument(doc, vault)).text };
  try {
    const receipt = await api.resourceWrite(doc, new TextEncoder().encode(text), null, vault);
    return { kind: "created", id: receipt.id };
  } catch (error) {
    if (!isErrorKind(error, "already_exists")) throw error;
    return { kind: "there", id: doc, text: (await api.readDocument(doc, vault)).text };
  }
}
