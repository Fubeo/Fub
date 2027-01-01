// L'apertura di un vault, come servizio.
//
// È la sequenza che porta la finestra da un vault all'altro: ciò che resta del
// vault di prima viene scritto, l'host apre quello nuovo, le sessioni vecchie
// si smontano, lo stato di vista si ricarica, le bozze rientrano, e solo allora
// il vault si annuncia a chi lo ascolta. L'ordine è la regola — ogni passo
// presuppone il precedente — e per questo vive in un posto solo, che ogni
// shell compone.
//
// Non disegna. I pochi passi che toccano la resa — il nome del vault, la
// barra laterale, le view dichiarate, la rail, gli avvisi — sono **porte**: la shell
// le dichiara quando crea la sessione, nella forma di `setSidePanelController`
// (`ui/side-panels.ts`).
import { api } from "../host/ipc";
import { errorText, isErrorKind } from "../host/errors";
import { vaultStatus } from "../host/query";
import { plural, t } from "../i18n/strings";
import { allCommands, keybindingKey, loadKeyOverrides } from "../ui/commands";
import { conflictMessage } from "../ui/key-conflicts";
import { showBesideField, type NoticeAction, type Tone } from "../ui/notify";
import { openDocument, openingsSoFar, recoverDrafts, resetDocumentsForVault, synchronize } from "./document-controller";
import { Closing } from "./document-session-held";
import { documentSessions, flushPendingSave } from "./document-session";
import { expectReload, giveBackFocus, heldNotice, holdDocumentSurfaces, recordEverything, releaseDocumentSurfaces } from "./hold-surfaces";
import { heldFields } from "./open-fields";
import { adoptDocumentWindows, drainDocumentWindows } from "./document-windows";
import { activeTab, loadLayout } from "./layout";
import { setPrimaryViews } from "../ui/primary-views";
import { loadOrganization } from "./organization";
import { preferredPaneMode } from "./pane-mode";
import { enterVault, leaveVault } from "./kernel";
import { emit, enterVaultVisit, leaveVaultVisit, loadActiveSpace, loadExpanded, loadExplorerSort, settleStateWrites, state, vaultOpened, vaultOpens, waitingWrites } from "./store";
import { beforeNote, loadCommandSpecs } from "./vault";
import { loadCommandMemory } from "./command-memory";
import { flushViewState } from "./flush-view";
import { loadSpots } from "./resume";
import { flushMarginLayouts, waitingMarginLayouts } from "../ui/margin/vault-layout";
import { loadReadProgress } from "../ui/read-progress";
import { reloadWithNotice } from "../ui/intents";
import { createTurnQueue, type Turn } from "./vault-queue";

/// Ciò che l'apertura di un vault chiede alla shell che la compone.
///
/// Sono chiamate **dentro** la sequenza, nell'ordine in cui `open` le incontra:
/// nessuna può essere rimandata a dopo, e nessuna deve aprire un vault a sua
/// volta.
export interface VaultSessionPorts {
  /// La finestra che ha montato la shell è ancora viva? È il valore di
  /// `alive` per chi apre senza passarne uno; la sequenza lo richiede dopo
  /// ogni attesa e, se risponde no, si ferma senza toccare altro.
  alive(): boolean;
  /// Un avviso all'utente, con il gesto che offre se ne ha uno.
  notify(message: string, tone?: Tone, action?: NoticeAction): void;
  /// Accende o spegne il segnale «questo vault non è sorvegliato»; acceso,
  /// porta il gesto che lo rimette (riaprire il vault).
  setWatcherOff(off: boolean, reopen?: () => Promise<void>): void;
  /// Mostra il nome del vault appena aperto. Arriva **prima** che
  /// `state.vaultRoot` cambi.
  showVaultName(root: string): void;
  /// La barra laterale del vault che entra: la vista che aveva se ci si era
  /// già stati (anche riaprendolo), i file altrimenti — mai quella del vault
  /// di prima (#237 R07). Arriva fra il segnale `vault` e il segnale
  /// `documents`; la ricerca scritta la ritrova il suo pannello sul segnale.
  enterSidebar(root: string): void;
  /// Scopre e monta le view che il vault dichiara. La sequenza l'attende
  /// insieme all'elenco dei comandi e agli accordi; se rifiuta, il guasto si
  /// dice e l'apertura prosegue.
  mountDeclaredViews(): Promise<void>;
  /// Riallinea la rail alle view appena montate.
  syncRail(): void;
}

/// Com'è finita una scelta. `opened`: la finestra mostra ciò che si è chiesto.
/// `stayed`: è rimasta dov'era, e un avviso ha già detto perché. `overtaken`:
/// un'altra scelta è venuta dopo, ed è lei a decidere che cosa si vede.
export type OpenOutcome = "opened" | "stayed" | "overtaken";

/// Un cambio di vault che l'host fa da sé (la demo si apre, si azzera e si
/// chiude là): la finestra lo segue.
export interface VaultChange {
  /// Cambia vault nell'host, a vault corrente già salvato, e ne dà la radice;
  /// `null` se non ne resta uno da mostrare.
  prepare(): Promise<string | null>;
  /// Lascia aperto nell'host il vault da cui si viene, per chi ci tornerà.
  keepLeft?: boolean;
  /// Disfa `prepare` se il vault nuovo non si apre, e dice dove tornare.
  undo?(): Promise<string | null>;
  /// Mostra la finestra senza vault.
  showEmpty(): Promise<void>;
}

/// L'apertura di un vault, per chi la chiede.
///
/// Le quattro porte passano da **una fila sola** (`vault-queue.ts`): due
/// richieste vicine non si intrecciano mai nell'host, e fra le scelte in attesa
/// vale l'ultima, che aspetta quella in corso dieci secondi al massimo.
export interface VaultSession {
  /// Apre `dir` con la procedura intera.
  ///
  /// `alive` dice se chi ha chiesto c'è ancora (per default la porta omonima).
  open(dir: string, alive?: () => boolean): Promise<OpenOutcome>;
  /// Segue un cambio di vault che fa l'host (la demo), nella stessa fila: prima
  /// mette al sicuro ciò che resta del vault corrente. `name` è come si chiama
  /// a chi aspetta.
  switchTo(name: string, change: VaultChange, alive?: () => boolean): Promise<OpenOutcome>;
  /// Chiude nell'host il vault corrente e lo riapre: watcher, indici e lock
  /// ripartono. Prima scrive ciò che è in sospeso; se qualcosa non si scrive,
  /// lo dice e non chiude niente.
  reopen(alive?: () => boolean): Promise<void>;
  /// Chiude il vault corrente e riporta la finestra al benvenuto. Prima scrive
  /// ciò che è in sospeso; se qualcosa non si scrive, lo dice e non chiude
  /// niente. Il benvenuto arriva con una ricarica, la stessa del ripristino da
  /// una copia completa: è l'unico modo in cui nessun pannello resta con lo
  /// stato del vault chiuso.
  close(alive?: () => boolean): Promise<void>;
}

/// La chiave con cui la ricarica di «Chiudi il vault» salta il vault iniziale.
const CLOSED_VAULT = "fub.vault-closed";

/// Vero una volta sola dopo «Chiudi il vault»: l'avvio va al benvenuto invece
/// di riaprire l'ultimo vault.
export function takeClosedVault(): boolean {
  try {
    const closed = sessionStorage.getItem(CLOSED_VAULT) !== null;
    sessionStorage.removeItem(CLOSED_VAULT);
    return closed;
  } catch {
    return false;
  }
}

/// La chiave del vault scelto mentre la pagina tornava al benvenuto.
const NEXT_VAULT = "fub.vault-next";

function openAfterReload(root: string): void {
  try {
    sessionStorage.setItem(NEXT_VAULT, root);
  } catch {
    // Senza storage si arriva al benvenuto, e lo si sceglie da lì.
  }
}

/// Il vault scelto mentre «Chiudi il vault» ricaricava la pagina, una volta
/// sola: l'avvio apre quello.
export function takeNextVault(): string | null {
  try {
    const next = sessionStorage.getItem(NEXT_VAULT);
    sessionStorage.removeItem(NEXT_VAULT);
    return next;
  } catch {
    return null;
  }
}

function forgetClosedVault(): void {
  try {
    sessionStorage.removeItem(CLOSED_VAULT);
  } catch {
    // Lo storage che ha appena scritto non manca adesso; se manca, non c'è segno.
  }
}

export function createVaultSession(ports: VaultSessionPorts): VaultSession {
  /// Chiude nell'host il vault che la finestra ha lasciato. Non ferma
  /// l'apertura: il vault nuovo è già aperto, e un guasto chiudendo il vecchio
  /// non deve lasciare la shell a metà. Si dice, voce per voce.
  /// Torna ciò che ha detto: una riapertura che poi fallisce ricarica la pagina, e
  /// lo ridice dopo.
  async function closeLeftVault(root: string): Promise<{ landed: boolean; troubles: string[] }> {
    // Un segnalibro o una disposizione ancora in coda hanno il nome di questo
    // vault: chiuso lui, l'host li rifiuterebbe.
    const landed = await settleStateWrites(root);
    if (!landed) sayUnsaved();
    const troubles: string[] = [];
    try {
      for (const trouble of await api.closeVault(root)) troubles.push(t("vault.close.trouble", { error: errorText(trouble) }));
    } catch (error) {
      // Già chiuso da chi l'ha lasciato (la demo si chiude da sé): niente da dire.
      if (!isErrorKind(error, "not_found")) troubles.push(t("vault.close.trouble", { error: errorText(error) }));
    }
    for (const trouble of troubles) ports.notify(trouble, "guasto");
    return { landed, troubles };
  }

  /// Il giro di chiusura in corso: chi apre il vault nuovo non riaspetta ciò che
  /// lo svuotamento ha già lasciato. Ogni svuotamento ne comincia uno.
  let closing = new Closing();

  /// Come si guardava il vault può non essere salvato: una volta per giro, perché
  /// una scrittura che non risponde la incontrano più passaggi.
  let unsavedSaid: Closing | null = null;
  function sayUnsaved(): void {
    if (unsavedSaid === closing) return;
    unsavedSaid = closing;
    ports.notify(t("state.leave_unsaved"), "guasto");
  }

  async function leaveCurrent(alive: () => boolean = ports.alive): Promise<boolean> {
    if (!alive()) return false;
    if (!state.vaultRoot) return true;
    // Il testo in coda va scritto nel vault a cui appartiene, prima di
    // lasciarlo: dopo, lo stesso path indicherebbe un file dell'altro vault.
    const refused = await recordEverything(closing = new Closing(), alive);
    // Abbandonato mentre si registrava: la finestra è di chi viene dopo.
    if (!alive()) return false;
    if (refused.length > 0) {
      ports.notify(heldNotice(refused), "guasto");
      showBesideField();
      return false;
    }
    let done = false;
    try {
      if (!await drainDocumentWindows()) return false;
      if (!alive()) return false;
      const pending = await flushPendingSave(closing);
      if (!alive()) return false;
      if (pending.length > 0) {
        ports.notify(t("demo.unsaved", { files: pending.join(", ") }), "guasto");
        return false;
      }
      const viewed = await flushViewState();
      if (!alive()) return false;
      if (!viewed) sayUnsaved();
      done = true;
      return true;
    } finally {
      if (!done && alive()) giveBackFocus();
    }
  }

  /// Il vault in cui la finestra è entrata senza riavere ancora le sue bozze.
  let draftsOwed: string | null = null;

  async function bringDraftsBack(turn: Turn): Promise<void> {
    const recovered = await recoverDrafts();
    if (recovered > 0 && !turn.dropped) ports.notify(plural(recovered, "draft.found.one", "draft.found"), "info");
  }

  /// Alla fine di ogni giro. Un'apertura interrotta dopo l'ingresso (fallita, o
  /// abbandonata per una scelta che non si è aperta) lascia la finestra in un
  /// vault senza le sue bozze: rientrano adesso. Poi, se il giro apriva un
  /// vault, l'apertura è finita comunque sia andata.
  async function turnOver(turn: Turn): Promise<void> {
    if (turn.dropped || leaving) return;
    if (draftsOwed !== null && draftsOwed === state.vaultRoot) {
      draftsOwed = null;
      // Un guasto qui non deve coprire com'è finito il giro, né lasciarlo aperto.
      await bringDraftsBack(turn).catch((error: unknown) => { ports.notify(errorText(error), "guasto"); });
      if (turn.dropped) return;
    }
    if (vaultOpened(turn)) void adoptDocumentWindows();
  }

  /// `alreadyDrained`: il vault corrente è già salvato, e forse l'host l'ha già
  /// lasciato. `keepLeft` lascia aperto nell'host quello da cui si viene.
  async function openVaultPath(
    turn: Turn,
    dir: string,
    alive: () => boolean,
    alreadyDrained = false,
    keepLeft = false,
  ): Promise<OpenOutcome> {
    if (!alreadyDrained && !await leaveCurrent(alive)) return "stayed";
    if (!alive()) return "stayed";
    vaultOpens(turn);
    const left = state.vaultRoot;
    // Rientrare in un vault lasciato (tornare da B ad A, chiudere la demo):
    // i suoi fatti tornano a passare **prima** dell'apertura, perché i primi
    // partono mentre l'host apre (#216). La radice canonica si sa solo dalla
    // risposta, e si toglie anche quella. Un'apertura rifiutata lascia la
    // finestra dov'era: il vault lasciato torna fra i lasciati.
    const wasLeft = enterVault(dir);
    turn.entering = dir;
    const info = await api.openVault(dir).catch((error: unknown) => {
      if (!turn.dropped) {
        if (wasLeft) leaveVault(dir);
        giveBackFocus();
      }
      throw error;
    });
    turn.opened = info.root;
    // Una risposta tardiva: la finestra è già altrove, e ci pensa `late`.
    if (turn.dropped) return "overtaken";
    enterVault(info.root);
    if (!alive()) return "stayed";
    // **Ciò che è stato battuto mentre l'host apriva il vault nuovo** (FUB-001).
    // Il vault di prima resta aperto nell'host finché non lo si chiude, e ogni
    // sessione scrive nel vault in cui è nata (`document-session.ts`): questo
    // flush lo raggiunge per nome anche se il corrente, adesso, è l'altro. Senza,
    // quel testo si perdeva con la chiusura delle sessioni qui sotto — e un
    // autosave o una bozza armati prima potevano finire nel vault nuovo.
    // Ciò che nemmeno questo salva torna da `resetDocumentsForVault` e si dice.
    // Un campo aperto scriverebbe nel vault corrente, che adesso è l'altro: non
    // lo fa, e si dice.
    // La disposizione del margine ha il nome del suo vault, e si aspetta qui: se
    // non risponde la nomina `heldFields`.
    await flushMarginLayouts();
    if (!alive()) return "stayed";
    const lost = [...(await documentSessions.recordHeld(undefined, undefined, closing)).map(({ doc }) => doc), ...heldFields()];
    if (!alive()) return "stayed";
    await flushPendingSave(closing);
    if (!alive()) return "stayed";
    // Ciò che lo svuotamento ha messo in bozza non è perso: lo si dice com'è.
    const drafted = closing.draftedDocs();
    const dirty = (await resetDocumentsForVault()).filter((doc) => !drafted.includes(doc));
    const unsaved = [...new Set([...lost, ...dirty])];
    // Ciò che non è salvo si dice anche se intanto si è scelto un altro vault:
    // le sessioni sono chiuse, e chi viene dopo non lo sa più.
    if (unsaved.length > 0) ports.notify(t("demo.unsaved", { files: unsaved.join(", ") }), "guasto");
    if (drafted.length > 0) ports.notify(t("vault.left_in_draft", { files: drafted.join(", ") }));
    // Abbandonata: il vault di prima può essere di nuovo quello della finestra,
    // e i suoi fatti devono continuare ad arrivare.
    if (!alive()) return "stayed";
    // Le sessioni del vault lasciato non ci sono più: da qui i suoi fatti —
    // l'eco dei salvataggi appena scritti, il suo watcher se resta aperto (la
    // demo), un `document_changed` di una nota con lo stesso id — non arrivano
    // più alla finestra, che sta per mostrare l'altro (#216).
    if (left && left !== info.root) leaveVault(left);
    // Le view principali erano quelle che il vault lasciato dichiarava: la
    // prima `synchronize()` qui sotto, con quell'elenco, disegnerebbe nel vault
    // nuovo la view di una scheda ripristinata anche se questo non la dichiara
    // (con l'host vero, un errore e un avviso). Senza elenco la scheda resta
    // vuota finché `mountDeclaredViews` non dà quello di questo vault, e la
    // seconda `synchronize()` la monta (#237 R08).
    setPrimaryViews([]);
    // **Il vault lasciato si chiude** (#216), dopo il flush e dopo le sue
    // sessioni: altrimenti resterebbero vivi il suo watcher, i suoi job e il
    // lock di scrittura, e i suoi eventi — che non nominano il vault —
    // arriverebbero alla shell come fatti di questo. Tornarci è una
    // riapertura completa. Ciò che non è diventato durevole chiudendo si dice.
    if (left && left !== info.root && !keepLeft) await closeLeftVault(left);
    if (!alive()) return "stayed";
    // Il segnale watcher è del vault che si sta aprendo: azzerarlo subito, poi
    // `warnIfUnwatched` lo rialza col suo stato (I04, mai verità del vault prima).
    ports.setWatcherOff(false);
    ports.showVaultName(info.root);
    // «Questo vault si è aperto a metà» (§15.7): la riga che il contratto teneva
    // in serbo per una superficie che non c'era. Ogni voce esce anche come evento
    // `trouble` — e da lì il centro notifiche la mostra già — ma la si legge
    // **anche** dall'esito, che è la ragione per cui il campo esiste: aprire un
    // vault è il carico sotto cui la coda eventi tronca (§20.5), e una nota che
    // la ricerca non trova e che il grafo non collega è precisamente ciò che non
    // si scopre finché non la si cerca.
    if (info.unread.length > 0) {
      ports.notify(plural(info.unread.length, "vault.partial.one", "vault.partial"), "guasto");
    }
    enterVaultVisit(info.root);
    draftsOwed = info.root;
    state.handledExtensions =
      info.extensions.length > 0 ? info.extensions : state.handledExtensions;
    // Lo stato di vista di **questo** vault (§11.2): come lo si stava guardando.
    // Dopo l'apertura, perché è il backend a tenerlo e la chiave è il vault
    // aperto; e prima del segnale, perché chi si iscrive disegna con questi.
    //
    // Il layout è il pezzo che il §11.2 aspettava: quanti riquadri, con che tab
    // dentro, in che modalità ciascuno. Non c'è più un `closeDocument()` qui —
    // chiudeva il documento del vault precedente perché non c'era niente da
    // ripristinare al posto suo, e adesso c'è: la finestra riparte com'era.
    //
    // **Insieme, e non in fila**: sono quattro domande che non si leggono a
    // vicenda — l'organizzazione, il layout, le cartelle aperte, lo spazio
    // attivo — e ciascuna è un giro sull'IPC. In fila costavano cinque andate e
    // ritorno (`loadLayout` ne fa due di suo), e chi apre un vault le paga
    // tutte una dopo l'altra prima di vedere qualcosa. L'ordine che i commenti
    // qui sopra dichiarano è **rispetto a `openVault` e al segnale**, non fra
    // loro: `Promise.all` lo tiene fermo. Nessuna delle quattro può rifiutare —
    // tutte e quattro hanno il proprio `catch` dentro — quindi qui non c'è la
    // domanda «cosa resta a metà se una va storta».
    await Promise.all([loadOrganization(), loadLayout(preferredPaneMode()), loadExpanded(), loadExplorerSort(), loadActiveSpace(), loadSpots(), loadReadProgress(), loadCommandMemory()]);
    if (!alive()) return "stayed";
    // Un passo dopo l'ingresso che fallisce si dice ma non lascia la finestra a metà.
    async function tryStep(step: () => Promise<unknown>): Promise<void> {
      try {
        await step();
      } catch (error) {
        if (alive()) ports.notify(errorText(error), "guasto");
      }
    }
    await tryStep(() => synchronize());
    if (!alive()) return "stayed";
    // **Ciò che era rimasto non salvato** (§15.2), e sta qui accanto a
    // `vault.partial` perché è la stessa specie di riga: due cose che l'apertura
    // deve dire e che nessun'altra superficie direbbe. La differenza è il verso —
    // là il vault ha perso qualcosa da leggere, qui l'utente ritrova qualcosa che
    // aveva scritto — ed è dopo il layout di proposito: il testo recuperato è un
    // buffer, e i buffer vanno messi quando i riquadri ci sono già.
    await bringDraftsBack(turn);
    if (!alive()) return "stayed";
    draftsOwed = null;
    // Le finestre di documento rimaste da una pagina di prima (una ricarica, un
    // ripristino) si riprendono adesso, con le bozze già al loro posto: il loro
    // testo si confronta con quello che la persona ritrova qui. Non si aspetta.
    vaultOpened(turn);
    void adoptDocumentWindows();
    // Da qui in poi lo stato del vault è coerente: chi ne dipende può ripartire.
    emit("vault", info.root);

    ports.enterSidebar(info.root);
    emit("documents");

    // Le view dichiarative si scoprono dal backend, non da id cablati. E come le
    // view, i comandi: l'elenco serve alle scorciatoie dichiarate — la palette lo
    // richiede da sé a ogni apertura, perché è il momento in cui costa nulla ed è
    // l'unico in cui deve essere fresco.
    //
    // Gli accordi riconfigurati vivono nelle impostazioni di **questo** vault
    // (0076), quindi si rileggono quando il vault cambia — insieme ai comandi che
    // ne sono i proprietari. «Insieme» qui è letterale: i tre elenchi non si
    // leggono a vicenda, e chi li aspetta è la riga dopo, che li vuole tutti e
    // tre. In fila erano tre andate e ritorno, adesso una.
    //
    // Se `mountDeclaredViews` rifiuta, il guasto si dice e l'apertura prosegue:
    // il vault è già aperto e tiene comunque comandi, accordi e rail.
    await Promise.all([tryStep(() => ports.mountDeclaredViews()), loadCommandSpecs(), loadKeyOverrides()]);
    if (!alive()) return "stayed";
    // S5-1: `mountDeclaredViews` svuota i contenitori delle view dichiarate
    // (views.ts) prima di rimontarle, e il grafo — view dichiarata anche lui —
    // resta senza superficie. `synchronize()` rifà il giro di `show` per ogni
    // riquadro e rimonta le view dichiarate (`montaVistaInRiquadro` in
    // document.ts è idempotente): è il passaggio che rimette a posto la tab del
    // grafo dopo l'azzeramento di `mountDeclaredViews`.
    // Non è un doppione della prima: lo prova la scheda della view in
    // `shell-services.e2e.test.ts` (#237 R08).
    await tryStep(() => synchronize());
    if (!alive()) return "stayed";
    // Le view dichiarate `left_sidebar` sono state montate in `#views-left`:
    // la rail le scopre e aggiunge i bottoni dopo che `mountDeclaredViews` ha
    // riempito l'host.
    ports.syncRail();
    if (!alive()) return "stayed";
    await warnIfCommandsContendKey();
    if (!alive()) return "stayed";
    // **Dopo** i conflitti, e non è indifferente: una scorciatoia sospesa non è in
    // vigore, quindi non partecipa a nessun conflitto — e dire prima «questo vault
    // ne propone tre» farebbe leggere l'avviso dei conflitti come se le riguardasse.
    await warnIfVaultProvidesKeys(alive);
    if (!alive()) return "stayed";

    await warnIfUnwatched(alive);
    if (!alive()) return "stayed";

    // La prima nota, chiesta con una finestra da uno (§14.4): l'apertura del
    // vault non porta più l'elenco intero, e per aprirne una non serve.
    //
    // **Solo se non c'era niente da ripristinare.** Aprire la prima nota era la
    // cosa giusta quando la finestra ripartiva sempre vuota; adesso che si
    // ricorda com'era, farlo comunque vorrebbe dire scavalcare con una nota
    // qualunque le tab che l'utente aveva lasciato aperte. Una linguetta di
    // view (il grafo) è una tab da ripristinare come un documento: chiedere
    // «c'è un documento attivo?» la scavalcava con la prima nota (#237 R08).
    //
    // La decisione si prende adesso e la risposta arriva dopo: se intanto si è
    // aperto qualcosa, la prima nota non scavalca ciò che è stato chiesto dopo.
    if (!activeTab()) {
      const decided = openingsSoFar();
      await tryStep(async () => {
        const before = await beforeNote();
        if (alive() && before && !activeTab()) await openDocument(before, { unlessOpenedSince: decided });
      });
      if (!alive()) return "stayed";
    }
    return "opened";
  }

  /// Se due comandi si contendono la stessa combinazione, **dirlo** (§18.2).
  ///
  /// È l'unica cosa di questa voce che non veniva gratis. Un conflitto non è un
  /// errore da rifiutare — chi ha rimappato ha il diritto di sbagliare, e
  /// rifiutare la scrittura vorrebbe dire non poter scambiare due scorciatoie fra
  /// loro senza passare per uno stato illegale — ma è qualcosa che nessuno
  /// scoprirebbe da sé: si preme, parte l'altro comando, e non c'è niente da
  /// guardare. L'avviso nomina i comandi, perché è da lì che si va a cambiarne
  /// uno.
  async function warnIfCommandsContendKey(): Promise<void> {
    const phrase = conflictMessage(allCommands());
    if (phrase) ports.notify(phrase, "guasto");
  }

  /// Se questo vault propone dei tasti che nessuno ha guardato, **dirlo** (§23.13).
  ///
  /// Un vault viaggia — un repo clonato, una cartella condivisa, un vault di
  /// esempio — e le sue scorciatoie viaggiano con lui. Finché nessuno le ha
  /// guardate non premono niente, che è la metà silenziosa di questa voce; questa
  /// è l'altra metà, perché una scorciatoia sospesa e taciuta sarebbe una
  /// configurazione che non fa effetto e nessuno che sappia dire perché.
  ///
  /// L'avviso **nomina i comandi** e non li conta soltanto, per la stessa ragione
  /// dei conflitti: «hai tre scorciatoie in sospeso» manda a cercare quali. E la
  /// risposta non sta qui — sta nel pannello delle impostazioni, dove quelle righe
  /// vivono e si vedono una per una. Un avviso con due bottoni chiederebbe di
  /// decidere senza guardare, che è il gesto che questa voce esiste per non
  /// insegnare.
  async function warnIfVaultProvidesKeys(alive: () => boolean): Promise<void> {
    try {
      const suggested = await api.pendingKeybindings();
      if (!alive()) return;
      const keys = Object.keys(suggested);
      if (keys.length === 0) return;
      const forKey = new Map(allCommands().map((c) => [keybindingKey(c.id), c.title]));
      const names = keys.map((k) => forKey.get(k) ?? k).join(", ");
      ports.notify(plural(keys.length, "app.vault_keys_pending.one", "app.vault_keys_pending", { commands: names }));
    } catch {
      // Un vault che non sa dire cosa propone non è un motivo per non aprirlo, e
      // il silenzio qui è dalla parte giusta: le chiavi restano sospese finché
      // qualcuno non risponde, quindi ciò che si perde è la domanda, non il
      // presidio.
    }
  }

  /// Se questo vault non ha il rilevamento delle modifiche esterne, dirlo (§9.7).
  ///
  /// È la promessa che Fub non manteneva in silenzio: senza watcher nessuno
  /// vede le scritture altrui — network share, cloud drive, vault sincronizzati
  /// con strumenti esterni — e il salvataggio successivo copre ciò che non è
  /// stato visto. Un avviso all'apertura non è l'indicatore permanente che il
  /// §20.4 chiedeva insieme allo stato del salvataggio — quello, per il watcher,
  /// resta da fare — ma passa dalla stessa porta di tutto il resto, e non da una
  /// console.
  async function warnIfUnwatched(alive: () => boolean): Promise<void> {
    try {
      const state = await vaultStatus();
      if (!alive()) return;
      ports.setWatcherOff(!state.watching, () => reopen());
      if (!state.watching) {
        ports.notify(t("app.external_changes"), "info", {
          label: t("notices.reopen"),
          hint: t("notices.reopen.hint"),
          run: () => reopen(),
        });
      }
    } catch {
      // Un vault che non sa dire come sta non è un motivo per non aprirlo: il
      // canale dati ha già risposto a tutto il resto.
    }
  }

  /// La riapertura: lo stesso svuotamento di un cambio di vault, poi la
  /// chiusura nell'host, poi l'apertura intera. Senza la chiusura l'host
  /// risponderebbe col vault ancora aperto, e il watcher non ripartirebbe.
  /// `chosen` è il conto delle scelte quando la si è chiesta.
  async function reopenVault(turn: Turn, chosen: number, alive: () => boolean): Promise<void> {
    const root = state.vaultRoot;
    if (!root || !alive()) return;
    if (!await emptied(turn, alive)) return;
    let left = false;
    try {
      // I riquadri si rileggono riaprendo: ciò che non è ancora scritto
      // tornerebbe com'era prima.
      const viewed = await flushViewState();
      // Una disposizione del margine rimasta indietro la nomina l'apertura: qui
      // si dice solo il resto, o la stessa scrittura darebbe due avvisi.
      if (!viewed && (waitingWrites(root).length > 0 || waitingMarginLayouts().length === 0)) sayUnsaved();
      if (!alive()) return;
      // Da qui l'host non sa più niente di quel vault, finché non si riapre.
      vaultOpens(turn);
      leaveVaultVisit();
      const closed = await closeLeftVault(root);
      if (!alive()) return;
      try {
        await openVaultPath(turn, root, alive, true);
      } catch (error) {
        // Aperto nell'host, il guasto è di un passo dopo, e la finestra sta nel
        // suo vault. Chiuso, ogni salvataggio andrebbe a un vault che non c'è.
        if (turn.opened || !alive()) throw error;
        left = true;
        welcomeAfterFailure(root, choices === chosen ? null : wanted, error, viewed && closed.landed, closed.troubles);
      }
    } finally {
      if (!left && !turn.dropped) releaseDocumentSurfaces();
    }
  }

  /// La riapertura è fallita e l'host ha già chiuso il vault: qui non si può
  /// più scrivere niente, quindi si torna al benvenuto e il perché si legge lì. `next` è
  /// il vault scelto intanto: si apre a pagina nuova.
  function welcomeAfterFailure(root: string, next: string | null, error: unknown, viewed: boolean, troubles: string[]): void {
    try {
      sessionStorage.setItem(CLOSED_VAULT, root);
    } catch {
      // Senza storage la pagina riprova ad aprirlo, e lo ridice lei.
    }
    leaving = true;
    if (next) openAfterReload(next);
    expectReload();
    // Un avviso dato prima della ricarica non lo leggerebbe nessuno.
    const said = [t("settings.open_failed", { reason: errorText(error) })];
    if (!viewed) said.push(t("state.leave_unsaved"));
    said.push(...troubles);
    reloadWithNotice(said.join("\n"));
  }

  /// Lo svuotamento di chi chiude il vault nell'host: ciò che gli editor
  /// tengono si registra, poi si fermano e tutto si salva. Vero se non resta
  /// niente, **con gli editor fermi**: un tasto dato mentre l'host chiude
  /// finirebbe in una pagina che sta per sparire. Falso, con l'avviso e gli
  /// editor di nuovo scrivibili, se qualcosa non si salva.
  async function emptied(turn: Turn, alive: () => boolean): Promise<boolean> {
    const refused = await holdDocumentSurfaces(closing = new Closing(), alive);
    if (!alive()) return false;
    if (refused.length > 0) {
      ports.notify(heldNotice(refused), "guasto");
      showBesideField();
      return false;
    }
    let done = false;
    try {
      if (!await drainDocumentWindows()) return false;
      if (!alive()) return false;
      const pending = await flushPendingSave(closing);
      if (!alive()) return false;
      if (pending.length > 0) {
        ports.notify(t("demo.unsaved", { files: pending.join(", ") }), "guasto");
        return false;
      }
      await flushMarginLayouts();
      if (!alive()) return false;
      done = true;
      return true;
    } finally {
      if (!done && !turn.dropped) releaseDocumentSurfaces();
    }
  }

  /// La chiusura: lo stesso svuotamento di un cambio di vault, il punto di
  /// lettura di ogni nota aperta, la chiusura nell'host, poi la ricarica che
  /// mostra il benvenuto. Ciò che la chiusura non ha reso durevole si dice
  /// dopo la ricarica, perché prima non lo leggerebbe nessuno.
  async function closeVault(turn: Turn, alive: () => boolean): Promise<void> {
    const root = state.vaultRoot;
    if (!root || !alive()) return;
    if (!await emptied(turn, alive)) return;
    let left = false;
    try {
      left = await leaveForWelcome(turn, root, alive);
    } finally {
      // Rimasti qui, si torna a scrivere; altrimenti la pagina se ne va.
      if (!left && !turn.dropped) releaseDocumentSurfaces();
    }
  }

  /// La chiusura vera, a editor già svuotati e fermi. Vero se la pagina si sta
  /// ricaricando.
  async function leaveForWelcome(turn: Turn, root: string, alive: () => boolean): Promise<boolean> {
    const troubles: string[] = [];
    const viewed = await flushViewState();
    const landed = await settleStateWrites(root);
    if (!(viewed && landed)) troubles.push(t("state.leave_unsaved"));
    if (!alive()) return false;
    // Scelto altro mentre si salvava: il vault resta aperto, e lo lascia chi
    // viene dopo.
    if (turn.superseded()) return false;
    // Il segno va scritto prima di chiudere: dopo, senza storage, la pagina
    // resterebbe su un vault che l'host ha già lasciato.
    try {
      sessionStorage.setItem(CLOSED_VAULT, root);
    } catch {
      // Senza storage la ricarica riaprirebbe il vault appena chiuso.
      ports.notify(t("vault.close.no_storage"), "guasto");
      return false;
    }
    try {
      for (const trouble of await api.closeVault(root)) troubles.push(t("vault.close.trouble", { error: errorText(trouble) }));
    } catch (error) {
      if (!turn.dropped && !isErrorKind(error, "not_found")) {
        // Il vault resta aperto nell'host: tornare al benvenuto direbbe il falso.
        forgetClosedVault();
        ports.notify(t("vault.close.trouble", { error: errorText(error) }), "guasto");
        return false;
      }
    }
    if (turn.dropped) return false;
    leaving = true;
    // Un vault scelto mentre l'host chiudeva: si apre a pagina nuova.
    if (wanted) openAfterReload(wanted);
    expectReload();
    reloadWithNotice(troubles.length > 0 ? troubles.join("\n") : null);
    return true;
  }

  /// La pagina se ne va: la ricarica del benvenuto è chiesta, e da qui niente
  /// deve più cambiare vault nell'host.
  let leaving = false;

  /// Il vault dell'ultima scelta, o `null` se era una chiusura o la demo.
  let wanted: string | null = null;
  /// Quante scelte si sono fatte: lo stesso vault scelto due volte è una scelta
  /// nuova, che `wanted` da solo non distingue.
  let choices = 0;
  function want(vault: string | null): void {
    wanted = vault;
    choices++;
  }

  /// Un giro abbandonato può aver lasciato fermi gli editor: li libera chi viene
  /// dopo, quando ha finito.
  let releaseOwed = false;

  const turns = createTurnQueue({
    dropped(turn) {
      ports.notify(t("vault.not_answering", { vault: turn.vault }), "guasto");
      if (vaultOpened(turn)) void adoptDocumentWindows();
      // I primi fatti di un'apertura abbandonata non sono di questa finestra.
      if (turn.entering && turn.entering !== state.vaultRoot) leaveVault(turn.entering);
      forgetClosedVault();
      releaseOwed = true;
    },
    // L'host ha risposto tardi: può avere corrente, o soltanto aperto, un vault
    // che la finestra non mostra, o aver chiuso quello che mostra. Riaprire
    // quello mostrato rimette a posto tutte e due le cose: se è già aperto,
    // l'host lo rende soltanto corrente.
    async late(turn) {
      if (leaving) return;
      const shown = state.vaultRoot;
      try {
        if (shown) await api.openVault(shown);
      } catch (error) {
        ports.notify(t("settings.open_failed", { reason: errorText(error) }), "guasto");
      }
      if (!turn.opened || turn.opened === shown) return;
      leaveVault(turn.opened);
      await closeLeftVault(turn.opened);
    },
  });

  /// Una scelta: supera le più vecchie, e chi le ha chieste lo viene a sapere.
  function choose(vault: string, alive: () => boolean, job: (turn: Turn, here: () => boolean) => Promise<OpenOutcome>): Promise<OpenOutcome> {
    return turns.choose<OpenOutcome>(vault, "overtaken", async (turn) => {
      if (leaving || turn.superseded()) return "overtaken";
      try {
        const outcome = await job(turn, () => alive() && !turn.dropped);
        return outcome === "opened" && turn.superseded() ? "overtaken" : outcome;
      } finally {
        if (releaseOwed && !turn.dropped && !leaving) {
          releaseOwed = false;
          releaseDocumentSurfaces();
        }
        await turnOver(turn);
      }
    });
  }

  function open(dir: string, alive: () => boolean = ports.alive): Promise<OpenOutcome> {
    if (leaving) {
      // Il benvenuto sta arrivando: il vault si apre dopo, a pagina nuova.
      openAfterReload(dir);
      return Promise.resolve("overtaken");
    }
    want(dir);
    return choose(dir, alive, (turn, here) => openVaultPath(turn, dir, here));
  }

  function switchTo(name: string, change: VaultChange, alive: () => boolean = ports.alive): Promise<OpenOutcome> {
    want(null);
    return choose(name, alive, async (turn, here) => {
      if (!await leaveCurrent(here)) return "stayed";
      vaultOpens(turn);
      const root = await change.prepare().catch((error: unknown) => {
        // Si resta dov'era la finestra: il fuoco torna al campo che l'aveva.
        if (here()) giveBackFocus();
        throw error;
      });
      if (root) turn.opened = root;
      if (!here()) return "stayed";
      if (!root) {
        await change.showEmpty();
        return "opened";
      }
      try {
        // Con una scelta già in fila non ci si torna: il vault di prima si chiude.
        return await openVaultPath(turn, root, here, true, change.keepLeft === true && !turn.superseded());
      } catch (error) {
        if (here()) await goBack(turn, change, here);
        throw error;
      }
    });
  }

  /// L'host ha già cambiato vault, ma quello nuovo non si è aperto: si torna a
  /// quello di prima, o alla finestra vuota se non c'è più.
  async function goBack(turn: Turn, change: VaultChange, here: () => boolean): Promise<void> {
    const back = await change.undo?.() ?? null;
    if (!here()) return;
    if (back) {
      try {
        await openVaultPath(turn, back, here, true);
        return;
      } catch (error) {
        ports.notify(errorText(error), "guasto");
      }
    }
    if (here()) await change.showEmpty();
  }

  async function close(alive: () => boolean = ports.alive): Promise<void> {
    want(null);
    await choose(state.vaultRoot, alive, async (turn, here) => {
      await closeVault(turn, here);
      return "stayed";
    });
  }

  /// La riapertura vale per il vault che si guardava: se intanto è cambiato,
  /// quello nuovo si è appena aperto.
  function reopen(alive: () => boolean = ports.alive): Promise<void> {
    const asked = state.vaultRoot;
    const chosen = choices;
    return turns.follow(asked, async (turn) => {
      if (leaving || state.vaultRoot !== asked) return;
      try {
        await reopenVault(turn, chosen, () => alive() && !turn.dropped);
      } finally {
        await turnOver(turn);
      }
    });
  }

  return { open, switchTo, reopen, close };
}
