// Lo stato condiviso della shell, e il bus con cui i moduli di dominio si
// avvisano — le due metà del «piccolo store condiviso» che il §1.2 chiede.
//
// Prima erano diciotto variabili globali mutabili in `main.ts`, e chi doveva
// reagire a un cambiamento veniva chiamato per nome dal punto che lo produceva:
// è la ragione per cui `handleKernelEvent` conosceva privatamente ogni
// pannello. Qui il verso è rovesciato — chi cambia qualcosa **lo dice**, chi ha
// interesse **si iscrive** — e il guadagno vero non è l'eleganza: è che
// `panels/explorer.ts` e `panels/document.ts` possono entrambi dipendere da
// questo modulo senza dipendere l'uno dall'altro. Un ciclo di import fra due
// moduli di dominio, in un bundle ESM, è un `undefined` all'avvio che non dice
// da dove viene.
//
// Cosa NON sta qui: lo stato che appartiene a un pannello solo (i risultati di
// ricerca, le voci del cestino, l'anteprima di una versione). Uno store che
// raccoglie tutto torna a essere l'oggetto-dio, con un file diverso.
import type { CommandSpec, Organization } from "../host/contract";
import { EXPLORER_SORTS, type ExplorerSort } from "../rules/organizer";
import { api } from "../host/ipc";
import { errorText } from "../host/errors";
import { CoalescingQueue, Queue } from "../ui/race";
import { notify } from "../ui/notify";
import { t } from "../i18n/strings";
import { inTime, LEAVE_WAIT_MS } from "./document-session-held";

// --- i segnali --------------------------------------------------------------
//
// Il payload di ogni segnale è dichiarato come **tupla degli argomenti**: così
// `emit("organization")` non chiede un argomento finto e `emit("documents", d)`
// ne pretende uno del tipo giusto.

export interface Signals {
  /// Un vault è stato aperto (payload: la sua radice). Chi tiene stato legato
  /// al vault — cartelle aperte, spazio attivo, pannelli — riparte da qui.
  vault: [root: string];
  /// Il nome con cui si riconosce il vault aperto è cambiato
  /// (`state.vaultName`): la testata dei fogli lo porta in testa al percorso.
  "vault-name": [name: string];
  /// La lista dei documenti del vault è cambiata. **Senza payload** (§14.4):
  /// portava l'intero elenco, e chi lo riceveva ne disegnava venti righe. Dice
  /// quando, non cosa: la parte che serve la chiede chi disegna.
  documents: [];
  /// Il documento aperto è cambiato, o si è chiuso (`null`).
  "active-doc": [doc: string | null];
  /// Un'apertura chiesta dall'utente è partita (il documento) o è finita
  /// (`null`). Arriva subito al gesto, prima del caricamento: chi evidenzia la
  /// riga del file la sposta senza aspettare il buffer (`markedDoc`).
  "opening-doc": [doc: string | null];
  /// L'organizzazione (icone, appuntate, ordinamenti, spazi, spazio attivo,
  /// cartelle aperte) è cambiata: la sidebar si ridisegna.
  organization: [];
  /// La disposizione dei riquadri è cambiata: qualcuno ha diviso, chiuso,
  /// aperto una linguetta, spostato il fuoco. **Senza payload**, come `documents`:
  /// dice quando, e la parte che serve la legge chi disegna da `state/layout.ts`
  /// — che è la verità, non una copia che passa di qui.
  layout: [];
  /// I gruppi di scorrimento legato fra riquadri sono cambiati (`panes.link` o catena).
  "scroll-links": [];
  /// Un riquadro ha cominciato o smesso di mostrare una versione di prima
  /// (`state/version-preview.ts`): la figura della modalità e la catena
  /// dello scorrimento legato si spengono finché la versione resta aperta.
  "version-preview": [];
  /// Il kernel ha detto **quali** view sono invecchiate dopo la pubblicazione
  /// del contesto (`ViewSpec.follows`). Il verso è questo, e non una chiamata
  /// diretta, perché chi pubblica il contesto è il pannello del documento e
  /// chi le ridisegna è `ui/panel-host.ts`: chiamarsi per nome sarebbe un ciclo.
  "stale-views": [ids: string[]];
  /// L'elenco dei comandi del kernel (`state.commandSpecs`) è stato
  /// sostituito: all'apertura del vault, alla palette, dopo aver acceso o
  /// spento un componente. **Senza payload**: chi disegna comandi fuori dalla
  /// palette — la barra di formattazione — rilegge l'elenco.
  commands: [];
  /// Il tema montato è cambiato: luce, contrasto, foglio, pelle o preferenze.
  /// **Senza payload**: chi lo rispecchia in un'altra finestra legge gli
  /// strati montati da `theme/loader.ts`.
  theme: [];
  /// Il tema collegato (modalità sviluppatore) ha un esito nuovo: rimontato,
  /// rifiutato, sparito, collegato o scollegato. **Senza payload**: lo stato
  /// lo legge chi disegna da `theme/theme.ts` (`linkedTheme`).
  "theme-link": [];
  /// Una cartella del percorso nella testata è stata premuta: l'esplora la
  /// apre e la porta in vista. Il verso è questo perché la testata è della
  /// vista del documento e l'albero dell'esplora, che non si conoscono.
  "reveal-folder": [folder: string];
  /// Un file da mostrare nell'albero («Mostra nell'esploratore» del menu di
  /// un'immagine): l'esplora apre le cartelle che lo contengono.
  "reveal-path": [path: string];
  /// Le icone delle pagine (`icon:` nel frontmatter) sono cambiate: chi le
  /// mostra fuori dalla nota — esplora, schede, wikilink — le rilegge da
  /// `state/page-icons.ts`.
  "page-icons": [];
  /// Cartella, formato delle note del giorno o primo giorno della settimana
  /// sono cambiati: chi mostra quali note lo sono le rilegge da `state/dates.ts`.
  dates: [];
  /// La cartella delle persone (`files.people-folder`) è cambiata: i
  /// wikilink alle persone si ridecorano (`state/people.ts`).
  people: [];
  /// Una scheda di collegamento (K8) è arrivata o cambiata: la Live
  /// ridisegna i segnalibri web (`state/link-cards.ts`).
  "link-cards": [];
  /// «Si scrive» della banda è stato premuto (payload: il bottone, ancora
  /// della spiegazione): il pannello del documento apre la spiegazione dello
  /// stato del riquadro a fuoco, la stessa del chip. Il verso è questo perché
  /// la banda è della cornice e il chip del pannello, che non si conoscono.
  "standing-open": [anchor: HTMLElement];
}

type Listener = (...args: never[]) => unknown;

type Registration = {
  listener: Listener;
  /// Disdetta: chi è a metà di un annuncio non la chiama più.
  off: boolean;
};

const listeners = new Map<keyof Signals, Registration[]>();

/// Iscrive un ascoltatore a un segnale e restituisce il disposer della
/// registrazione. Ogni chiamata a `on` crea una registrazione distinta, anche
/// quando riceve la stessa funzione: il disposer rimuove solo quella
/// registrazione ed è sicuro da chiamare più volte.
export function on<K extends keyof Signals>(
  signal: K,
  listener: (...args: Signals[K]) => unknown,
): () => void {
  const registration: Registration = { listener: listener as Listener, off: false };
  const list = listeners.get(signal);
  if (list) list.push(registration);
  else listeners.set(signal, [registration]);

  return () => {
    if (registration.off) return;
    registration.off = true;
    if (emitting === 0) dropDisposed(signal);
    else disposedMeanwhile.add(signal);
  };
}

/// Gli annunci in corso, uno dentro l'altro. Finché ce n'è uno le liste non si
/// accorciano: togliere una riga a metà del giro farebbe saltare quella dopo.
let emitting = 0;
/// I segnali con registrazioni disdette durante un annuncio.
const disposedMeanwhile = new Set<keyof Signals>();

function dropDisposed(signal: keyof Signals): void {
  const left = listeners.get(signal)?.filter((registration) => !registration.off) ?? [];
  if (left.length > 0) listeners.set(signal, left);
  else listeners.delete(signal);
}

/// Annuncia un segnale a chi si è iscritto.
///
/// Gli ascoltatori sono chiamati in ordine di iscrizione e **uno sbaglio non
/// ferma gli altri**: un pannello che lancia mentre si ridisegna non deve
/// impedire agli altri di aggiornarsi — sarebbe un difetto che si manifesta
/// come "metà finestra ferma", cioè nel modo più difficile da ricondurre alla
/// sua causa (§20.3: gli esiti non si buttano via in silenzio).

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return (typeof value === "object" && value !== null) ||
    typeof value === "function"
    ? typeof (value as { then?: unknown }).then === "function"
    : false;
}

function listenerFailed(signal: keyof Signals, error: unknown): void {
  notify(
    t("store.listener_failed", { signal, reason: errorText(error) }),
    "guasto",
  );
}

/// Il documento che un'apertura in corso sta portando a fuoco, finché non è
/// arrivato davvero (`state.currentDoc`).
let openingDoc: string | null = null;

/// Il documento da segnare come quello aperto nelle liste: quello appena
/// chiesto, se un'apertura è in corso, altrimenti quello a fuoco. Così la riga
/// cliccata si accende al clic, non a caricamento finito.
export function markedDoc(): string | null {
  return openingDoc ?? state.currentDoc;
}

/// Lo tiene `openDocument`: il documento all'inizio dell'apertura, `null` alla
/// fine (riuscita, fallita o superata).
export function setOpeningDoc(doc: string | null): void {
  if (openingDoc === doc) return;
  openingDoc = doc;
  emit("opening-doc", doc);
}

export function emit<K extends keyof Signals>(
  signal: K,
  ...args: Signals[K]
): void {
  emitting++;
  for (const registration of listeners.get(signal) ?? []) {
    if (registration.off) continue;
    try {
      const result = (registration.listener as (...a: Signals[K]) => unknown)(...args);
      // Il bus resta sincrono: `emit` non aspetta nessuno. Però TypeScript
      // consente di passare una funzione async dove il ritorno è ignorato, e
      // una rejection non attraversa il `try` qui sopra. Riconoscere qualunque
      // thenable (non soltanto `instanceof Promise`) evita di trasformarla in
      // una rejection globale senza proprietario.
      if (isThenable(result))
        void Promise.resolve(result).catch((e) => listenerFailed(signal, e));
    } catch (e) {
      listenerFailed(signal, e);
    }
  }
  if (--emitting > 0) return;
  for (const each of disposedMeanwhile) dropDisposed(each);
  disposedMeanwhile.clear();
}

/// Scrive il nome del vault aperto e lo annuncia, solo se cambia: è la sola
/// scrittura di `state.vaultName`.
export function setVaultName(name: string): void {
  if (state.vaultName === name) return;
  state.vaultName = name;
  emit("vault-name", name);
}

/// Sostituisce l'elenco dei comandi del kernel e lo annuncia: è la sola
/// scrittura di `state.commandSpecs`, così nessuno lo cambia senza dirlo.
export function setCommandSpecs(specs: CommandSpec[]): void {
  state.commandSpecs = specs;
  emit("commands");
}

// --- lo stato ---------------------------------------------------------------

export interface ShellState {
  /// La radice del vault aperto ("" se nessuno).
  vaultRoot: string;
  /// Il nome con cui si riconosce il vault aperto: quello scelto dalla persona
  /// nel registro dei vault, altrimenti la cartella ("" se nessuno). Lo scrive
  /// soltanto `setVaultName`.
  vaultName: string;
  /// Il documento attivo nel riquadro **col fuoco**, se c'è.
  ///
  /// È uno specchio, non la verità: la verità è `state/layout.ts`, dove ogni
  /// riquadro ha le sue linguetta. Resta qui perché chi lo legge — l'esploratore che
  /// evidenzia la riga, il grafo che centra il nodo — chiede *cosa sta
  /// guardando l'utente*, che è una domanda sola anche con N riquadri; e
  /// tenerla qui evita a cinque punti di disegno di sapere cos'è un riquadro.
  currentDoc: string | null;
  /// Le estensioni che i provider registrati del backend gestiscono: quali
  /// siano lo sanno i `FormatDescriptor`, non la UI — e markdown è il primo
  /// formato, non l'unico. Servono a riconoscere una folder note.
  handledExtensions: string[];
  /// L'organizzazione del vault (icone, appuntate, ordinamenti, spazi): il
  /// sidecar `.fub/workspace.json`. Autorevole, non derivato — e dal §11.3 la
  /// possiede il **kernel**, quindi questo è uno specchio e non la verità.
  ///
  /// Non c'è più un `metaBroken`: il congelamento di un sidecar illeggibile lo
  /// fa il kernel, che rifiuta le scritture una per una invece di seppellire ciò
  /// che non è riuscito a leggere. Un secondo posto in cui ricordarsi di non
  /// salvare era un posto in cui dimenticarsene.
  meta: Organization;
  /// Lo spazio selezionato nella striscia (null = "home", tutto il vault).
  activeSpace: string | null;
  /// Cartelle aperte nell'albero.
  expanded: Set<string>;
  /// Come l'albero ordina i fratelli: a mano (con l'alfabeto per il resto) o per
  /// nome e data di modifica. È di questa macchina, non del vault.
  explorerSort: ExplorerSort;
  /// I comandi dichiarati dal kernel, per le scorciatoie: quali esistano lo
  /// dice il registro (`list_commands`), non questa shell.
  commandSpecs: CommandSpec[];
}

export function emptyMeta(): Organization {
  return { icons: {}, pinned: [], order: {}, spaces: [] };
}

export const state: ShellState = {
  vaultRoot: "",
  vaultName: "",
  currentDoc: null,
  handledExtensions: ["md"],
  meta: emptyMeta(),
  activeSpace: null,
  expanded: new Set(),
  explorerSort: "manual",
  commandSpecs: [],
};

// --- lo stato di vista, per macchina (§11.2) --------------------------------
//
// Modalità, cartelle aperte e spazio selezionato non sono organizzazione del
// vault: sono «come sto guardando questa roba adesso, su questa macchina». Su un
// altro dispositivo sarebbero rumore, e infatti non entrano nel sidecar.
//
// Stavano in `localStorage`, che era il posto giusto per la ragione giusta e
// sbagliato per due che si vedono usandolo: moriva col profilo della webview, e
// non lo conosceva nessuno fuori di lì — un backend che voglia sapere dove si
// era rimasti (o potarlo quando si dimentica un vault) non poteva. Ora passano
// dalla stessa porta di tutto il resto, e il file è del kernel.
//
// **Il vault non è nella chiave**, ma ogni chiamata lo nomina: una coda può
// partire, e una risposta arrivare, quando la finestra ne ha già aperto un altro,
// e senza nome l'host risponderebbe con quello.
//
// La **modalità** stava qui, e adesso non più: da quando i riquadri sono N è di
// ciascuno, e vive dentro il layout (`state/layout.ts`) insieme alle linguetta. La
// chiave vecchia si legge ancora una volta, di là, per non far ripartire in Live
// Preview chi stava leggendo — è l'unica traccia che questa migrazione lascia.
//
// Le chiavi sono raccolte qui perché una chiave di persistenza scritto in due
// punti diverge al primo refuso. Quella del layout fa eccezione e sta col
// layout, che è l'unico a scriverla: il criterio è *chi la possiede*, non *dove
// sta la funzione che legge*.

/// Come si ricorda una cosa di un vault.
interface MemoryShape<T> {
  readonly key: string;
  /// Ciò che sta sul disco (`null` se non c'è niente) come valore.
  parse(saved: unknown): T | Promise<T>;
  /// Il valore come si scrive; `null` lo dimentica.
  toDisk(value: T): unknown;
  /// Il valore del vault aperto è questo. `late` se arriva dopo l'apertura.
  apply(value: T, late: boolean): void;
  /// Ciò che si è letto insieme a ciò che si è fatto prima di leggerlo. Senza,
  /// un gesto fatto prima della lettura non si salva.
  join?(saved: T, early: T): T;
  /// Una scrittura non riuscita, o la lettura che la impedisce.
  failed?(error: unknown): void;
}

/// Un vault, da quando vi si entra a quando se ne apre un altro.
interface MemoryVisit<T> {
  readonly vault: string | undefined;
  /// Il valore di questo vault si è letto: da qui si può scrivere.
  known: boolean;
  /// L'ultimo valore letto o chiesto qui; `null` se ancora nessuno.
  last: { value: T } | null;
  early: { value: T } | null;
  /// Ciò che una permanenza di prima nello stesso vault non ha fatto in tempo a unire.
  inherited: { value: T } | null;
  reading: Promise<boolean> | null;
  saves: number;
  error: unknown;
  told: boolean;
}

/// Una cosa ricordata per vault, con una regola sola: **di un vault non si scrive
/// niente finché non si è letto il suo valore**. Prima, ciò che la finestra tiene
/// è del vault di prima, o è il predefinito di una lettura fallita, e scritto
/// coprirebbe quello vero. Un gesto fatto intanto si unisce a ciò che si legge
/// (`join`) e va nel **suo** vault, anche se la finestra ne ha aperto un altro;
/// dopo una lettura fallita lo stesso gesto la riprova.
///
/// Di ogni vault conta **l'ultima permanenza**: la lettura di una di prima, se
/// arriva tardi, non si applica e non si scrive, e ciò che aspettava di unire
/// passa alla nuova. Una scrittura ancora in volo **è** il valore del vault: chi
/// vi rientra parte da lei senza aspettarla, così un host che tace non tiene
/// l'apertura; le scritture dopo le stanno dietro nella coda.
///
/// Legge e scrive con `readStateStrict` e `writeStateStrict`: aggiunge solo
/// l'attesa. Senza un vault aperto e senza letture in corso scrive subito.
export class VaultMemory<T> {
  readonly #shape: MemoryShape<T>;
  #visit: MemoryVisit<T> | null = null;
  readonly #latest = new Map<string | undefined, MemoryVisit<T>>();
  readonly #writes = new Map<string | undefined, { readonly saved: unknown }>();

  constructor(shape: MemoryShape<T>) {
    this.#shape = shape;
  }

  /// Si entra nel vault aperto: il suo valore si legge da capo. Falso se non si è letto.
  open(): Promise<boolean> {
    const visit = this.#enter(false);
    const reading = this.#read(visit, false);
    if (visit.inherited) void trackStateWrite(visit.vault, reading);
    return reading;
  }

  /// Rilegge il valore del vault aperto. Se non riesce resta quello di prima.
  async read(): Promise<void> {
    await this.#read(this.#here(), true);
  }

  /// Il valore del vault aperto, se si è letto o chiesto qualcosa.
  current(): T | undefined {
    return this.#here().last?.value;
  }

  save(value: T): void {
    const visit = this.#here();
    visit.last = { value };
    if (visit.known) {
      this.#write(visit, value);
    } else if (this.#shape.join) {
      visit.early = { value };
      void trackStateWrite(visit.vault, this.#read(visit, true));
    } else if (!visit.reading) {
      this.#tell(visit);
    }
  }

  #enter(known: boolean): MemoryVisit<T> {
    const vault = openVaultRoot();
    const before = this.#latest.get(vault);
    const visit: MemoryVisit<T> = {
      vault, known, last: null, early: null, inherited: before ? this.#unjoined(before) : null,
      reading: null, saves: 0, error: null, told: false,
    };
    this.#latest.set(vault, visit);
    return this.#visit = visit;
  }

  /// Ciò che in `visit` si è fatto e non si è ancora unito a ciò che è scritto.
  #unjoined({ inherited, early }: MemoryVisit<T>): { value: T } | null {
    const { join } = this.#shape;
    return inherited && early && join ? { value: join(inherited.value, early.value) } : early ?? inherited;
  }

  #here(): MemoryVisit<T> {
    const vault = openVaultRoot();
    return this.#visit?.vault === vault && this.#visit ? this.#visit : this.#enter(vault === undefined);
  }

  #read(visit: MemoryVisit<T>, late: boolean): Promise<boolean> {
    if (visit.reading) return visit.reading;
    const reading = this.#readNow(visit, late).finally(() => { visit.reading = null; });
    return visit.reading = reading;
  }

  async #readNow(visit: MemoryVisit<T>, late: boolean): Promise<boolean> {
    const { key, parse, join, apply } = this.#shape;
    const saves = visit.saves;
    let value: T;
    try {
      const writing = this.#writes.get(visit.vault);
      value = await parse(writing ? structuredClone(writing.saved) : await readStateStrict<unknown>(key, visit.vault));
    } catch (error) {
      visit.error = error;
      if (!visit.known && this.#unjoined(visit) && this.#latest.get(visit.vault) === visit) this.#tell(visit);
      return visit.known;
    }
    // In questo vault si è rientrati: vale ciò che legge la permanenza nuova.
    if (this.#latest.get(visit.vault) !== visit) return visit.known;
    // Scritto mentre si leggeva: vale ciò che si è scritto.
    if (visit.saves !== saves) return true;
    const early = this.#unjoined(visit);
    visit.early = visit.inherited = null;
    visit.known = true;
    if (early && join) value = join(value, early.value);
    visit.last = { value };
    if (this.#visit === visit && visit.vault === openVaultRoot()) apply(value, late);
    if (early && join) this.#write(visit, value);
    return true;
  }

  #write(visit: MemoryVisit<T>, value: T): void {
    visit.saves += 1;
    const writing = { saved: this.#shape.toDisk(value) };
    this.#writes.set(visit.vault, writing);
    void writeStateStrict(this.#shape.key, writing.saved, visit.vault)
      .catch((error: unknown) => this.#failed(error))
      .finally(() => { if (this.#writes.get(visit.vault) === writing) this.#writes.delete(visit.vault); });
  }

  /// Non si salva perché non si è letto: una volta per permanenza basta.
  #tell(visit: MemoryVisit<T>): void {
    if (visit.told) return;
    visit.told = true;
    this.#failed(visit.error);
  }

  #failed(error: unknown): void {
    if (this.#shape.failed) this.#shape.failed(error);
    else notify(t("state.not_remembered"), "info");
  }
}

const EXPANDED_KEY = "expanded";
const ACTIVE_SPACE_KEY = "activeSpace";
const EXPLORER_SORT_KEY = "explorerSort";

const explorerSort = new VaultMemory<ExplorerSort>({
  key: EXPLORER_SORT_KEY,
  parse: (saved) => EXPLORER_SORTS.find((mode) => mode === saved) ?? "manual",
  // L'ordine a mano è il predefinito: si dimentica invece di scriverlo.
  toDisk: (sort) => (sort === "manual" ? null : sort),
  join: (_saved, chosen) => chosen,
  apply: (sort) => { state.explorerSort = sort; },
});

const expandedFolders = new VaultMemory<string[]>({
  key: EXPANDED_KEY,
  parse: (saved) => (Array.isArray(saved) ? saved : []),
  // Nessuna cartella aperta si **dimentica** invece di scrivere una lista vuota:
  // è ciò che significa, e il file non si porta dietro una riga per ogni vault
  // che qualcuno ha aperto e richiuso.
  toDisk: (folders) => (folders.length > 0 ? folders : null),
  join: (saved, opened) => [...new Set([...saved, ...opened])],
  apply: (folders, late) => {
    state.expanded = new Set(folders);
    // L'albero è già disegnato senza queste cartelle.
    if (late) emit("documents");
  },
});

const activeSpace = new VaultMemory<string | null>({
  key: ACTIVE_SPACE_KEY,
  parse: (saved) => (typeof saved === "string" ? saved : null),
  toDisk: (space) => space,
  join: (_saved, chosen) => chosen,
  apply: (space) => { state.activeSpace = space; },
});

// Caricare comincia dal predefinito: ciò che c'era è del vault di prima.
export async function loadExplorerSort(): Promise<void> {
  state.explorerSort = "manual";
  await explorerSort.open();
}

/// Chi chiede di ricordare come sta l'albero: un gesto sulle sue righe (`tree`),
/// o la finestra per conto del vault aperto (`vault`).
type Asker = "tree" | "vault";

/// Falso, e tutto torna com'era, se il gesto era sull'albero del vault di prima.
/// Vale anche per `saveExpanded` e `saveActiveSpace`.
export function saveExplorerSort(asker: Asker = "tree"): boolean {
  if (asker === "tree" && !treeOfOpenVault()) {
    state.explorerSort = explorerSort.current() ?? "manual";
    return false;
  }
  explorerSort.save(state.explorerSort);
  return true;
}

export async function loadExpanded(): Promise<void> {
  state.expanded = new Set();
  await expandedFolders.open();
}

export function saveExpanded(asker: Asker = "tree"): boolean {
  if (asker === "tree" && !treeOfOpenVault()) {
    state.expanded = new Set(expandedFolders.current() ?? []);
    return false;
  }
  expandedFolders.save([...state.expanded]);
  return true;
}

/// Apre `folder` nell'albero alla fine di un gesto cominciato in `visit`
/// (`vaultVisit()`): se intanto la finestra ha cambiato vault non è più una sua
/// cartella, anche se l'albero nuovo è già disegnato.
export function expandAfterGesture(visit: number | null, ...folders: string[]): void {
  if (visit === null || visit !== vaultVisit()) return;
  for (const folder of folders) if (folder) state.expanded.add(folder);
  saveExpanded();
}

export async function loadActiveSpace(): Promise<void> {
  state.activeSpace = null;
  await activeSpace.open();
}

export function saveActiveSpace(asker: Asker = "tree"): boolean {
  if (asker === "tree" && !treeOfOpenVault()) {
    state.activeSpace = activeSpace.current() ?? null;
    return false;
  }
  activeSpace.save(state.activeSpace);
  return true;
}

/// Rileggere: **assente non è un errore**, ed è il caso normale del primo avvio.
/// Nemmeno un errore lo è, qui: senza vault aperto — o con un file di stato che
/// non si è potuto leggere — si riparte dal default, che è ciò che la shell
/// mostrava prima che qualcuno guardasse qualcosa. Perdere lo scroll è meglio di
/// una shell che non parte.
///
/// Chi su ciò che legge **riscrive** (un elenco della persona) usa invece
/// `readStateStrict`: per lui «non si è letto» e «non c'è niente» sono due cose.
export async function readState<T>(key: string, vault: string | undefined = openVaultRoot()): Promise<T | null> {
  try {
    return await readStateStrict<T>(key, vault);
  } catch {
    return null;
  }
}

/// Come `readState`, ma una lettura fallita arriva a chi ha chiesto.
export function readStateStrict<T>(key: string, vault: string | undefined = openVaultRoot()): Promise<T | null> {
  return api.viewState<T>(key, ...vaultArg(vault));
}

/// Le scritture di stato passano da una coda che **coalesce per vault e
/// chiave**: due scritture della stessa chiave accavallate sono una scrittura
/// sola, con l'ultimo valore; due chiavi diverse, o la stessa in due vault, non
/// si mettono in coda a vicenda. La forma sta in `ui/race.ts`, accanto a
/// `Queue` — non qui, perché chi domani avrà bisogno di «deve arrivare, ma conta
/// solo l'ultimo valore per quella chiave» la eredita dal posto che tutti
/// attraversano.
const stateQueue = new CoalescingQueue();

/// Ciò che ogni vault aspetta ancora di scrivere.
const unsettled = new Map<string, Set<Promise<unknown>>>();

/// Segna `work` come una scrittura di `vault` ancora in corso, finché non finisce:
/// `settleStateWrites` la aspetta. Serve a chi prima di scrivere legge.
export function trackStateWrite<T>(vault: string | undefined, work: Promise<T>): Promise<T> {
  const root = vault ?? "";
  const pending = unsettled.get(root) ?? new Set<Promise<unknown>>();
  unsettled.set(root, pending);
  pending.add(work);
  const done = () => {
    pending.delete(work);
    if (pending.size === 0 && unsettled.get(root) === pending) unsettled.delete(root);
  };
  work.then(done, done);
  return work;
}

/// Le operazioni che leggono e poi scrivono la stessa chiave, una alla volta per
/// vault: due aggiunte di fila si vedono.
const turns = new Map<string, Queue>();

/// Mette in fila un'operazione su `key` di `vault`, che la chiusura del vault
/// aspetta. Per gli elenchi della persona, che si rileggono prima di riscriverli.
export function inStateTurn<T>(key: string, vault: string | undefined, job: () => Promise<T>): Promise<T> {
  const id = JSON.stringify([vault ?? "", key]);
  const queue = turns.get(id) ?? new Queue();
  turns.set(id, queue);
  return trackStateWrite(vault, queue.enqueue(job));
}

/// Le scritture di `vault` ancora senza risposta, una per una.
export function waitingWrites(vault: string | undefined): object[] {
  return [...(unsettled.get(vault ?? "") ?? [])];
}

/// Aspetta che le scritture chieste in `vault` siano finite, comprese quelle che
/// arrivano nell'attesa. Si chiama **prima di chiuderlo nell'host**: un vault
/// chiuso non riceve più niente. Si aspetta al più `ms`: un host che tace non
/// tiene chi vuole andarsene. Falso se qualcosa è rimasto senza risposta, e chi
/// ha chiamato lo dice.
export async function settleStateWrites(vault: string | undefined, ms = LEAVE_WAIT_MS): Promise<boolean> {
  const until = Date.now() + ms;
  for (;;) {
    const pending = unsettled.get(vault ?? "");
    if (!pending) return true;
    if (Date.now() >= until) return false;
    try {
      await inTime(Promise.allSettled([...pending]), until - Date.now());
    } catch {
      return false;
    }
  }
}

/// Ricordare, **senza aspettare**: chi apre una cartella nell'albero non deve
/// fermarsi per una scrittura su disco.
///
/// Il vault è quello **del momento in cui si chiede**, non quello del momento in
/// cui il turno arriva: nel mezzo la finestra può averne aperto un altro, e la
/// disposizione del primo finirebbe nel secondo.
///
/// La scrittura passa dalla coda qui sopra: parte appena il turno della sua
/// chiave arriva, e un errore resta un avviso, non un'eccezione.
///
/// L'obiezione che teneva questo punto in console era giusta e riguardava il
/// *testo*, non il canale: nominare la chiave voleva dire un avviso diverso a
/// ogni click, per un file di cache che al prossimo avvio si riscrive da sé. La
/// frase qui non la nomina, e allora quattordici fallimenti di fila diventano
/// una riga con «×14» — che è esattamente ciò per cui `raccogli` esiste (§10.3).
/// Il tono è `info`: non si è perso lavoro dell'utente, si è persa la memoria di
/// come aveva lasciato i pannelli.
export function writeState(key: string, value: unknown, vault: string | undefined = openVaultRoot()): void {
  writeStateStrict(key, value, vault).catch(() => notify(t("state.not_remembered"), "info"));
}

/// Come `writeState`, ma chi scrive aspetta l'esito e l'errore è suo: un elenco
/// della persona non è «come hai lasciato i pannelli».
export function writeStateStrict(key: string, value: unknown, vault: string | undefined = openVaultRoot()): Promise<void> {
  return trackStateWrite(vault, stateQueue.enqueueByKey(JSON.stringify([vault ?? "", key]), () =>
    api.setViewState(key, value, ...vaultArg(vault))));
}

/// La radice del vault aperto adesso, o `undefined` se nessuno lo è: il **vault
/// del gesto** (FUB-001). Un gesto lo legge quando parte e lo nomina nelle sue
/// chiamate, così un comando che aspetta (una conferma, un'altra chiamata)
/// raggiunge il vault in cui è nato anche se nel frattempo ne è stato aperto
/// un altro: senza, l'host risponde con il vault corrente.
///
/// Sta qui, nel foglio da cui dipendono tutti, e non in `state/vault.ts`: le
/// letture di `host/query.ts` lo nominano, e `state/vault.ts` importa quel
/// modulo.
export function openVaultRoot(): string | undefined {
  return state.vaultRoot || undefined;
}

/// La permanenza in un vault, e se la finestra lo sta lasciando.
let visit = 1;
let leaving = false;

/// Quale permanenza in un vault è questa: un numero che cambia a ogni uscita,
/// `null` mentre la finestra è fra un vault e l'altro.
///
/// La radice da sola non basta: durante un cambio nomina ancora il vault di
/// prima quando le sue sessioni sono già chiuse, e dopo una riapertura è la
/// stessa. Chi riprende dopo un'attesa confronta questo.
export function vaultVisit(): number | null {
  return leaving ? null : visit;
}

/// La finestra lascia il vault: le sue sessioni si chiudono, o l'host lo chiude.
export function leaveVaultVisit(): void {
  if (!leaving) visit++;
  leaving = true;
}

/// La finestra è nel vault `root`: da qui `openVaultRoot` nomina lui.
export function enterVaultVisit(root: string): void {
  if (state.vaultRoot && state.vaultRoot !== root) treeOfAnother = true;
  state.vaultRoot = root;
  leaving = false;
}

/// L'apertura di un vault in corso: di chi è, e chi ne aspetta la fine.
let opening: { by: object; over: Promise<void>; end: () => void } | null = null;

/// Comincia l'apertura di `by`. Fino alla fine non si sa quale vault mostrerà
/// la finestra, né se il testo delle sue sessioni è già quello che la persona
/// ritrova: prima del rientro delle bozze un confronto lo farebbe col file.
export function vaultOpens(by: object): void {
  if (opening?.by === by) return;
  opening?.end();
  let end: () => void = () => {};
  const over = new Promise<void>((done) => { end = done; });
  opening = { by, over, end };
}

/// L'apertura di `by` è finita, comunque sia andata: le bozze sono rientrate, è
/// fallita, o la si è abbandonata. Falso se non era la sua.
export function vaultOpened(by: object): boolean {
  if (opening?.by !== by) return false;
  opening.end();
  opening = null;
  return true;
}

/// La fine dell'apertura in corso, o `null` se non ce n'è una.
export function vaultOpening(): Promise<void> | null {
  return opening?.over ?? null;
}

/// L'albero sullo schermo è ancora quello del vault di prima: fra l'ingresso in
/// un vault e il suo primo elenco le righe vecchie restano, e si possono premere.
let treeOfAnother = false;

/// Se le righe dell'albero sono del vault aperto: un gesto su quelle di un altro
/// non dice niente di questo.
export function treeOfOpenVault(): boolean {
  return !treeOfAnother;
}

/// Se un gesto dell'albero cominciato in `visit` (`vaultVisit()`) vale ancora:
/// la finestra non ha cambiato vault, e le righe sono le sue. Un percorso preso
/// da un altro vault nominerebbe, qui, il file con lo stesso nome.
export function treeGestureHolds(visit: number | null): boolean {
  return visit !== null && visit === vaultVisit() && treeOfOpenVault();
}

/// L'albero disegna un elenco di `vault`.
export function treeDrawnFor(vault: string | undefined): void {
  if (vault === openVaultRoot()) treeOfAnother = false;
}

/// Il vault come **ultimo argomento** di una chiamata, o niente se non c'è: una
/// chiamata senza vault resta identica a com'era, e chi l'ascolta non vede un
/// `undefined` in coda. Si usa spalmandolo: `api.leggi(id, ...vaultArg(vault))`.
export function vaultArg(vault: string | null | undefined): [string] | [] {
  return vault ? [vault] : [];
}
