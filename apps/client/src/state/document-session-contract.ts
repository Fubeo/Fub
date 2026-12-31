// Il contratto di `DocumentSession`: le porte verso l'host e verso le
// superfici, e gli esiti che la sessione e la collezione restituiscono. Solo
// tipi; `document-session.ts` li riesporta per chi li importa da lì.
import type { CommandOutcome, DocumentSource, Origin, WriteBase } from "../host/contract";
import type { SourceKind } from "../host/enums.generated";
import type { Closing, HeldRefusal } from "./document-session-held";
import type { Outcome, SaveState } from "./saving";
import type { TextOperation } from "../editors/core/text-operation";

/// La porta con cui una superficie si sottoscrive a una sessione. Soltanto
/// dati: niente DOM, niente editor, niente cursore, selezione o history —
/// ciò che la superficie fa del dato ricevuto resta tutto suo.
export interface DocumentSurface {
  /// Identità stabile e opaca della registrazione. Due registrazioni con la
  /// stessa identità sono la stessa superficie rimontata, non due superfici.
  readonly id: string;
  /// Scrive a un percorso, non a quel file: le annotazioni stanno accanto al
  /// loro PDF. Se il file cambia nome non lo segue, e una modifica col nome di
  /// prima non va al file rinominato.
  readonly fixedName?: boolean;
  /// Il dato autorevole da applicare. Sincrono: la sessione non aspetta
  /// niente da chi lo riceve.
  sync(update: DocumentSurfaceUpdate): void;
  /// La sessione si è chiusa per sempre e la superficie è già staccata: per
  /// chi vive oltre un riquadro, come una sessione live.
  closed?(): void;
  /// Il file ha cambiato nome, e la sessione con lui: per chi lo ridice a
  /// un'altra pagina. Un riquadro lo sa già da chi ha rinominato.
  renamed?(id: string): void;
  /// Il testo intero con dentro ciò che la superficie tiene ancora per sé (una
  /// scheda della lavagna prima della sua pausa); `null` se non tiene niente.
  /// Lo legge soltanto la bozza.
  pendingText?(): string | null;
  /// Registra adesso il testo tenuto per sé: diventa una modifica della
  /// sessione, come alla fine della pausa. Se la registrazione passa da un
  /// passo asincrono (la cella di un foglio, confermata dal suo provider) la
  /// superficie ne dà la promessa, e la sessione la aspetta prima di
  /// salvare, leggere il disco o chiudersi (`settled`). Rifiuta se il testo non
  /// entra; `"nothing"` se alla fine non c'era niente da scrivere, o se la
  /// sessione ha già tutto. `keepOpen`: chi salva o rilegge il disco mentre si
  /// scrive; il campo aperto resta aperto, se la superficie sa farlo.
  commitPending?(keepOpen?: boolean): CommitOutcome | Promise<CommitOutcome>;
  /// Avvisa a ogni cambio del testo tenuto per sé, con `true` se ne resta, e
  /// subito se all'iscrizione ce n'è già: una superficie messa da parte torna
  /// con ciò che non è entrato.
  /// L'avviso non chiama il nucleo; il disposer lo ferma.
  watchPending?(listener: (pending: boolean) => void): () => void;
  /// Le scritture già confermate che l'host non ha ancora accettato, e che la
  /// sessione non ha. Non sono testo tenuto: la bozza e chi legge il disco non
  /// le guardano, le aspetta soltanto chi salva o chiude.
  readonly inFlight?: WritesInFlight;
}

/// Una scrittura che non è entrata: la ragione, e il testo, o `null` se era una
/// modifica senza testo o non si sa quale.
export interface RefusedText {
  readonly reason: string;
  readonly text: string | null;
}

/// Quanto deve restare davanti, in millisecondi, la frase di un rifiuto perché
/// la si sia letta: chi porta via la superficie prima la ridice (`Leaving`).
export const UNREAD_MS = 5_000;

/// Stacca una superficie. Con `wait`, se le resta qualcosa da scrivere, dà la
/// promessa di quando ha finito: fino ad allora la sessione la conta, e chi
/// chiama la tiene viva (`SessionSurfaces.attach`). Che cosa ne è stato lo dice la
/// superficie a chi l'ha portata via (`Leaving`).
export type DetachSurface = (wait?: boolean) => Promise<void> | void;

export interface WritesInFlight {
  any(): boolean;
  /// Quando sono arrivate alla sessione; rifiuta con la ragione se non entrano.
  landed(): Promise<void>;
  /// Cambia a ogni scrittura o tasto nuovo di chi scrive, testo tenuto
  /// compreso, e non quando la superficie porta avanti ciò che ha già: chi ha
  /// aspettato queste senza risposta riconosce che sono le stesse.
  mark(): string;
}

/// Ciò che la sessione diffonde alle superfici: o l'operazione tipizzata
/// appena accettata (ai **pari** della sorgente), o il testo autorevole per
/// intero (una sostituzione esterna: ricarica pulita, conflitto, bozza).
export type DocumentSurfaceUpdate =
  | { kind: "operation"; text: string; operation: TextOperation }
  | { kind: "text"; text: string };

/// Una modifica dell'editor ridotta ai soli dati che la sessione valida.
export interface SurfaceEdit {
  readonly text: string;
  readonly operation: TextOperation;
}

/// Esito di una modifica portata da una superficie: accettata (e diffusa ai
/// pari), oppure respinta col testo autorevole a cui la sorgente si
/// riallinea, senza che la sessione abbia mutato nulla.
/// L'esito di `commitPending`: del testo battuto e poi tolto non lascia nessuna
/// modifica, e chi chiude non deve scambiarlo per un rifiuto.
export type CommitOutcome = void | "nothing";

export type SurfaceChangeResult =
  | { kind: "accepted" }
  | { kind: "realigned"; text: string }
  | { kind: "untracked" };

/// Ogni porta accetta in coda il **vault** a cui rivolgersi (FUB-001). La
/// sessione lo fissa quando nasce e lo ripete a ogni chiamata: «il vault
/// corrente» dell'host cambia quando se ne apre un altro, e un salvataggio o
/// una bozza partiti dopo non devono finire in quello nuovo. Assente: l'host
/// risponde con il corrente, come prima.
///
/// Leggere non apre. Una sessione apre il suo documento sotto la sua **chiave
/// di apertura** (`open`), e la chiude quando esce per sempre: con
/// `openDocument` legge, con `writeDocument(…, open)` scrive, con
/// `documentClosed(open)` chiude. Quali documenti l'host tiene sotto la chiave
/// lo decide l'host: la sessione la passa per ogni formato. `readDocument` è
/// la lettura semplice, che non tiene niente.
export interface DocumentSessionApi {
  readDocument(id: string, vault?: string | null): Promise<DocumentSource>;
  openDocument(id: string, open: string, vault?: string | null): Promise<DocumentSource>;
  writeDocument(id: string, text: string, base: WriteBase, vault?: string | null, open?: string): Promise<string>;
  /// I byte di un file che nessun formato serve — un `.svg`, un `.txt`. Il
  /// kernel rifiuta `writeDocument` su quei file, perché non c'è un modello
  /// da riparsare, e accetta i byte con la stessa guardia: `expected` è la
  /// revisione attesa sul disco (CAS), `null` una creazione esclusiva.
  resourceWrite(
    id: string,
    bytes: Uint8Array,
    expected: string | null,
    vault?: string | null,
  ): Promise<{ readonly revision: string }>;
  /// `saving`: la revisione che il salvataggio in volo produrrà, se la bozza
  /// parte durante un salvataggio (IMP-1801); assente quando non ce n'è uno.
  saveDraft(id: string, text: string, base: string | null, vault?: string | null, saving?: string): Promise<void>;
  discardDraft(id: string, vault?: string | null): Promise<void>;
  /// La sessione con la chiave `open` è uscita: l'host lascia andare ciò che
  /// teneva sotto la chiave. Chiudere una chiave sconosciuta o già chiusa non
  /// costa niente.
  documentClosed(open: string, vault?: string | null): Promise<void>;
}

/// Le porte che una `DocumentSession` vede: quelle della collezione, già
/// legate al vault e alla chiave della sessione.
export interface SessionPort {
  readDocument(id: string): Promise<DocumentSource>;
  writeDocument(id: string, text: string, base: WriteBase): Promise<string>;
  saveDraft(id: string, text: string, base: string | null, saving?: string): Promise<void>;
  discardDraft(id: string): Promise<void>;
}

export interface DocumentSurfaceDescriptor {
  readonly formatId: string | null;
  readonly sourceKind: SourceKind;
  readonly revision?: string;
}

export interface DocumentSurfaceSource extends DocumentSurfaceDescriptor {
  readonly text: string;
}

export interface DocumentSessionSnapshot {
  readonly id: string;
  readonly text: string;
  readonly base: WriteBase;
  readonly dirty: boolean;
  readonly result: Outcome;
  readonly saveState: SaveState | null;
  readonly echoes: number;
  readonly suspended: boolean;
  readonly pendingDeletion: boolean;
  readonly lifecycle: "open" | "closed";
}

export type ExternalChangeResult =
  | { kind: "untracked" }
  | { kind: "echo" }
  | { kind: "warning"; cause: "altra_app" | "riscrittura" }
  /// `quiet`: la scrittura era quella che un comando aveva annunciato
  /// (`expectWrite`), e la ricarica non si dice.
  | { kind: "reloaded"; text: string; changed: boolean; quiet?: true }
  | { kind: "stale" }
  | { kind: "unavailable" };

export type ReloadResult =
  | { kind: "missing" }
  | { kind: "dirty" }
  | { kind: "reloaded"; text: string; changed: boolean }
  | { kind: "stale" }
  | { kind: "unavailable" };
export type DiskReloadResult = Exclude<ReloadResult, { kind: "missing" } | { kind: "dirty" }>;

export type ConflictResolutionResult =
  | { kind: "none" }
  | { kind: "kept" }
  // `kept`: il testo dell'utente (quello che c'era alla scelta) è nella
  // Cronologia, conservato adesso o da un «Usa disco» di prima sullo stesso
  // testo. Con la rilettura mancata è ciò che dice all'utente che il testo è
  // salvo anche se il conflitto resta aperto.
  | { kind: "discarded"; reload: ReloadResult; kept: boolean }
  // Il testo dell'utente non si è potuto mettere in salvo: niente è stato
  // scartato, il conflitto resta aperto e la scelta si può ripetere.
  | { kind: "keep-failed"; error: unknown }
  // «Usa disco» non ha potuto togliere la bozza: niente è stato scartato, il
  // conflitto resta aperto col testo dell'utente e la scelta si può ripetere.
  // Scartare il buffer lasciando la bozza la farebbe tornare alla prossima
  // apertura, come un conflitto già risolto (IMP-1801). `kept` come sopra.
  | { kind: "draft-failed"; error: unknown; kept: boolean };

/// Mette in salvo il testo che «Usa disco» sta per scartare (la shell lo
/// conserva nella cronologia con `version.keep`). Una promessa rifiutata
/// ferma lo scarto.
export type KeepDiscarded = (text: string) => Promise<void>;

/// Com'è andata una rinomina, per le sessioni. `command` è l'esito del comando
/// del kernel quando la rinomina è passata da lì (`renameKeepingBuffer`): la
/// frase e l'annullamento, che chi ha fatto il gesto mostra (UX-045). `links`
/// sono i link aggiornati, se l'host li ha contati.
export type RenameResult =
  | { kind: "renamed"; from: string; to: string; command?: CommandOutcome; links?: number }
  | { kind: "already-renamed"; from: string; to: string; command?: CommandOutcome; links?: number }
  | { kind: "missing"; from: string; to: string; command?: CommandOutcome; links?: number }
  | { kind: "collision"; from: string; to: string };

export type DeletionResult =
  | { kind: "deleted"; dirty: boolean }
  | { kind: "ignored" };
/// `unsaved`: il buffer è rimasto sporco dopo il flush — il salvataggio è
/// fallito o c'è un conflitto — e la sessione **resta aperta**. Chiudere una
/// sessione così butterebbe l'unica copia del lavoro; la decisione è di chi ha
/// chiuso la linguetta, non di questa collezione.
export type CloseResult =
  | { kind: "closed"; dirty: boolean }
  | { kind: "unsaved" }
  | { kind: "active" }
  | { kind: "missing" };

/// `text` c'è quando il buffer era sporco: il lavoro non salvato, messo in
/// bozza e restituito a chi può offrire di ricreare la nota.
/// `lost`: una superficie aveva ancora del testo che non è arrivato in tempo.
/// `package`: il lavoro di un documento di testo, tutto nella sua bozza.
export type ExternalRemovalResult = { kind: "removed"; dirty: boolean; text?: string; lost?: boolean; package?: true };

export type ConflictChoice = "mine" | "theirs";
export type DocumentSessionEvent =
  | { kind: "changed"; id: string }
  | { kind: "saved"; id: string }
  /// `left`: era l'ultimo testo di una sessione già chiusa, che non è né nel
  /// file né in una bozza. Non riguarda la sessione che ha adesso il documento.
  | { kind: "save-failed"; id: string; error: unknown; outcome: "conflitto" | "fallito"; left?: true }
  | { kind: "draft-blind"; id: string }
  /// Dopo un `draft-blind`, ogni documento non salvato ha di nuovo la sua bozza
  /// (`id` è l'ultimo tornato). Chi si salva o si chiude esce senza dirlo.
  | { kind: "draft-restored"; id: string }
  | { kind: "deletion-changed"; id: string; pending: boolean };

/// Le sessioni dei documenti che si salvano a pacchetto, non a testo (l'editor
/// nuovo dei documenti, `document-session-package.ts`). La collezione le
/// interroga accanto alle sue (`attachPackages`): la shell legge sporco, stato
/// del salvataggio, chiusura, eco, conflitto e rimozione da un posto solo, e
/// gli eventi arrivano agli stessi ascoltatori. `null` dove `id` non è suo.
export interface PackageCompanion {
  /** `draft-blind` e `draft-restored` arrivano a ogni bozza: a dirli una volta sola è la collezione. */
  connect(emit: (event: DocumentSessionEvent) => void): void;
  has(id: string): boolean;
  isDirty(id: string): boolean;
  dirtyIds(): string[];
  saveState(id: string): SaveState | null;
  saveStates(): (SaveState | null)[];
  /** Salva `id`; `true` se resta sporco. */
  flush(id: string): Promise<boolean>;
  /** Dei comandi che il motore non ha ancora eseguito, salvo quelli che `closing` lascia. */
  writesInFlight(closing?: Closing): boolean;
  /** Aspetta quei comandi, e dice di quali documenti qualcosa è rimasto fuori. */
  recordHeld(id?: string, ms?: number, closing?: Closing): Promise<HeldRefusal[]>;
  /** Salva tutto; i documenti ancora sporchi. */
  flushAll(closing?: Closing): Promise<string[]>;
  /** Salva e mette in bozza; i documenti senza nessuna copia. */
  flushBeforeClose(closing?: Closing): Promise<string[]>;
  /** Fa partire le bozze che mancano; i documenti il cui testo non ha ancora una copia. */
  protectNow(): string[];
  handleExternalChange(id: string, source: Origin): Promise<ExternalChangeResult> | null;
  resolveConflict(id: string, choice: ConflictChoice): Promise<ConflictResolutionResult> | null;
  /** Rilegge `id` se è pulito. */
  reloadIfClean(id: string): Promise<ReloadResult> | null;
  /** Il nome `id` è di un documento aperto, che una rinomina non può coprire. */
  occupies(id: string): boolean;
  /** Sposta la sessione; che `to` sia libero lo ha guardato chi chiama (`occupies`). */
  rename(from: string, to: string): void;
  /** Il file è sparito. Una promessa se il motore deve ancora qualcosa: si aspetta poco, e `lost` dice se non è arrivato. */
  removed(id: string): ExternalRemovalResult | Promise<ExternalRemovalResult> | null;
  /** La cancellazione chiesta da qui: ferma scrittura e salvataggi; `false` se il documento non è suo o già si cancella. */
  beginDeletion(id: string): boolean;
  cancelDeletion(id: string): void;
  isDeletionPending(id: string): boolean;
  /** Cancella con `run`, dietro i salvataggi in volo; dice se era sporco, `null` se il documento non è suo. */
  delete(id: string, run: (id: string) => Promise<void>): Promise<boolean> | null;
  /** Chiude tutto; i documenti che erano sporchi. */
  closeAll(): string[];
}
