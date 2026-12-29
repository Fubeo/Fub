import { api } from "../host/ipc";
import type { DocumentWindowRequest } from "../host/contract";
import { activeDoc } from "./layout";
import { state, vaultOpening } from "./store";
import { onEvent } from "./kernel";
import { documentSessions, type DocumentSession } from "./document-session";
import { attachRemoteSurface, awaitRemoteSurface, DocumentWindowRefused, DocumentWindowSilent, DocumentWindowUnsupported, FREEZE_WAIT_MS, type RemoteArrival, type RemoteSurfaceHandle } from "./document-bridge";
import { showsFileBytes, textProfileFor } from "./document-controller";
import { pageName } from "../rules/mirrored";
import { notify } from "../ui/notify";
import { t } from "../i18n/strings";
import { platformSupports } from "../platform/capabilities";
import { confirm } from "../platform/confirm";
import { errorText } from "../host/errors";

/// La finestra nativa, e la sua distruzione in corso.
interface NativeWindow {
  label: string | null;
  closed: boolean;
  initiatedClose: boolean;
  destruction: { resolve: () => void; reject: (reason: Error) => void; timer: number } | null;
}
/// La finestra segue la **sessione**, non il path: una rinomina sposta lo
/// stesso owner sotto un altro id, e la finestra resta sua. Il documento di
/// adesso è sempre `owner.id` (vedi `docOf`).
interface WindowEntry extends NativeWindow {
  vault: string;
  owner: DocumentSession;
  handle: RemoteSurfaceHandle;
  closing: Promise<boolean> | null;
  /// La finestra è morta da sola e la si sta lasciando (`recoverClosed`):
  /// chi svuota le finestre aspetta questa promessa invece di dire di no.
  recovering: Promise<void> | null;
}
/// Una finestra che l'host elenca e questa pagina non ha aperto: è rimasta
/// dalla pagina di prima (una ricarica, un ripristino). Finché non si riprende
/// nessuno sa se ha testo suo.
interface Stray extends NativeWindow {
  label: string;
  request: DocumentWindowRequest;
  /// Le rinomine sentite da quando la si conosce: lei non le sa.
  renames: { from: string; to: string }[];
  arrival: RemoteArrival | null;
  /// Ha risposto alla chiamata in corso: non è muta, anche se la si riprende dopo.
  answered: boolean;
  /// Ha risposto, ma non si è lasciata riprendere.
  refused: boolean;
  /// Ha risposto e la si sta riprendendo: da qui la lascia chi la riprende.
  attaching: boolean;
  /// Finisce quando la finestra è ripresa, non si riprende o si chiude; può
  /// non finire mai. Chi non riesce a riprenderla ne lascia una nuova.
  settled: Settled;
  /// La distruzione in corso: chi la riprende intanto ne aspetta l'esito.
  destroying: Promise<void> | null;
  closing: Promise<boolean> | null;
}
interface Settled { promise: Promise<void>; resolve: () => void }
function unsettled(): Settled {
  let resolve: () => void = () => {};
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}
const strays = new Map<string, Stray>();
let listing: Promise<void> | null = null;
const windows = new Map<string, WindowEntry>();
const closedDuringOpen = new Set<string>();
const requestedDuringOpen = new Set<string>();
let listeners: (() => void)[] = [];
let installing: Promise<void> | null = null;
let opening = 0;
/// Chi tiene gli ascoltatori anche senza finestre (`watchDocumentWindows`).
let watching = 0;
let rootDraining: Promise<boolean> | null = null;

function docOf(entry: WindowEntry): string {
  return entry.owner.id;
}
function report(entry: WindowEntry, error: unknown): void {
  notify(t("windows.drain_failed", { doc: docOf(entry), reason: errorText(error) }), "guasto");
}
function findWindow(label: string): WindowEntry | undefined {
  for (const entry of windows.values()) if (entry.label === label) return entry;
  return undefined;
}
function releaseListenersIfIdle(): void {
  if (windows.size || strays.size || installing || opening || listing) return;
  closedDuringOpen.clear();
  requestedDuringOpen.clear();
  if (watching) return;
  for (const remove of listeners.splice(0)) remove();
}
/// L'evento nativo che una finestra non c'è più. Vero se la si aspettava.
function destroyed(entry: NativeWindow): boolean {
  entry.closed = true;
  if (!entry.destruction) return false;
  globalThis.clearTimeout(entry.destruction.timer);
  entry.destruction.resolve();
  entry.destruction = null;
  return true;
}
/// La X di una finestra, chiesta dal sistema.
function closeRequested(label: string): void {
  void closeDocumentWindowByLabel(label).catch((error: unknown) => {
    const entry = findWindow(label);
    if (entry) report(entry, error);
  });
}
async function installListeners(): Promise<void> {
  if (listeners.length === 2) return;
  if (installing) return installing;
  installing = (async () => {
    const removeClosed = await api.onDocumentWindowClosed(({ label }) => {
      const stray = strays.get(label);
      if (stray) {
        strayClosed(stray);
        return;
      }
      const entry = findWindow(label);
      if (!entry) {
        if (listing || [...windows.values()].some((window) => window.label === null)) closedDuringOpen.add(label);
        return;
      }
      if (!destroyed(entry) && !entry.initiatedClose) recoverClosed(entry);
    });
    try {
      const removeRequested = await api.onDocumentWindowCloseRequested(({ label }) => {
        if (!findWindow(label) && !strays.has(label) && opening) {
          requestedDuringOpen.add(label);
          return;
        }
        closeRequested(label);
      });
      listeners = [removeClosed, removeRequested];
    } catch (error) {
      removeClosed();
      throw error;
    }
  })();
  try {
    await installing;
  } finally {
    installing = null;
    releaseListenersIfIdle();
  }
}

/** Native close-requested is intercepted by the host until this drain succeeds.
 * `at` is the byte of the note the window opens on. */
export async function openCurrentInNewWindow(doc: string | null = activeDoc() ?? state.currentDoc, at: number | null = null): Promise<void> {
  // Una piattaforma con una finestra sola (mobile) non ne apre altre: le voci
  // non vengono offerte, e chi arriva qui lo stesso riceve la ragione.
  if (!platformSupports("multipleWindows")) {
    notify(t("windows.unavailable"), "info");
    return;
  }
  const vault = state.vaultRoot;
  if (!doc || !vault) {
    notify(t("docsearch.no_doc"), "guasto");
    return;
  }
  // The window shares the text buffer of a document: the bytes of a media
  // file have none, and a surface that is not text has no window to mount.
  if (showsFileBytes(doc)) {
    notify(t("windows.not_text", { doc: pageName(doc) }), "info");
    return;
  }
  opening++;
  try {
    await installListeners();
    const { request, handle } = await attachRemoteSurface(doc, vault, (source) => textProfileFor(doc, source), at);
    const owner = documentSessions.get(doc);
    if (!owner || state.vaultRoot !== vault) {
      await handle.dispose();
      throw new Error(t("windows.error.session_gone"));
    }
    const entry: WindowEntry = { label: null, vault, owner, handle, closed: false,
      initiatedClose: false, closing: null, recovering: null, destruction: null };
    windows.set(handle.surfaceId, entry);
    try {
      const { label } = await api.openDocumentWindow(request);
      if (!label || findWindow(label)) throw new Error(t("windows.error.bad_identity"));
      entry.label = label;
      if (closedDuringOpen.delete(label)) {
        entry.closed = true;
        recoverClosed(entry);
      } else if (requestedDuringOpen.delete(label)) {
        await closeDocumentWindowByLabel(label);
      }
    } catch (error) {
      if (!entry.closed) {
        await handle.dispose();
        windows.delete(handle.surfaceId);
      }
      throw error;
    }
  } catch (error) {
    if (error instanceof DocumentWindowUnsupported) notify(t("windows.not_text", { doc: pageName(doc) }), "info");
    else notify(t("windows.open_failed", { reason: errorText(error) }), "guasto");
  } finally {
    opening--;
    // La X di una finestra che non era quella in apertura: adesso si serve.
    const asked = opening ? [] : [...requestedDuringOpen];
    releaseListenersIfIdle();
    for (const label of asked) {
      requestedDuringOpen.delete(label);
      closeRequested(label);
    }
  }
}

/// Per tutta la vita della pagina la X di ogni finestra trova chi la ascolta,
/// anche di una che questa pagina non conosce: chiesta dalla pagina di prima e
/// nata dopo che l'elenco era già stato letto. E le finestre non ancora riprese
/// seguono le rinomine della loro nota. Il disposer smette.
export function watchDocumentWindows(): () => void {
  if (!platformSupports("multipleWindows")) return () => {};
  watching++;
  void installListeners().catch((error: unknown) => {
    notify(t("windows.list_failed", { reason: errorText(error) }), "guasto");
  });
  const renamed = ({ from, to }: { from: string; to: string }): void => {
    for (const stray of strays.values()) if (stray.request.vault === state.vaultRoot) stray.renames.push({ from, to });
  };
  const unheard = [onEvent("document_renamed", renamed), onEvent("entry_renamed", renamed)];
  void adoptDocumentWindows();
  return () => {
    for (const remove of unheard) remove();
    watching--;
    releaseListenersIfIdle();
  };
}

/// Riprende le finestre rimaste da una pagina principale di prima. Quali sono
/// lo dice l'host: una pagina appena caricata non ricorda niente. Quelle del
/// vault aperto si riattaccano alla loro nota, le altre aspettano che si apra
/// il loro. Mentre un vault si apre (`vaultOpening`) si chiamano soltanto: il
/// confronto aspetta le bozze. Chi apre il vault richiama alla fine. Si chiama anche prima di ogni svuotamento; costa una domanda
/// all'host e nient'altro se non ne resta.
export function adoptDocumentWindows(): Promise<void> {
  if (!platformSupports("multipleWindows")) return Promise.resolve();
  listing ??= (async () => {
    if (!unknown(await api.listDocumentWindows()).length) return;
    // Prima gli ascoltatori, poi l'elenco che vale: una finestra che si chiude
    // in mezzo non resta segnata viva.
    await installListeners();
    for (const { label, request } of unknown(await api.listDocumentWindows())) {
      if (closedDuringOpen.delete(label)) continue;
      strays.set(label, { label, request, closed: false, initiatedClose: false, destruction: null,
        renames: [], arrival: null, answered: false, refused: false, attaching: false, settled: unsettled(), destroying: null, closing: null });
    }
  })().catch((error: unknown) => {
    notify(t("windows.list_failed", { reason: errorText(error) }), "guasto");
  }).finally(() => {
    listing = null;
    for (const stray of strays.values()) {
      if (stray.request.vault === state.vaultRoot && !stray.arrival && !stray.initiatedClose) adopt(stray);
    }
    releaseListenersIfIdle();
  });
  return listing;
}
function unknown(listed: Awaited<ReturnType<typeof api.listDocumentWindows>>): typeof listed {
  return listed.filter(({ label, request }) => !strays.has(label) && !findWindow(label)
    && ![...windows.values()].some((entry) => entry.handle.channel === request.channel));
}

/// Il nome della nota adesso, per chi ne sa uno di prima.
function nameNow(stray: Stray, doc: string): string {
  return stray.renames.reduce((name, { from, to }) => (name === from ? to : name), doc);
}
function nameOf(stray: Stray): string {
  return pageName(nameNow(stray, stray.request.document));
}

function adopt(stray: Stray): RemoteArrival {
  const arrival = awaitRemoteSurface(stray.request);
  stray.arrival = arrival;
  stray.answered = false;
  stray.refused = false;
  const { settled } = stray;
  void (async () => {
    await arrival.answered;
    stray.answered = true;
    await vaultSettled();
    if (stray.closed) return;
    if (stray.request.vault !== state.vaultRoot) {
      // Si è aperto un altro vault: aspetta di nuovo il suo.
      arrival.stop();
      stray.arrival = null;
      stray.settled = unsettled();
      settled.resolve();
      return;
    }
    stray.attaching = true;
    try {
      const { handle } = await arrival.attach((doc, source) => textProfileFor(doc, source), (doc) => nameNow(stray, doc));
      // La si sta distruggendo: l'evento e l'esito sono di chi distrugge, e la
      // finestra passa di mano soltanto dopo.
      await stray.destroying?.catch(() => {});
      const owner = documentSessions.get(handle.doc());
      if (!owner) {
        await handle.dispose();
        throw new Error(t("windows.error.session_gone"));
      }
      const entry: WindowEntry = { label: stray.label, vault: stray.request.vault, owner, handle, closed: stray.closed,
        initiatedClose: false, closing: null, recovering: null, destruction: null };
      windows.set(handle.surfaceId, entry);
      strays.delete(stray.label);
      if (entry.closed) recoverClosed(entry, stray.initiatedClose ? "mute" : "alone");
    } catch (error) {
      // La nota non c'è più, o non si legge: il testo resta nella finestra, che
      // continua a dire di non essere collegata. Si riprova alla prossima
      // apertura del vault.
      arrival.stop();
      stray.arrival = null;
      stray.refused = true;
      stray.settled = unsettled();
      if (stray.closed) strayGone(stray);
      else notify(t("windows.adopt_failed", { doc: nameOf(stray), reason: errorText(error) }), "guasto");
    } finally {
      stray.attaching = false;
      settled.resolve();
    }
  })();
  return arrival;
}

function strayClosed(stray: Stray): void {
  if (destroyed(stray) || stray.initiatedClose) strays.delete(stray.label);
  else if (!stray.attaching) strayGone(stray);
  // Mentre la si riprende il canale serve ancora: chi la riprende salva.
  if (!stray.attaching) {
    stray.arrival?.stop();
    stray.settled.resolve();
  }
  releaseListenersIfIdle();
}
/// Morta da sola prima di essere ripresa: delle sue ultime battute non si sa
/// niente, e lo si dice.
function strayGone(stray: Stray): void {
  strays.delete(stray.label);
  if (!stray.initiatedClose) notify(t("windows.closed_alone", { doc: nameOf(stray) }), "guasto");
  releaseListenersIfIdle();
}

/// Vero se `what` finisce entro `ms`.
async function within(what: Promise<unknown>, ms: number): Promise<boolean> {
  let timer = 0;
  const late = new Promise<boolean>((resolve) => { timer = globalThis.setTimeout(() => { resolve(false); }, ms); });
  try {
    return await Promise.race([what.then(() => true), late]);
  } finally {
    globalThis.clearTimeout(timer);
  }
}
/// Quando nessun vault si sta più aprendo.
async function vaultSettled(): Promise<void> {
  for (let over = vaultOpening(); over; over = vaultOpening()) await over;
}

/// Perché una finestra rimasta indietro non si è ripresa: `silent` è stata
/// chiamata e ha taciuto per tutta l'attesa, `opening` aspetta un vault che
/// ancora si apre, `elsewhere` è di un altro vault, `unlinked` ha risposto ma
/// non si riattacca.
type Doubt = "silent" | "opening" | "elsewhere" | "unlinked";

/// Dà a una finestra rimasta indietro il tempo di essere ripresa, e dice
/// perché non lo è; `null` se è ripresa, chiusa, o la si sta già distruggendo.
/// Il tempo di rispondere parte dalla chiamata, mai dall'apertura del vault;
/// chi ha risposto aspetta la fine dell'apertura, che ha un limite suo.
async function arrived(stray: Stray): Promise<Doubt | null> {
  while (strays.has(stray.label) && !stray.destroying) {
    if (stray.request.vault !== state.vaultRoot) {
      if (!await within(vaultSettled(), HUNG_AFTER_MS)) return "opening";
      if (stray.request.vault !== state.vaultRoot) return "elsewhere";
      continue;
    }
    if (stray.refused) return "unlinked";
    const arrival = stray.arrival ?? adopt(stray);
    const settled = stray.settled.promise;
    if (!await within(Promise.race([arrival.answered, settled]), FREEZE_WAIT_MS)) return "silent";
    if (!await within(settled, HUNG_AFTER_MS) && !stray.attaching) return "opening";
    await settled;
  }
  return null;
}
/// Se il motivo detto a chi decide è ancora vero.
function holds(stray: Stray, doubt: Doubt): boolean {
  switch (doubt) {
    case "silent": return stray.request.vault === state.vaultRoot && !stray.answered;
    case "opening": return vaultOpening() !== null;
    case "elsewhere": return stray.request.vault !== state.vaultRoot && !vaultOpening();
    case "unlinked": return stray.refused;
  }
}
/// Chiude una finestra rimasta indietro, dopo averle dato il tempo di essere
/// ripresa (`known`: lo ha già avuto, ed ecco com'è finita): chi insiste con la
/// X trova la stessa attesa e la stessa domanda. Se intanto è stata ripresa si
/// chiude come tutte le altre, salvando. Se no il suo testo può essere solo lì:
/// la decisione è di chi l'ha scritto, e un sì vale soltanto per il motivo che
/// gli si è detto.
function closeStray(stray: Stray, known: Doubt | null = null): Promise<boolean> {
  stray.closing ??= (async () => {
    for (let doubt = known; ; doubt = null) {
      if (!doubt || !holds(stray, doubt)) doubt = await arrived(stray);
      if (findWindow(stray.label)) return closeDocumentWindowByLabel(stray.label);
      if (!doubt || !strays.has(stray.label)) return true;
      const doc = nameOf(stray);
      const agreed = await confirm(
        doubt === "elsewhere" ? t("windows.stray.elsewhere", { doc, vault: pageName(stray.request.vault) }) : t(`windows.stray.${doubt}`, { doc }),
        { title: t("windows.stray.title"), okLabel: t("windows.stray.close"), cancelLabel: t("windows.stray.keep"), danger: true },
      );
      // Mentre si decideva può aver risposto, o essersi chiusa da sé.
      if (!strays.has(stray.label) && !findWindow(stray.label)) return true;
      if (!agreed) return false;
      if (stray.attaching) await stray.settled.promise;
      if (findWindow(stray.label)) return closeDocumentWindowByLabel(stray.label);
      if (!strays.has(stray.label)) return true;
      if (!holds(stray, doubt)) continue;
      try {
        stray.destroying = destroyNative(stray);
        await stray.destroying;
        // Ha risposto proprio adesso: chi l'ha ripresa sta salvando.
        if (stray.attaching) await stray.settled.promise;
        return true;
      } catch (error) {
        if (stray.attaching) await stray.settled.promise;
        if (stray.closed) return true;
        if (findWindow(stray.label)) return closeDocumentWindowByLabel(stray.label);
        notify(t("windows.drain_failed", { doc, reason: errorText(error) }), "guasto");
        return false;
      } finally {
        stray.destroying = null;
      }
    }
  })().finally(() => { stray.closing = null; });
  return stray.closing;
}

function sameOwner(entry: WindowEntry): boolean {
  return state.vaultRoot === entry.vault && documentSessions.get(docOf(entry)) === entry.owner
    && entry.owner.snapshot().lifecycle === "open";
}

async function saveConfirmed(entry: WindowEntry): Promise<boolean> {
  if (!sameOwner(entry)) throw new Error(t("windows.error.owner_changed"));
  const dirty = await documentSessions.flush(docOf(entry));
  if (!sameOwner(entry)) throw new Error(t("windows.error.owner_changed_saving"));
  const doc = docOf(entry);
  if (dirty || documentSessions.isDirty(doc) || documentSessions.saveState(doc) === "conflitto") {
    await documentSessions.flushDraft(doc);
    return false;
  }
  return true;
}
/// La nota della finestra non c'è più (cancellata, sparita dal disco): la sua
/// sessione si è chiusa per sempre e ha già messo in bozza ciò che andava
/// tenuto. La finestra non ha niente da congelare né da salvare, e si chiude
/// (audit #513, scenario A): rifiutarla per sempre non protegge nessun testo.
function ownerGone(entry: WindowEntry): boolean {
  return entry.handle.ownerClosed();
}
async function release(entry: WindowEntry): Promise<void> {
  if (!ownerGone(entry) && !await saveConfirmed(entry)) throw new Error(t("windows.error.changed_closing"));
  await entry.handle.dispose();
  windows.delete(entry.handle.surfaceId);
  releaseListenersIfIdle();
}
/// Che cosa si dice di una finestra che non c'è più, secondo chi l'ha chiusa:
/// salvata, o col salvataggio non confermato.
const CLOSED_WORDS = {
  alone: ["windows.closed_alone", "windows.closed_alone_unsaved"],
  mute: ["windows.hung_closed", "windows.hung_closed_unsaved"],
  asked: ["windows.closed_asked", "windows.closed_asked_unsaved"],
} as const;
/// La finestra è morta da sola (crash, chiusa dal sistema) senza passare dalla
/// chiusura di Fub (audit #513, scenario B). Non si deduce che la sua coda
/// fosse vuota: la finestra non può più dire se l'ultima battuta era partita.
/// Ma la sessione della finestra principale ha il testo di tutto ciò che la
/// finestra aveva confermato: lo si salva da lì (o in bozza), la finestra si
/// lascia — mai un blocco per sempre di cambio vault e chiusura — e chi usa Fub
/// sa che le ultime battute non confermate possono mancare. Con `mute` l'ha
/// chiusa la persona, che la sapeva muta, e l'avviso non dice «da sola»; con `asked` l'ha
/// chiusa Fub, dopo che aveva confermato tutto: non le manca niente.
function recoverClosed(entry: WindowEntry, how: "alone" | "mute" | "asked" = "alone"): void {
  if (entry.recovering) return;
  entry.recovering = (async () => {
    // Una chiusura o uno svuotamento già in corso finiscono prima: possono
    // aver lasciato la finestra loro, salvando.
    await entry.closing?.catch(() => false);
    await rootDraining?.catch(() => false);
    // Lasciata da loro, la finestra è uscita col salvataggio confermato.
    const outcome = windows.get(entry.handle.surfaceId) === entry ? await letGo(entry) : "saved";
    if (outcome === "gone") notify(t("windows.closed_gone", { doc: pageName(docOf(entry)) }), "info");
    else {
      const [saved, unsaved] = CLOSED_WORDS[how];
      const kind = how === "asked" && outcome === "saved" ? "info" : "guasto";
      notify(t(outcome === "saved" ? saved : unsaved, { doc: pageName(docOf(entry)) }), kind);
    }
  })().finally(() => { entry.recovering = null; });
}
/// Lascia una finestra che non può più confermare niente (morta, o muta e
/// già distrutta): salva dalla sessione della finestra principale, o in bozza,
/// e rilascia la superficie. Dice se la nota non c'era più, o se il
/// salvataggio è confermato. La nota sparita si guarda prima del rilascio:
/// rilasciata, anche la sessione salvata di una finestra si chiude.
async function letGo(entry: WindowEntry): Promise<"gone" | "saved" | "unsaved"> {
  const gone = ownerGone(entry);
  let saved = true;
  if (!gone) {
    try {
      saved = sameOwner(entry) && await saveConfirmed(entry);
    } catch {
      saved = false;
    }
  }
  try {
    await entry.handle.dispose();
  } catch (error) {
    // Il rilascio fallito tiene viva la sessione (con il suo prestito): il
    // testo resta nella finestra principale. La finestra non tiene più
    // niente, e si lascia comunque.
    report(entry, error);
  }
  windows.delete(entry.handle.surfaceId);
  releaseListenersIfIdle();
  return gone ? "gone" : saved ? "saved" : "unsaved";
}

/// Quanto si aspetta una finestra che non risponde al congelamento prima di
/// trattarla da appesa: tre richieste da `FREEZE_WAIT_MS` (5 s), 15 s in
/// tutto. Una finestra occupata (un incollato enorme, l'impaginazione di una
/// nota lunga) può tenere ferma la sua pagina qualche secondo, e dopo la prima
/// richiesta mancata risponde; 15 s sono anche l'attesa più lunga che la
/// finestra stessa concede alla principale (`KEEP_WAIT_MS` nel ponte). Oltre,
/// chi chiude Fub non deve restare fermo davanti a una finestra che non dirà
/// più niente.
const HUNG_AFTER_MS = 15_000;
const SILENT_FREEZES = Math.ceil(HUNG_AFTER_MS / FREEZE_WAIT_MS);

/// Congela la finestra, riprovando finché tace entro `HUNG_AFTER_MS`. Il
/// silenzio non è mai «coda vuota»: oltre il tempo limite la finestra è
/// `hung`, e chi la svuota la lascia salvando dalla finestra principale e
/// dicendo che le sue ultime battute non confermate possono mancare. Un
/// rifiuto vero (sessione cambiata, vault chiuso) resta un rifiuto.
async function freezeOrHung(entry: WindowEntry): Promise<"frozen" | "hung"> {
  for (let attempt = 1; ; attempt++) {
    try {
      await freeze(entry);
      return "frozen";
    } catch (error) {
      if (!(error instanceof DocumentWindowSilent)) throw error;
      if (attempt >= SILENT_FREEZES) return "hung";
      if (attempt === 1) notify(t("windows.hung_waiting", { doc: pageName(docOf(entry)) }), "info");
    }
  }
}
/// La finestra muta si distrugge **prima** di salvare: da lì non arriva più
/// niente, e il salvataggio dalla principale prende anche le battute in volo
/// arrivate fino all'ultimo. Una risposta arrivata dopo il tempo limite, ma
/// prima della distruzione, vale ancora: la coda svuotata chiude la finestra
/// come sempre, senza avviso; un rifiuto la tiene aperta.
async function abandonHung(entry: WindowEntry): Promise<void> {
  const late = entry.closed ? null : entry.handle.lateAnswer();
  if (late?.kind === "refused") throw new DocumentWindowRefused(late.reason);
  if (late?.kind === "drained") {
    if (ownerGone(entry)) {
      await nativeClose(entry);
      notify(t("windows.closed_gone", { doc: pageName(docOf(entry)) }), "info");
      return;
    }
    if (!sameOwner(entry)) throw new Error(t("windows.error.changed_draining"));
    if (!await saveConfirmed(entry)) throw new Error(t("windows.error.save_unconfirmed_doc", { doc: docOf(entry) }));
    await nativeClose(entry);
    return;
  }
  if (!entry.closed) {
    try {
      await destroyNative(entry);
    } catch (error) {
      // Distrutta anche con un errore: si lascia lo stesso.
      if (!entry.closed) throw error;
    }
  }
  const outcome = await letGo(entry);
  const doc = pageName(docOf(entry));
  if (outcome === "gone") notify(t("windows.closed_gone", { doc }), "info");
  else notify(t(outcome === "saved" ? "windows.hung_closed" : "windows.hung_closed_unsaved", { doc }), "guasto");
}

async function freeze(entry: WindowEntry): Promise<void> {
  if (entry.closed || ownerGone(entry)) return;
  if (!sameOwner(entry)) throw new Error(t("windows.error.session_changed"));
  await entry.handle.freeze(); // Child has stopped input and main has acknowledged its final seq.
  if (!sameOwner(entry)) throw new Error(t("windows.error.changed_draining"));
}
/// Chiede al guscio di distruggere la finestra e aspetta l'evento che lo
/// conferma. Distruggere non chiede niente alla pagina della finestra: riesce
/// anche se la pagina non risponde più.
async function destroyNative(entry: NativeWindow): Promise<void> {
  if (!entry.label) throw new Error(t("windows.error.still_opening"));
  entry.initiatedClose = true;
  const destroyed = new Promise<void>((resolve, reject) => {
    const timer = globalThis.setTimeout(() => {
      entry.destruction = null;
      reject(new Error(t("windows.error.destroy_unconfirmed")));
    }, 5000);
    entry.destruction = { resolve, reject, timer };
  });
  try {
    await Promise.all([api.closeDocumentWindow({ label: entry.label }), destroyed]);
    if (!entry.closed) throw new Error(t("windows.error.close_event_missing"));
  } catch (error) {
    if (entry.destruction) {
      globalThis.clearTimeout(entry.destruction.timer);
      entry.destruction.reject(new Error(t("windows.error.close_incomplete")));
      entry.destruction = null;
    }
    if (!entry.closed) entry.initiatedClose = false;
    throw error;
  }
}
async function nativeClose(entry: WindowEntry): Promise<void> {
  if (entry.closed) { await release(entry); return; }
  try {
    await destroyNative(entry);
  } catch (error) {
    // Distrutta anche se la chiusura ha risposto con un errore: la finestra
    // non c'è più, e la si lascia come una finestra morta.
    if (entry.closed) recoverClosed(entry, "asked");
    throw error;
  }
  try {
    await release(entry);
  } catch (error) {
    // La finestra è già distrutta: un salvataggio non confermato adesso non
    // può tenerla aperta, la si lascia dicendolo.
    recoverClosed(entry, "asked");
    throw error;
  }
}

/** Freeze *all* surfaces before saving any document. Silence is never an empty
 * queue: a window mute past `HUNG_AFTER_MS` is destroyed and saved from the
 * main session, and the person is told what it had not confirmed. */
export async function drainDocumentWindows(scope: "vault" | "app" = "vault"): Promise<boolean> {
  if (rootDraining) return false;
  // Prima quelle rimaste da una pagina di prima: riprese si svuotano con le
  // altre, mute o di un altro vault le decide la persona, una per volta.
  await adoptDocumentWindows();
  const left = [...strays.values()].filter((stray) => scope === "app" || stray.request.vault === state.vaultRoot);
  const doubts = await Promise.all(left.map(arrived));
  for (const [index, stray] of left.entries()) {
    if (strays.has(stray.label) && !await closeStray(stray, doubts[index])) return false;
  }
  if (rootDraining) return false;
  // Una finestra morta da sola si sta lasciando, o la sua X la sta chiudendo:
  // si aspetta il suo salvataggio, poi si guarda ciò che resta.
  // Non si segna lo svuotamento mentre si aspetta: chi si sta lasciando
  // aspetta a sua volta uno svuotamento già partito.
  for (;;) {
    const going = [...windows.values()].flatMap((entry) => [entry.recovering, entry.closing].filter((each) => each !== null));
    if (!going.length) break;
    await Promise.allSettled(going);
    if (rootDraining) return false;
  }
  const entries = [...windows.values()];
  if (opening || entries.some((entry) => !entry.label || entry.closed)) {
    notify(t("windows.drain_opening"), "info");
    return false;
  }
  if (!entries.length) return true;
  let finish: (drained: boolean) => void = () => {};
  rootDraining = new Promise<boolean>((resolve) => { finish = resolve; });
  let drained = false;
  // La finestra di cui ci si occupa: è lei che l'avviso nomina.
  let at = entries[0];
  try {
    const barriers = await Promise.allSettled(entries.map(freezeOrHung));
    // Una finestra muta oltre il tempo limite si lascia dopo le altre, senza
    // pretendere il salvataggio confermato: lo dice l'avviso. La finestra di
    // una nota che non c'è più non ha niente da salvare; si guarda adesso:
    // dopo il rilascio anche la sessione salvata si chiude.
    const hung: WindowEntry[] = [];
    const frozen: WindowEntry[] = [];
    const gone: WindowEntry[] = [];
    const live: WindowEntry[] = [];
    barriers.forEach((barrier, index) => {
      const entry = at = entries[index];
      if (barrier.status === "rejected") throw barrier.reason;
      if (barrier.value === "hung") { hung.push(entry); return; }
      frozen.push(entry);
      (ownerGone(entry) ? gone : live).push(entry);
    });
    const saved = new Set<DocumentSession>();
    for (const entry of live) {
      if (saved.has(entry.owner)) continue;
      at = entry;
      if (!await saveConfirmed(entry)) throw new Error(t("windows.error.save_unconfirmed_doc", { doc: docOf(entry) }));
      saved.add(entry.owner);
    }
    // A save may complete while a different local surface edits the same document.
    for (const entry of live) if (!ownerGone(entry) && (!sameOwner(entry) || documentSessions.isDirty(docOf(entry)))) {
      at = entry;
      throw new Error(t("windows.error.changed_draining_doc", { doc: docOf(entry) }));
    }
    for (const entry of frozen) await nativeClose(at = entry);
    for (const entry of hung) await abandonHung(at = entry);
    for (const entry of gone) notify(t("windows.closed_gone", { doc: pageName(docOf(entry)) }), "info");
    drained = true;
    return true;
  } catch (error) {
    for (const entry of entries) entry.handle.thaw();
    notify(t("windows.drain_failed", { doc: docOf(at), reason: errorText(error) }), "guasto");
    return false;
  } finally {
    finish(drained);
    rootDraining = null;
  }
}

/** The native close request remains denied on failed save or missed acknowledgement. */
export async function closeDocumentWindowByLabel(label: string): Promise<boolean> {
  if (rootDraining) return false;
  // Un nome che questa pagina non conosce è di una finestra rimasta indietro.
  if (!findWindow(label) && !strays.has(label)) await adoptDocumentWindows();
  const stray = strays.get(label);
  if (stray) return closeStray(stray);
  const entry = findWindow(label);
  if (!entry || rootDraining) return false;
  if (entry.closing) return entry.closing;
  entry.closing = (async () => {
    try {
      if (ownerGone(entry)) {
        await nativeClose(entry);
        notify(t("windows.closed_gone", { doc: pageName(docOf(entry)) }), "info");
        return true;
      }
      if (await freezeOrHung(entry) === "hung") {
        await abandonHung(entry);
        return true;
      }
      if (!await saveConfirmed(entry)) throw new Error(t("windows.error.save_unconfirmed"));
      await nativeClose(entry);
      return true;
    } catch (error) {
      entry.handle.thaw();
      report(entry, error);
      return false;
    }
  })();
  try {
    return await entry.closing;
  } finally {
    entry.closing = null;
  }
}

export function pendingDocumentWindows(): string[] {
  return [...windows.values(), ...strays.values()].map((entry) => entry.label).filter((label): label is string => label !== null);
}
