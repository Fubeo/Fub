// Stato autorevole e protocollo di persistenza di un documento aperto.
//
// Un `DocumentSession` è una sola istanza per documento: possiede il testo,
// l'origine della scrittura, la coda e i due debounce. Il pannello possiede le
// superfici e osserva soltanto eventi e snapshot immutabili.
import { api as defaultApi } from "../host/ipc";
import { isErrorKind } from "../host/errors";
import type { DocumentSource, DraftInfo, Origin, WriteBase } from "../host/contract";
import { Queue } from "../ui/race";
import {
  consumeOwnEcho,
  consumeUnderChange,
  failureOutcome,
  stateOf,
  summarizeSaveStates,
  writeCountingEcho,
  type Outcome,
  type SaveState,
} from "./saving";
import { rejoinDrafts, type DraftBuffer, type DraftBufferStore, type Restored } from "./drafts";
import { state as shellState, vaultVisit } from "./store";
import { renameNote, renamedLinks, vaultArg } from "./vault";
import { lineFeeds, tryApplyOperation } from "../editors/core/text-operation";
import { type InFlightWrite, inFlightWrite, textRevision } from "./text-revision";
import { newOpenKey } from "./open-key";
import { type Closing, inTime, LEAVE_WAIT_MS, type HeldRefusal } from "./document-session-held";
import { SessionSurfaces } from "./document-session-surfaces";
import { BlindDrafts, chosenFile, ClosedWrites, copyBase, failDeletedRead, documentKey, ExpectedWrites, journalLeft, notLeft, baseAfterClose, type DraftOutcome, type DraftWork, type SessionHooks, type SessionListener, type SessionState } from "./document-session-parts";
export { isDocumentDeletedDuringRead } from "./document-session-parts";

const SAVE_MS = 400;
/** La cadenza delle bozze: al più una ogni `DRAFT_MS` mentre si scrive. */
export const DRAFT_MS = 1_000;

import type {
  DetachSurface,
  DocumentSurface,
  SurfaceEdit,
  SurfaceChangeResult,
  DocumentSessionApi,
  SessionPort,
  DocumentSurfaceDescriptor,
  DocumentSurfaceSource,
  DocumentSessionSnapshot,
  ExternalChangeResult,
  ReloadResult,
  DiskReloadResult,
  ConflictResolutionResult,
  KeepDiscarded,
  RenameResult,
  DeletionResult,
  CloseResult,
  ExternalRemovalResult,
  ConflictChoice,
  DocumentSessionEvent,
  PackageCompanion,
} from "./document-session-contract";
export type * from "./document-session-contract";

const OWNER_TOKEN = Symbol("DocumentSession owner");
type OwnerToken = typeof OWNER_TOKEN;

/** The per-document owner. Its constructor is guarded by the collection token. */
export class DocumentSession implements DraftBuffer {
  #id: string;
  #state: SessionState;
  /// La coda delle scritture del file e dei comandi distruttivi.
  #queue = new Queue();
  /// La scrittura del buffer in volo, se c'è: si compie quando il suo esito
  /// è nella sessione e, per un giornale, le superfici hanno il testo
  /// riportato sui byte nuovi (`writing`).
  #writing: Promise<void> | null = null;
  /// «Mantieni il mio testo» non ancora sul disco: la revisione da cui il testo discendeva.
  #chosenOver: string | null = null;
  /// Il testo copre un file che c'era, anche se non si sa da quale versione discenda.
  #existed = false;
  /// Il file della scelta, letto se la sua scrittura ha dovuto aspettare (`baseAfterClose`).
  #chosenFile: Promise<string | null> | null = null;
  /// Chiusa da una rimozione o da uno scarto: del suo testo ha già deciso chi l'ha chiusa.
  #left = false;
  /// La coda delle bozze, separata da quella del file (#485): una bozza parte
  /// anche mentre una scrittura lenta è in volo, con la base che quella
  /// scrittura conosce, così un crash in quei secondi ha comunque il testo.
  /// Una sola scrittura o un solo scarto di bozza alla volta: l'host le riceve
  /// nell'ordine in cui sono partite, e una risposta vecchia non passa sopra a
  /// una bozza più nuova.
  #draftQueue = new Queue();
  #saveTimer: number | undefined;
  #draftTimer: number | undefined;
  #draftGeneration = 0;
  #draftWork: DraftWork | undefined;
  #draftOutcome: DraftOutcome | undefined;
  #externalGeneration = 0;
  #activityGeneration = 0;
  /// Le modifiche accettate dalle superfici, contate per `recordHeld`.
  #acceptedChanges = 0;
  /// Una cancellazione è in corso, e la sessione è chiusa in attesa dell'esito.
  #deleting = false;
  /// Il testo che «Usa disco» ha già messo in salvo in questo conflitto: se la
  /// rilettura è mancata e la scelta si ripete sullo stesso testo, non si
  /// conserva una seconda volta.
  #keptInConflict: string | undefined;
  /// Il testo della bozza che questa sessione sa scritta dall'host, o `null`
  /// se non ne sa nessuna (mai scritta, o tolta). Lo aggiorna ogni bozza e ogni
  /// scarto riuscito, nell'ordine della coda delle bozze.
  #storedDraft: string | null = null;
  /// La revisione che la scrittura del file in volo produrrà, se va a segno:
  /// le bozze scritte intanto la portano (`saving`), così al recupero il
  /// kernel sa se discendono dal file di prima o da quello nuovo (IMP-1801).
  ///
  /// L'impronta si calcola solo quando una bozza la chiede, e una volta sola:
  /// quasi ogni salvataggio parte e arriva senza una bozza in mezzo, e un
  /// disegno grande non paga l'impronta del suo testo a ogni tratto.
  #inFlight: InFlightWrite | null = null;
  readonly #api: SessionPort;
  readonly #hooks: SessionHooks;
  /// Le superfici sottoscritte, e il testo che tengono ancora per sé.
  readonly #surfaces = new SessionSurfaces(() => this.#heldChanged());
  readonly #held = this.#surfaces.held;

  constructor(
    token: OwnerToken,
    id: string,
    text: string,
    base: WriteBase,
    api: SessionPort,
    hooks: SessionHooks,
  ) {
    if (token !== OWNER_TOKEN) throw new Error("DocumentSession must be created by its owner");
    this.#id = id;
    this.#state = {
      text,
      base: copyBase(base),
      dirty: false,
      result: "ok",
      echoes: 0,
      suspended: false,
      pendingDeletion: false,
      lifecycle: "open",
    };
    this.#api = api;
    this.#hooks = hooks;
  }

  get dirty(): boolean { return this.#state.dirty; }
  get id(): string { return this.#id; }
  text(): string { return this.#state.text; }
  result(): Outcome { return this.#state.result; }
  saveState(): SaveState | null { return stateOf(this.#state); }

  snapshot(): DocumentSessionSnapshot {
    return {
      id: this.#id,
      text: this.#state.text,
      base: copyBase(this.#state.base),
      dirty: this.#state.dirty,
      result: this.#state.result,
      saveState: this.saveState(),
      echoes: this.#state.echoes,
      suspended: this.#state.suspended,
      pendingDeletion: this.#state.pendingDeletion,
      lifecycle: this.#state.lifecycle,
    };
  }
  activityGeneration(): number {
    return this.#activityGeneration;
  }

  /**
   * La scrittura del buffer in volo, o `null`. La promessa si compie (anche
   * se la scrittura fallisce) quando l'esito è nella sessione: per un
   * giornale (`grid_journal`) le superfici hanno già ricevuto il testo sui
   * byte nuovi. Annullare un comando del foglio mentre il giornale si scrive
   * lo toglierebbe da un testo che il disco ha già (IMP-6400): la griglia
   * aspetta qui, e l'annulla va alla sessione sui byte scritti.
   */
  writing(): Promise<void> | null {
    return this.#writing;
  }

  retain(): void {
    if (this.#isOpen()) this.#activityGeneration++;
  }

  /**
   * The validated surface path is the only production mutation entry. This
   * helper keeps the mutation itself private while programmatic replacement
   * paths continue to use `restoreDraft`/`syncDoc` without a fake operation.
   */
  #acceptTextChange(text: string): void {
    if (!this.#isOpen() || this.#state.pendingDeletion) return;
    this.#activityGeneration++;
    this.#externalGeneration++;
    this.#draftGeneration++;
    this.#state.text = text;
    this.#state.dirty = true;
    // Persistence is armed before observers can throw. A synchronous UI
    // observer may still reject the call, but it cannot lose the edit.
    this.scheduleSave();
    this.scheduleDraft();
    this.#emit({ kind: "changed", id: this.#id });
  }

  /**
   * Una superficie porta la sua operazione tipizzata. La sessione è l'unico
   * posto che la valida: preimage e risultato si misurano sul testo
   * autorevole (sulla stessa normalizzazione di terminatori che poi applica
   * il motore). Respingere non muta niente: la sorgente riceve il testo
   * autorevole e si riallinea da sé. Accettare aggiorna una volta, programma
   * salvataggio e bozza, e diffonde l'operazione a tutti i pari **tranne la
   * sorgente** — che la sua editor ce l'ha già.
   */
  acceptSurfaceChange(surfaceId: string, edit: SurfaceEdit): SurfaceChangeResult {
    // A pending destructive command makes every editor read-only. Keep the
    // authoritative buffer untouched even if a stale adapter callback arrives.
    // Ciò che una superficie aveva già confermato e aspettava il suo host entra
    // invece nel testo: se la cancellazione riesce se ne va col file, se
    // fallisce la sessione riaperta lo ha.
    const late = (this.#deleting || this.#state.pendingDeletion) && this.#surfaces.awaits(surfaceId);
    if (!late && !this.#isOpen()) return { kind: "untracked" };
    if (!late && this.#state.pendingDeletion) return { kind: "realigned", text: this.#state.text };
    // Preimage e atteso passano dallo stesso lavello: devono essere
    // normalizzati identicamente, o la validazione regge per caso.
    const expected = lineFeeds(edit.text);
    const applied = tryApplyOperation(lineFeeds(this.#state.text), edit.operation);
    if (applied.kind !== "applied" || applied.text !== expected) {
      return { kind: "realigned", text: this.#state.text };
    }
    this.#acceptedChanges++;
    if (late) {
      this.#state.text = edit.text;
      this.#state.dirty = true;
      this.#draftGeneration++;
    } else {
      this.#acceptTextChange(edit.text);
    }
    this.#surfaces.fanOut({ kind: "operation", text: edit.text, operation: edit.operation }, surfaceId);
    return { kind: "accepted" };
  }

  /**
   * Attacca una superficie a questa sessione. L'identità è la chiave: la
   * stessa registrazione attaccata due volte resta una sola sottoscrizione,
   * una rimontata con la stessa identità rimpiazza la precedente. Il disposer
   * è indempiente e stacca soltanto la registrazione che gli è stata data.
   */
  attachSurface(surface: DocumentSurface): DetachSurface {
    return this.#isOpen() ? this.#surfaces.attach(surface) : () => {};
  }
  follows(surfaceId: string): boolean { return this.#surfaces.follows(surfaceId); }

  /**
   * Il testo tenuto da una superficie è cambiato. Nessuna chiamata al nucleo
   * né al disco: la bozza si arma con la sua cadenza e, quando parte, chiede il
   * testo intero alla superficie.
   */
  #heldChanged(): void {
    if (!this.#isOpen() || this.#state.pendingDeletion) return;
    this.#draftGeneration++;
    this.scheduleDraft();
  }

  writesInFlight(closing?: Closing): boolean {
    return this.#isOpen() && this.#held.inFlight && !closing?.leaves(this.#held);
  }

  /// Se una superficie tiene testo che la sessione non ha ancora.
  hasPending(closing?: Closing): boolean {
    return this.#isOpen() && this.#held.any && !closing?.leaves(this.#held);
  }

  /// Registra il testo che le superfici tengono ancora per sé, prima di ogni
  /// passo che legge o sostituisce il buffer: un cambio esterno trova il buffer
  /// sporco e diventa un conflitto. Una superficie che fallisce non ferma le altre.
  settlePending(): void {
    void this.#commitHeld();
  }

  /// `settlePending`, con la promessa delle registrazioni che passano da un
  /// passo asincrono (la cella di un foglio), o `null` se non ce ne sono. Chi può
  /// aspettare (salvare, leggere il disco, chiudere) la aspetta: un testo
  /// confermato dopo la chiusura non avrebbe più una sessione in cui entrare.
  /// `keepOpen`: chi scrive va avanti, e la cella resta aperta.
  settled(keepOpen = false): Promise<void> | null {
    return this.#commitHeld(keepOpen);
  }

  /// Quando il testo tenuto e le scritture in viaggio sono arrivati, o sono
  /// stati rifiutati.
  async landed(): Promise<void> {
    await this.#held.commitAndLand();
  }

  #commitHeld(keepOpen = false): Promise<void> | null {
    return this.#isOpen() ? this.#held.commit(keepOpen) : null;
  }

  /// Registra il testo tenuto e dice la ragione se qualcosa è rimasto fuori.
  /// Il testo che la chiusura lascia va prima in bozza, se una superficie sa dirlo.
  async recordHeld(ms?: number, closing?: Closing): Promise<string | null> {
    if (!this.#isOpen()) return null;
    const reason = await this.#held.record({ text: () => this.#state.text, accepted: () => this.#acceptedChanges }, ms, closing);
    if (closing?.leaves(this.#held) && this.#held.holders().length === 1) {
      await inTime(this.#writeDraft(this.#id), LEAVE_WAIT_MS).catch(() => {});
      if (this.#bufferProtected()) closing.drafted.set(this.#held, this.#id);
    }
    return reason;
  }

  /// Se la pagina sparisse adesso, si perderebbe testo? Quando sì, la bozza
  /// parte subito, senza aspettare la cadenza e senza chiudere ciò che si sta
  /// scrivendo: chi chiama non può aspettarla (`beforeunload`).
  protectNow(): boolean {
    if (this.#bufferProtected()) return this.writesInFlight();
    this.#clearDraftTimer();
    void this.#writeDraft(this.#id);
    return true;
  }

  /**
   * `base === null` è una bozza di cui non si sa da quale versione del file sia
   * partita, mentre il file c'è: nessuna base la rende sicura da scrivere. Il
   * buffer rientra allora in conflitto, cioè fermo finché l'utente non sceglie
   * fra il suo testo e il disco — «Mantieni il mio» è l'unica via che detta.
   */
  restoreDraft(text: string, base: WriteBase | null): void {
    if (!this.#isOpen()) return;
    this.settlePending();
    this.#activityGeneration++;
    this.#externalGeneration++;
    this.#draftGeneration++;
    this.#clearSaveTimer();
    this.#clearDraftTimer();
    this.#state.text = text;
    this.#state.base = base === null ? { kind: "dictated" } : copyBase(base);
    this.#state.dirty = true;
    this.#state.result = base === null ? "conflitto" : "ok";
    this.#chosenOver = null;
    this.#existed = base === null;
    // Il testo viene da una bozza che l'host ha ancora.
    this.#storedDraft = text;
    this.#state.echoes = 0;
    this.#emit({ kind: "changed", id: this.#id });
    this.#surfaces.fanOut({ kind: "text", text });
  }

  /**
   * Consume an external event before applying the clean/dirty policy.
   *
   * `expected`: l'evento è la scrittura che un comando lanciato da qui aveva
   * annunciato (un gesto della barra di una Base). A buffer pulito si
   * ricarica in silenzio: non è un cambio «da fuori». A buffer sporco vale la
   * regola di sempre, perché il testo non salvato va protetto comunque.
   */
  async handleExternalChange(source: Origin, expected = false): Promise<ExternalChangeResult> {
    // L'eco di una nostra scrittura non legge né sostituisce il buffer: sul
    // disco c'è ciò che abbiamo scritto. Il testo che una superficie tiene
    // ancora per sé (la cella di un foglio in cui si sta scrivendo) resta
    // suo: confermarlo qui chiuderebbe la cella a metà parola a ogni
    // salvataggio automatico, e i tasti dopo andrebbero fuori dal foglio
    // (IMP-310, IMP-414). Senza testo tenuto, l'eco segue la via di sempre.
    if (!expected && this.#held.any && consumeOwnEcho(this.#state, source)) {
      return { kind: "echo" };
    }
    const held = this.settled(true);
    if (held) await held;
    const generation = ++this.#externalGeneration;
    if (expected && !this.#state.dirty) {
      const reload = await this.#reloadFromDisk(generation);
      return reload.kind === "reloaded" ? { ...reload, quiet: true } : reload;
    }
    const underChange = consumeUnderChange(this.#state, source);
    if (underChange === "eco") return { kind: "echo" };
    if (underChange === "altra_app" || underChange === "riscrittura") {
      return { kind: "warning", cause: underChange };
    }
    const reload = await this.#reloadFromDisk(generation);
    // Durante la lettura una superficie ha cominciato a tenere testo: entra, e si decide di nuovo.
    return reload.kind === "stale" && this.#held.any && this.#externalGeneration === generation
      ? this.handleExternalChange(source, expected) : reload;
  }

  /** Reread a clean document during event reconciliation. */
  async reloadIfClean(): Promise<ReloadResult> {
    if (!this.#isOpen()) return { kind: "missing" };
    const held = this.settled(true);
    if (held) await held;
    if (this.#state.dirty) return { kind: "dirty" };
    return this.#reloadFromDisk(++this.#externalGeneration);
  }
  /**
   * Reread a document after an explicit command invalidated the buffer.
   *
   * Il buffer si scarta solo quando il disco è stato letto: una lettura fallita
   * lascia testo, stato sporco ed esito com'erano, invece di spacciare per
   * salvato un testo che il disco non contiene più. Nel frattempo niente parte
   * da solo: i timer si fermano subito e si riarmano se la lettura manca.
   *
   * Un buffer sporco va prima in bozza: è la copia che il recupero ritrova
   * dopo che il disco lo ha sostituito. Se la bozza non si scrive la ricarica
   * non parte, e dà `unavailable` con testo e stato com'erano (#237 R02).
   */
  async forceReload(): Promise<ReloadResult> {
    if (!this.#isOpen()) return { kind: "missing" };
    const held = this.settled();
    if (held) await held;
    if (this.#state.dirty && !(await this.flushDraft())) {
      // `flushDraft` ha fermato la cadenza della bozza: si riarma, così il
      // buffer torna protetto appena il disco lo permette.
      if (this.#isOpen() && this.#state.dirty) this.scheduleDraft();
      return this.#isOpen() ? { kind: "unavailable" } : { kind: "missing" };
    }
    if (!this.#isOpen()) return { kind: "missing" };
    this.#activityGeneration++;
    const generation = ++this.#externalGeneration;
    this.#clearSaveTimer();
    this.#clearDraftTimer();
    const reload = await this.#reloadFromDisk(generation, () => {
      this.#draftGeneration++;
      this.#state.dirty = false;
      this.#state.result = "ok";
      this.#state.echoes = 0;
      this.#emit({ kind: "changed", id: this.#id });
      return true;
    });
    if (reload.kind === "unavailable" && this.#state.dirty) {
      this.scheduleSave();
      this.scheduleDraft();
    }
    return reload;
  }

  /**
   * «Usa disco» scarta il buffer e la bozza soltanto dopo che il disco è stato
   * letto: se la lettura manca, il conflitto resta aperto con il testo
   * dell'utente e la sua bozza, e la scelta si può ripetere.
   *
   * Con `keep` il testo dell'utente va prima in salvo: se la conservazione
   * fallisce non si scarta niente, e lo scarto vale solo per il testo
   * conservato — un tasto premuto nel frattempo rende la lettura superata e
   * lascia il conflitto aperto. Un documento a giornale (la griglia,
   * `grid_journal`) non ha un testo da conservare: lì `keep` non si chiama.
   *
   * Lo scarto vale per il testo della scelta e per la bozza insieme: se la
   * bozza non si toglie il buffer resta (`draft-failed`), e un tasto premuto
   * mentre si toglie lascia il conflitto aperto con una bozza nuova.
   */
  async resolveConflict(choice: ConflictChoice, keep?: KeepDiscarded): Promise<ConflictResolutionResult> {
    const held = this.settled();
    if (held) await held;
    if (!this.#isOpen() || this.#state.result !== "conflitto") return { kind: "none" };
    if (choice === "mine") {
      this.#keptInConflict = undefined;
      await this.saveKeepingMine();
      return { kind: "kept" };
    }
    let kept: string | undefined;
    if (keep && !this.#hooks.journal()) {
      kept = this.#state.text;
      // Lo stesso testo già in salvo da un «Usa disco» la cui rilettura è
      // mancata: una seconda versione uguale non serve a nessuno.
      if (this.#keptInConflict !== kept) {
        try {
          await keep(kept);
        } catch (error) {
          return { kind: "keep-failed", error };
        }
        this.#keptInConflict = kept;
      }
      if (!this.#isOpen() || this.#state.result !== "conflitto") return { kind: "none" };
    }
    const saved = kept !== undefined;
    const id = this.#id;
    const generation = ++this.#externalGeneration;
    // Si scarta soltanto il testo della scelta: quello messo in salvo, o
    // quello che c'era quando la lettura è partita.
    const chosen = kept ?? this.#state.text;
    const marks = this.#held.marks();
    const valid = (): boolean =>
      this.#isOpen() &&
      this.#id === id &&
      this.#externalGeneration === generation &&
      this.#state.result === "conflitto" &&
      this.#state.text === chosen &&
      this.#held.unchangedSince(marks);
    let source: DocumentSource;
    try {
      source = await this.#api.readDocument(id);
    } catch {
      return { kind: "discarded", reload: valid() ? { kind: "unavailable" } : { kind: "stale" }, kept: saved };
    }
    if (!valid()) return { kind: "discarded", reload: { kind: "stale" }, kept: saved };
    // La scelta dura (IMP-1801): la bozza si toglie **prima** di scartare il
    // buffer, come una scrittura autorevole. Da qui nessuna bozza del testo
    // scelto parte più, o seguirebbe lo scarto e riporterebbe il conflitto.
    this.#draftGeneration++;
    this.#clearDraftTimer();
    try {
      await this.#dropDraftOrThrow(id);
    } catch (error) {
      // Niente si scarta: buffer e bozza restano coerenti, e la riapertura
      // non ripropone un conflitto che a schermo sembrava risolto.
      if (this.#isOpen() && this.#state.dirty) this.scheduleDraft();
      return { kind: "draft-failed", error, kept: saved };
    }
    if (!valid()) {
      // Un tasto, o un altro cambio, mentre la bozza si toglieva: il testo
      // di adesso non ha più una bozza, e la riprende subito.
      if (this.#isOpen() && this.#state.dirty) {
        this.#draftGeneration++;
        this.scheduleDraft();
      }
      return { kind: "discarded", reload: { kind: "stale" }, kept: saved };
    }
    this.discardChanges();
    const changed = this.#applyCleanReload(source.text, source.revision);
    this.#keptInConflict = undefined;
    return { kind: "discarded", reload: { kind: "reloaded", text: this.#state.text, changed }, kept: saved };
  }

  /**
   * Legge il disco e lo applica come testo pulito. Senza `discard` la rilettura
   * vale solo per un buffer pulito; con `discard` il chiamante scarta il buffer
   * **dopo** la lettura riuscita e soltanto se è ancora valida, e un `false`
   * rende la lettura superata.
   */
  #reloadFromDisk(generation: number, discard?: () => boolean): Promise<DiskReloadResult> {
    const id = this.#id;
    const marks = this.#held.marks();
    const current = (): boolean =>
      this.#isOpen() &&
      this.#id === id &&
      this.#externalGeneration === generation &&
      (discard !== undefined || (!this.#state.dirty && this.#held.unchangedSince(marks)));
    return this.#api.readDocument(id).then(
      (source) => {
        if (!current() || (discard !== undefined && !discard())) {
          return { kind: "stale" as const };
        }
        const changed = this.#applyCleanReload(source.text, source.revision);
        return { kind: "reloaded" as const, text: this.#state.text, changed };
      },
      () => (current() ? { kind: "unavailable" as const } : { kind: "stale" as const }),
    );
  }

  #applyCleanReload(text: string, revision: string): boolean {
    if (!this.#isOpen() || this.#state.dirty) return false;
    const before = this.#state.base;
    // Il giornale pulito è sempre vuoto: che il file sia cambiato lo dice la
    // revisione, e la griglia deve riaprirsi sui byte nuovi.
    const moved = this.#hooks.journal() && (before.kind !== "descends_from" || before.value !== revision);
    const changed = this.#state.text !== text || moved;
    const resultChanged = this.#state.result !== "ok";
    this.#state.base = { kind: "descends_from", value: revision };
    this.#state.result = "ok";
    if (changed) this.#state.text = text;
    if (changed) this.#draftGeneration++;
    if (changed || resultChanged) this.#emit({ kind: "changed", id: this.#id });
    // Ricarica pulita, conflitto scartato, comando esplicito: il testo è
    // stato **sostituito** dall'autorità, e tutte le superfici lo ricevono —
    // una volta, e per intero: non c'è una sorgente da escludere.
    if (changed) this.#surfaces.fanOut({ kind: "text", text });
    return changed;
  }

  discardChanges(): void {
    if (!this.#isOpen()) return;
    this.settlePending();
    this.#activityGeneration++;
    this.#externalGeneration++;
    this.#draftGeneration++;
    this.#clearDraftTimer();
    this.#state.dirty = false;
    this.#state.result = "ok";
    this.#state.echoes = 0;
    this.#emit({ kind: "changed", id: this.#id });
  }
  scheduleSave(): void {
    if (!this.#isOpen() || this.#state.suspended || this.#state.pendingDeletion) return;
    if (this.#state.result === "conflitto") return;
    this.#clearSaveTimer();
    const id = this.#id;
    this.#saveTimer = globalThis.setTimeout(() => {
      this.#saveTimer = undefined;
      void this.#saveNow(id);
    }, SAVE_MS);
  }

  /**
   * Una cadenza, non un rinvio: un timer già armato resta com'è, così chi
   * scrive senza fermarsi ha una bozza al secondo invece di nessuna.
   */
  scheduleDraft(): void {
    if (!this.#isOpen() || this.#state.suspended || this.#state.pendingDeletion) return;
    if (this.#draftTimer !== undefined) return;
    const id = this.#id;
    this.#draftTimer = globalThis.setTimeout(() => {
      this.#draftTimer = undefined;
      void this.#writeDraft(id);
    }, DRAFT_MS);
  }

  async flush(closing?: Closing): Promise<boolean> {
    const left = closing?.leaves(this.#held) ?? false;
    if (left && closing!.drafted.has(this.#held) && this.#drafted(true)) return false;
    closing?.drafted.delete(this.#held);
    const held = this.#isOpen() && !left ? this.#held.commitAndLand(!closing) : null;
    if (held) await held;
    if (!this.#isOpen() || !this.#state.dirty) return false;
    this.#clearSaveTimer();
    const id = this.#id;
    await this.#saveNow(id);
    return this.#state.dirty;
  }

  /**
   * Scrive la bozza del buffer di adesso e dice se il buffer è al sicuro: la
   * chiusura della finestra decide su questo esito, non sulla notifica.
   */
  async flushDraft(closing?: Closing): Promise<boolean> {
    const left = closing?.leaves(this.#held) ?? false;
    const held = left ? null : this.settled();
    if (held) await held;
    this.#clearDraftTimer();
    await this.#writeDraft(this.#id);
    return this.#bufferProtected() || (left && this.#drafted(false));
  }

  /**
   * Il buffer ha una copia persistente: è pulito, oppure una bozza del testo
   * di adesso è stata scritta. Una sessione chiusa non ha più un buffer da
   * proteggere.
   */
  #bufferProtected(): boolean {
    if (!this.#isOpen() || (!this.#state.dirty && !this.#held.any)) return true;
    return this.#drafted(true);
  }

  /// La bozza del buffer di adesso è scritta; `whole`, con tutto il testo tenuto.
  #drafted(whole: boolean): boolean {
    const outcome = this.#draftOutcome;
    return outcome?.generation === this.#draftGeneration && outcome.succeeded && (outcome.whole || !whole);
  }

  cancelDraftTimer(): void {
    this.#clearDraftTimer();
  }

  isDeletionPending(): boolean {
    return this.#isOpen() && this.#state.pendingDeletion;
  }

  beginDeletion(): boolean {
    if (!this.#isOpen() || this.#state.pendingDeletion) return false;
    this.settlePending();
    this.#activityGeneration++;
    this.#state.pendingDeletion = true;
    this.#state.suspended = true;
    this.#clearSaveTimer();
    this.#clearDraftTimer();
    this.#emit({ kind: "deletion-changed", id: this.#id, pending: true });
    return true;
  }

  cancelDeletion(): void {
    if (!this.#isOpen() || !this.#state.pendingDeletion) return;
    this.#activityGeneration++;
    this.#state.pendingDeletion = false;
    this.#state.suspended = false;
    if (this.#state.dirty) {
      this.scheduleSave();
      this.scheduleDraft();
    }
    this.#emit({ kind: "deletion-changed", id: this.#id, pending: false });
  }

  suspend(): boolean {
    if (!this.#isOpen()) return false;
    this.settlePending();
    this.#activityGeneration++;
    this.#state.suspended = true;
    const dirty = this.#state.dirty;
    this.#clearSaveTimer();
    this.#clearDraftTimer();
    return dirty;
  }
  resume(): void {
    if (!this.#isOpen() || !this.#state.suspended || this.#state.pendingDeletion) return;
    this.#activityGeneration++;
    this.#state.suspended = false;
    if (!this.#state.dirty) return;
    this.scheduleSave();
    this.scheduleDraft();
  }

  async discardDraft(): Promise<void> {
    if (!this.#isOpen()) return;
    if (!this.#state.pendingDeletion) this.#state.suspended = false;
    this.#clearDraftTimer();
    await this.#dropDraft(this.#id);
  }

  /**
   * Close before running a destructive command, then discard its draft in the
   * same per-session queue. A failed command reopens the exact old session —
   * con le sue superfici: la chiusura qui è provvisoria, e staccarle sarebbe
   * un licenziamento che al ritorno non si ritira.
   */
  async delete(run: (id: string) => Promise<void>): Promise<boolean> {
    if (!this.#isOpen()) return false;
    this.settlePending();
    if (!this.#state.pendingDeletion) {
      if (!this.beginDeletion()) return false;
    }
    if (!this.#closeState(true)) return false;
    const closeActivity = this.#activityGeneration;
    const id = this.#id;
    this.#deleting = true;
    try {
      await this.#queue.enqueue(() => run(id));
      await this.#dropDraft(id);
    } catch (error) {
      if (
        this.#state.lifecycle === "closed" &&
        this.#activityGeneration === closeActivity
      ) {
        this.#reopen();
      }
      throw error;
    } finally {
      this.#deleting = false;
    }
    this.#surfaces.close();
    return true;
  }

  /**
   * La bozza di una sessione già chiusa da una rimozione arrivata da fuori: il
   * testo resta per il recupero. Passa dalla coda delle bozze, dietro quelle
   * già partite, così una bozza più vecchia ancora in volo non le arriva sopra.
   */
  saveDraftAfterClose(text: string, base: string | null): Promise<void> {
    const id = this.#id;
    this.#left = true;
    this.#clearDraftTimer();
    return this.#draftQueue.enqueue(() => this.#api.saveDraft(id, text, base));
  }

  /** Drop a draft after an external deletion already closed this session. */
  discardDraftAfterClose(): Promise<void> {
    this.#left = true;
    this.#clearDraftTimer();
    return this.#dropDraft(this.#id);
  }

  async saveKeepingMine(): Promise<void> {
    const held = this.settled();
    if (held) await held;
    if (!this.#isOpen() || this.#state.result !== "conflitto") return;
    this.#activityGeneration++;
    this.#clearSaveTimer();
    this.#draftGeneration++;
    this.#chosenOver = this.draftBase();
    this.#existed = true;
    this.#chosenFile = null;
    this.#state.base = { kind: "dictated" };
    this.#state.result = "in_corso";
    this.#emit({ kind: "changed", id: this.#id });
    await this.#saveNow(this.#id);
  }
  rename(id: string): void {
    if (!this.#isOpen() || id === this.#id) return;
    this.settlePending();
    this.#activityGeneration++;
    this.#externalGeneration++;
    this.#draftGeneration++;
    this.#clearSaveTimer();
    this.#clearDraftTimer();
    this.#id = id;
    if (!this.#state.pendingDeletion) this.#state.suspended = false;
    if (this.#state.dirty) {
      this.scheduleSave();
      this.scheduleDraft();
    }
    this.#surfaces.renamed(id);
  }

  close(force = false): boolean {
    if (!this.#isOpen()) return false;
    if (!force && this.#state.pendingDeletion) return false;
    this.settlePending();
    if (!this.#closeState(force)) return false;
    // La chiusura è definitiva: nessuna superficie deve restare sottoscritta
    // a una sessione che non esiste più.
    this.#surfaces.close();
    return true;
  }

  #closeState(force = false): boolean {
    if (!force && this.#state.pendingDeletion) return false;
    this.#activityGeneration++;
    this.#externalGeneration++;
    this.#draftGeneration++;
    this.#clearSaveTimer();
    this.#clearDraftTimer();
    this.#state.suspended = false;
    this.#state.pendingDeletion = false;
    this.#state.lifecycle = "closed";
    return true;
  }

  #reopen(): void {
    if (this.#state.lifecycle !== "closed") return;
    this.#activityGeneration++;
    this.#externalGeneration++;
    this.#draftGeneration++;
    this.#state.lifecycle = "open";
    this.#state.suspended = false;
    this.#state.pendingDeletion = false;
    if (this.#state.dirty) {
      this.scheduleSave();
      this.scheduleDraft();
    }
    this.#emit({ kind: "deletion-changed", id: this.#id, pending: false });
  }
  #isOpen(): boolean {
    return this.#state.lifecycle === "open";
  }

  /**
   * Gli eventi raccontano fatti già accaduti e non si aspettano: chi salva non
   * resta in coda dietro al ridisegno della shell. Un ascoltatore asincrono che
   * fallisce non disfa il fatto, ma non sparisce nemmeno come rifiuto orfano.
   */
  #emit(event: DocumentSessionEvent): void {
    const pending = this.#hooks.emit(event);
    if (!pending) return;
    pending.catch((error: unknown) => {
      console.error(`Fub: ascoltatore della sessione fallito su «${event.kind}»`, error);
    });
  }

  #clearSaveTimer(): void {
    if (this.#saveTimer === undefined) return;
    globalThis.clearTimeout(this.#saveTimer);
    this.#saveTimer = undefined;
  }

  #clearDraftTimer(): void {
    if (this.#draftTimer === undefined) return;
    globalThis.clearTimeout(this.#draftTimer);
    this.#draftTimer = undefined;
  }

  async #saveNow(id: string): Promise<void> {
    if (this.#isOpen() && !this.#state.pendingDeletion) await this.#queue.enqueue(() => this.#writeBuffer(id));
  }

  async #writeBuffer(id: string): Promise<void> {
    // Un conflitto aspetta una decisione (`saveKeepingMine` o lo scarto): né
    // l'autosave né un flush lo riprovano per conto loro.
    if (
      !this.#isOpen() ||
      this.#state.suspended ||
      this.#state.pendingDeletion ||
      this.#id !== id ||
      !this.#state.dirty ||
      this.#state.result === "conflitto"
    ) return;
    const text = this.#state.text;
    const base = copyBase(this.#state.base);
    this.#state.result = "in_corso";
    this.#emit({ kind: "changed", id });

    let done = (): void => {};
    this.#writing = new Promise<void>((resolve) => { done = resolve; });
    // Un giornale non è il testo del file: la sua impronta non direbbe niente.
    const saving = this.#hooks.journal() ? null : inFlightWrite(text);
    this.#inFlight = saving;
    try {
      const before = saving === null ? null : this.#draftBeforeWrite(id, saving);
      if (before && base.kind === "dictated" && this.#existed) this.#chosenFile ??= chosenFile(this.#api, id);
      if (before) await before;
      // Nell'attesa una rinomina o una cancellazione l'ha fermata: `id` non è
      // più il suo file. Chiusa invece scrive, col nome di adesso: è l'ultimo testo.
      if (before && !this.#isOpen()) await this.#writeClosed();
      else if (this.#state.suspended || this.#id !== id) {
        if (this.#state.result === "in_corso") this.#state.result = "ok";
        this.#emit({ kind: "changed", id: this.#id });
      } else await this.#writeText(id, text, base);
    } finally {
      if (this.#inFlight === saving) this.#inFlight = null;
      this.#writing = null;
      done();
    }
  }

  /// L'ultimo testo di una sessione chiusa con una scrittura in corso: nel file, o in bozza.
  async #writeClosed(): Promise<void> {
    if (this.#left) return;
    try {
      const base = await baseAfterClose(this.#api, this.#id, this.#state.base, this.#existed ? this.#chosenFile : null);
      if (this.#hooks.replaced()) throw notLeft();
      if (this.#left) return;
      await this.#api.writeDocument(this.#id, this.#state.text, base);
    } catch (error) {
      return this.#leaveInDraft(error);
    }
    if (!this.#hooks.replaced()) await this.#dropDraft(this.#id);
  }

  /// Il testo di una sessione chiusa che non è andato nel file. Se il documento
  /// è già di un'altra sessione la bozza è sua, e resta da dirlo.
  #leaveInDraft(error: unknown): Promise<void> {
    return this.#draftQueue.enqueue(async () => {
      if (this.#left) return;
      if (this.#hooks.replaced()) throw notLeft();
      await this.#api.saveDraft(this.#id, this.#state.text, this.draftBase()).catch(() => { throw error; });
    }).catch((reason: unknown) => this.#emit({ kind: "save-failed", id: this.#id, error: reason, outcome: "fallito", left: true }));
  }

  /// Una sessione di prima ha finito, e la sua bozza può essere arrivata sopra a questa.
  redraft(): void {
    this.#draftGeneration++;
    void this.#writeDraft(this.#id);
  }

  /// La bozza `text` è arrivata col nome `id`, che una rinomina ha intanto
  /// cambiato: passa al nome di adesso, o quello di prima rinascerebbe.
  async #draftMoved(id: string, text: string): Promise<void> {
    if (this.#state.dirty && !this.#left && !this.#hooks.replaced()) await this.#api.saveDraft(this.#id, text, this.draftBase());
    if (!this.#hooks.taken(id)) await this.#api.discardDraft(id);
  }

  /// La revisione che una bozza di adesso dichiara, anche dopo «Mantieni il mio
  /// testo»: senza, un file sparito sembrerebbe una nota mai nata, e si rifarebbe da sé.
  draftBase(): string | null {
    if (this.#state.base.kind === "descends_from") return this.#state.base.value;
    return this.#chosenOver ?? (this.#existed ? textRevision(this.#state.text) : null);
  }

  /**
   * Prima di scrivere il file, la bozza che c'è si porta al testo che sta per
   * andare sul disco (IMP-1801). Una bozza più vecchia di quel testo, se l'app
   * si chiude dopo che il file è scritto ma prima che la bozza si tolga,
   * discende dalla revisione di prima: alla riapertura sembrerebbe in conflitto
   * col salvataggio dell'utente stesso. Con il testo di adesso e `saving`,
   * invece, al recupero è uguale al file (e si toglie), o discende da lui.
   *
   * Solo se una bozza c'è e ha un altro testo: senza bozza non c'è niente che
   * possa tornare. Il testo è quello della bozza dopo che le altre superfici
   * hanno registrato il loro (come in `#writeDraft`), mai quello del
   * salvataggio, più vecchio. Una bozza che non si scrive non ferma il salvataggio.
   */
  #draftBeforeWrite(id: string, saving: InFlightWrite): Promise<void> | null {
    // Né bozza scritta né in partenza: si scrive subito, senza coda né microtask.
    if (this.#storedDraft === null && this.#draftWork === undefined) return null;
    return this.#draftQueue.enqueue(async () => {
      if (this.#held.holders().length > 1) await this.settled();
      if (!this.#isOpen() || this.#id !== id || this.#storedDraft === null) return;
      const draft = this.#draftText() ?? this.#state.text;
      if (draft === this.#storedDraft) return;
      try {
        await this.#api.saveDraft(id, draft, this.draftBase(), saving.revision());
        if (this.#id !== id) await this.#draftMoved(id, draft);
        this.#storedDraft = draft;
      } catch {
        // Resta la bozza di prima: protegge ancora il testo, nel peggiore dei
        // casi come un conflitto da decidere.
      }
    });
  }

  /// La scrittura di `text` su `base`, e il suo esito nella sessione.
  async #writeText(id: string, text: string, base: WriteBase): Promise<void> {
    let produced: string;
    try {
      produced = await writeCountingEcho(this.#state, () => this.#api.writeDocument(id, text, base));
    } catch (error) {
      // La scrittura non è andata a segno: le bozze di adesso non discendono
      // dal testo che portava.
      this.#inFlight = null;
      if (!this.#isOpen() && !this.#deleting) return this.#leaveInDraft(error);
      if (!this.#isOpen() || this.#id !== id) return;
      const outcome = failureOutcome(error);
      this.#state.result = outcome;
      this.#clearDraftTimer();
      void this.#writeDraft(this.#id);
      this.#emit({ kind: "save-failed", id: this.#id, error, outcome });
      return;
    }

    // Il file è sul disco: le bozze di adesso discendono da `produced`.
    this.#inFlight = null;
    if (!this.#isOpen() && !this.#deleting && !this.#hooks.journal() && this.#state.text !== text) {
      this.#state.base = { kind: "descends_from", value: produced };
      return this.#writeClosed();
    }
    if (!this.#isOpen() || this.#id !== id) return;
    const changed = this.#state.text !== text;
    this.#state.result = "ok";
    this.#state.base = { kind: "descends_from", value: produced };
    this.#chosenOver = null;
    this.#existed = false;
    if (this.#hooks.journal()) {
      this.#journalSaved(text, changed);
      return;
    }
    if (changed) {
      // Il testo sporco di adesso discende dalla revisione appena scritta. La
      // bozza scritta durante il salvataggio è quella giusta (non si toglie),
      // ma porta la base vecchia: la prossima della cadenza la riscrive sulla
      // nuova.
      this.#draftGeneration++;
      this.scheduleDraft();
    } else {
      this.#state.dirty = false;
      this.#afterCleanSave();
    }
    this.#emit({ kind: "saved", id: this.#id });
  }

  /**
   * Il buffer è sul disco. La bozza se ne va, a meno che una superficie tenga
   * ancora testo: allora resta, e la prossima si scrive sulla base nuova.
   */
  #afterCleanSave(): void {
    if (!this.#held.any) {
      void this.#dropDraft(this.#id);
      return;
    }
    this.#draftGeneration++;
    this.scheduleDraft();
  }

  /// Il giornale `written` è nei byte di `#state.base`: il testo pulito è
  /// vuoto, e ciò che è cambiato durante il salvataggio si riporta sui byte
  /// nuovi. Le superfici ricevono il testo per intero, perché la griglia si
  /// riapre su quei byte.
  #journalSaved(written: string, changed: boolean): void {
    const next = changed ? journalLeft(this.#state.text, written) : "";
    this.#draftGeneration++;
    this.#state.text = next;
    if (next === "") {
      this.#state.dirty = false;
      this.#afterCleanSave();
    } else {
      this.scheduleDraft();
    }
    this.#emit({ kind: "saved", id: this.#id });
    this.#surfaces.fanOut({ kind: "text", text: next });
  }

  #writeDraft(id: string): Promise<void> {
    if (
      !this.#isOpen() ||
      this.#state.suspended ||
      this.#state.pendingDeletion ||
      this.#id !== id ||
      (!this.#state.dirty && !this.#held.any)
    ) {
      return Promise.resolve();
    }
    // Più superfici col loro testo: si registra tutto prima, e la bozza è il buffer.
    if (this.#held.holders().length > 1) this.settlePending();
    const generation = this.#draftGeneration;
    const pending = this.#draftWork;
    if (pending?.id === id && pending.generation === generation) return pending.promise;
    if (this.#draftOutcome?.generation === generation && this.#draftOutcome.succeeded) {
      return Promise.resolve();
    }

    // La coda delle bozze, non quella del file: la bozza non aspetta una
    // scrittura in volo, e porta la base che quella scrittura conosce ancora.
    const promise = this.#draftQueue.enqueue(async () => {
      if (
        !this.#isOpen() ||
        this.#state.suspended ||
        this.#state.pendingDeletion ||
        this.#id !== id ||
        this.#draftGeneration !== generation
      ) {
        return;
      }
      const text = this.#draftText();
      const whole = this.#held.inDraft;
      if (text === null || this.#draftGeneration !== generation) {
        // Niente da proteggere oltre al file: il buffer è pulito e il testo
        // tenuto non è entrato. Il prossimo avviso riarma la bozza.
        if (text === null && this.#draftGeneration === generation) {
          this.#draftOutcome = { generation, succeeded: true, whole };
        }
        return;
      }
      const base = this.draftBase();
      const inFlight = this.#inFlight;
      try {
        const saving = inFlight === null ? null : inFlight.revision();
        await (saving === null
          ? this.#api.saveDraft(id, text, base)
          : this.#api.saveDraft(id, text, base, saving));
        if (this.#id !== id) await this.#draftMoved(id, text);
        this.#storedDraft = text;
        if (
          !this.#isOpen() ||
          this.#id !== id ||
          this.#draftGeneration !== generation
        ) {
          return;
        }
        this.#draftOutcome = { generation, succeeded: true, whole };
        this.#hooks.draftSucceeded(id);
      } catch {
        if (
          !this.#isOpen() ||
          this.#id !== id ||
          this.#draftGeneration !== generation
        ) {
          return;
        }
        this.#draftOutcome = { generation, succeeded: false, whole };
        this.#hooks.draftFailed(id);
      }
    });
    const work: DraftWork = { id, generation, promise };
    this.#draftWork = work;
    void promise.then(
      () => {
        if (this.#draftWork === work) this.#draftWork = undefined;
      },
      () => {
        if (this.#draftWork === work) this.#draftWork = undefined;
      },
    );
    return promise;
  }

  /**
   * Il testo della bozza: quello che una superficie tiene ancora, dentro il
   * documento intero, se ce n'è una sola; altrimenti il buffer (più schede in
   * sospeso si registrano prima che la bozza parta, e lei le trova insieme nel
   * buffer). `null` se non c'è niente da scrivere adesso.
   */
  #draftText(): string | null {
    const held = this.#held.draft();
    if (held !== null) return held;
    if (this.#held.holders().length > 1) {
      // Arrivate dopo la partenza: si registrano, e la modifica riarma la bozza.
      this.settlePending();
      return null;
    }
    return this.#state.dirty ? this.#state.text : null;
  }

  /// Lo scarto passa dalla coda delle bozze: arriva all'host dopo ogni bozza
  /// partita prima, e una bozza partita dopo (testo nuovo) resta.
  #dropDraft(id: string): Promise<void> {
    return this.#dropDraftOrThrow(id).catch(() => {
      // A draft is a safety net; its cleanup is deliberately best effort.
    });
  }

  /// Lo scarto come scrittura autorevole: chi lo chiede sa se la bozza se n'è
  /// andata davvero («Usa disco» non scarta il buffer se la bozza resta).
  #dropDraftOrThrow(id: string): Promise<void> {
    if (this.#id !== id) return Promise.resolve();
    return this.#draftQueue.enqueue(async () => {
      if (this.#id !== id) return;
      await this.#api.discardDraft(id);
      if (this.#id === id) this.#storedDraft = null;
    });
  }
}

/** The sole collection and construction path for document sessions. */
export class DocumentSessionCollection implements DraftBufferStore {
  readonly #api: DocumentSessionApi;
  readonly #sessions = new Map<string, DocumentSession>();
  readonly #surfaceDescriptors = new WeakMap<DocumentSession, DocumentSurfaceDescriptor>();
  /// Le sessioni di un file che il disco ha detto **senza formato**: si
  /// salvano a byte. Solo una lettura riuscita ce le mette — il ripiego di
  /// `readForSurface` non sa che file sia, e non indovina.
  readonly #formatless = new WeakSet<DocumentSession>();
  /// Le sessioni il cui testo è un giornale di celle (`text_kind`
  /// `grid_journal`), anche loro soltanto da una lettura riuscita.
  readonly #journals = new WeakSet<DocumentSession>();
  /// Le sessioni che una lettura riuscita ha descritto (`#describe`). Una
  /// sessione nata da una bozza non c'è finché non si legge che file è, e il
  /// suo primo salvataggio lo chiede prima di scrivere (#514).
  readonly #described = new WeakSet<DocumentSession>();
  /// Le sorgenti che `withoutSuperseded` ha appena letto delle bozze che
  /// restano, con il vault in cui le ha lette: `rejoin` le usa per descrivere
  /// le sessioni che nascono dalle bozze senza rileggere il file, e le toglie.
  readonly #draftSources = new Map<string, { readonly vault: string | null; readonly source: DocumentSource }>();
  readonly #listeners = new Set<SessionListener>();
  readonly #identityVersions = new Map<string, number>();
  readonly #expectedWrites = new ExpectedWrites();
  readonly #renaming = new Set<string>();
  readonly #deletions = new Map<string, Promise<DeletionResult>>();
  /// Aliases for an owner whose confirmation survives a rename. The pending
  /// bit itself remains owned by `DocumentSession`; this index only lets the
  /// original path resolve that same owner until cancellation/failure/success.
  readonly #pendingDeletionOwners = new Map<string, DocumentSession>();
  /// I nomi di prima, che una superficie usa fino all'evento e nessun altro ha ripreso.
  readonly #formerNames = new Map<string, WeakRef<DocumentSession>>();
  /// Counts deletion attempts so a release already waiting on the old owner
  /// can retry after a failed deletion reopens that same owner.
  readonly #deletionVersions = new Map<string, number>();
  readonly #blind = new BlindDrafts((id) => this.isDirty(id) || this.#sessions.get(id)?.hasPending() === true);
  /// A pending open reserves this owner before any flush/read `await`.
  readonly #openIntents = new Map<string, number>();
  /// I prestiti di chi tiene una sessione **già nata** per quello che è, non
  /// per il nome che ha (la finestra di un documento): una rinomina sposta la
  /// sessione sotto un altro id e il prestito la segue, e il nome lasciato
  /// libero non resta prestato a nessuno (`retainSession`).
  readonly #sessionLeases = new WeakMap<DocumentSession, number>();
  /// Le bozze scritte per un file cancellato da fuori con testo non salvato,
  /// per vault e id, col testo che tengono: «Ricrea la nota» le toglie dopo la
  /// riscrittura (`discardRemovedDraft`), aspettando che la loro scrittura sia
  /// finita, e soltanto se tengono il testo ricreato. Una sessione che si
  /// riapre sull'id toglie la voce: da lì la bozza è sua.
  readonly #removedDrafts = new Map<string, { text: string; saving: Promise<void> }>();
  readonly #closedWrites = new ClosedWrites<DocumentSession>();
  /// Il vault in cui è nata ciascuna sessione (FUB-001), `null` se nessun vault
  /// era aperto. Si fissa una volta e non cambia: la sessione scrive lì anche
  /// quando l'host ha già aperto un altro vault.
  readonly #vaults = new WeakMap<DocumentSession, string | null>();
  /// La chiave di apertura di ciascuna sessione, accanto al suo vault: nasce
  /// con la sessione (o con la lettura che la crea), la segue nelle rinomine
  /// e si chiude una volta sola, in `#release`, quando la sessione esce per
  /// sempre.
  readonly #keys = new WeakMap<DocumentSession, string>();
  /// Le sessioni uscite, la cui chiave è già chiusa. Una lettura o una
  /// scrittura con la chiave che finisce dopo la richiude.
  readonly #released = new WeakSet<DocumentSession>();
  readonly #currentVault: () => string | null;
  #packages: PackageCompanion | null = null;

  /// `currentVault` dice qual è il vault della shell adesso. Il default è la
  /// radice aperta; una prova o una shell che ne ha un'altra idea la passa.
  constructor(
    api: DocumentSessionApi = defaultApi,
    currentVault: () => string | null = () => shellState.vaultRoot || null,
  ) {
    this.#api = api;
    this.#currentVault = currentVault;
  }

  /// Il vault della sessione di `id`, o quello corrente se non ce n'è una.
  #vaultFor(id: string): string | null {
    const session = this.#sessions.get(id) ?? this.#pendingDeletionOwners.get(id);
    return session ? (this.#vaults.get(session) ?? null) : this.#currentVault();
  }

  /// Il vault con cui parlare di `id`: quello in cui è nato il suo buffer, o il
  /// corrente se il documento non è aperto. Per chi legge o scrive attorno a un
  /// documento senza passare dalla sessione.
  vaultFor(id: string): string | undefined {
    return this.#vaultFor(id) ?? undefined;
  }

  /// Le sessioni del pacchetto (l'editor nuovo dei documenti) accanto a queste.
  attachPackages(packages: PackageCompanion): void { this.#packages = packages; packages.connect((event) => this.#draftNet(event)); }
  subscribe(listener: SessionListener): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  get(id: string): DocumentSession | undefined {
    return this.#sessions.get(id);
  }

  inspect(id: string): DocumentSessionSnapshot | undefined {
    return this.#sessions.get(id)?.snapshot();
  }

  text(id: string): string | undefined {
    return this.#sessions.get(id)?.text();
  }

  isDirty(id: string): boolean {
    return this.#sessions.get(id)?.dirty === true || this.#packages?.isDirty(id) === true;
  }

  /// La scrittura in volo di `id`, come `DocumentSession.writing`.
  writing(id: string): Promise<void> | null {
    return this.#sessions.get(id)?.writing() ?? null;
  }

  /// Un documento non salvato ha l'ultima bozza fallita: chi si monta dopo l'evento lo rilegge qui.
  isDraftBlind(): boolean {
    return this.#blind.any();
  }
  /** Conservative fallback if a lifecycle flush rejects before reporting failures. */
  dirtyIds(): string[] {
    return [...this.#sessions].filter(([, session]) => session.dirty).map(([id]) => id).concat(this.#packages?.dirtyIds() ?? []);
  }
  isDeletionPending(id: string): boolean {
    const session = this.#sessions.get(id) ?? this.#pendingDeletionOwners.get(id);
    return session?.isDeletionPending() === true || this.#packages?.isDeletionPending(id) === true;
  }

  saveState(id: string): SaveState | null {
    return this.#sessions.get(id)?.saveState() ?? this.#packages?.saveState(id) ?? null;
  }
  /// Il salvataggio di tutto ciò che è aperto: la banda lo legge qui, la testata da `saveState`, una fonte sola (UX-022).
  saveSummary() { return summarizeSaveStates([...this.#sessions.values()].map((each) => each.saveState()).concat(this.#packages?.saveStates() ?? [])); }
  /**
   * Reserve an opening before the panel waits for the shared save queue.
   *
   * The reservation is also kept when no session exists yet: that is the
   * window in which a panel read may still be creating the owner. The returned
   * disposer is idempotent and is called by the opening path on both success
   * and failure.
   */
  retain(id: string): () => void {
    this.#sessions.get(id)?.retain();
    this.#openIntents.set(id, (this.#openIntents.get(id) ?? 0) + 1);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const count = this.#openIntents.get(id) ?? 0;
      if (count <= 1) this.#openIntents.delete(id);
      else this.#openIntents.set(id, count - 1);
    };
  }
  /**
   * Presta la sessione `session` finché il disposer non la rende: `release`
   * la lascia aperta (`active`) sotto qualunque nome abbia adesso. A differenza
   * di `retain(id)`, che prenota un'apertura per nome prima che la sessione
   * esista, questo prestito non resta sul nome di prima dopo una rinomina.
   * Il disposer è idempotente.
   */
  retainSession(session: DocumentSession): () => void {
    session.retain();
    this.#sessionLeases.set(session, (this.#sessionLeases.get(session) ?? 0) + 1);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const count = this.#sessionLeases.get(session) ?? 0;
      if (count <= 1) this.#sessionLeases.delete(session);
      else this.#sessionLeases.set(session, count - 1);
    };
  }
  #leased(session: DocumentSession): boolean {
    return (this.#sessionLeases.get(session) ?? 0) > 0;
  }
  async handleExternalChange(id: string, source: Origin): Promise<ExternalChangeResult> {
    // L'annuncio si consuma anche senza sessione: non resta appeso a zittire
    // il prossimo evento, quando il documento si apre. Un evento fuori lotto
    // con un salvataggio della sessione in volo è l'eco di quel salvataggio:
    // lo consuma l'eco (`consumeUnderChange`), e l'annuncio aspetta il suo.
    const session = this.#sessions.get(id);
    const echo = source.batch === null && (session?.snapshot().echoes ?? 0) > 0;
    const expected = source.actor.kind === "user" && !echo && this.#expectedWrites.consume(id);
    if (!session) return (await this.#packages?.handleExternalChange(id, source)) ?? { kind: "untracked" };
    return session.handleExternalChange(source, expected);
  }

  /// L'annuncio della scrittura di un comando su `id` (`ExpectedWrites`).
  expectWrite(id: string): (graceMs?: number) => void { return this.#expectedWrites.expect(id); }
  async reloadIfClean(id: string): Promise<ReloadResult> {
    return (await this.#sessions.get(id)?.reloadIfClean()) ?? (await this.#packages?.reloadIfClean(id)) ?? { kind: "missing" };
  }

  async read(id: string): Promise<string> {
    const pendingDeletion = this.#deletions.get(id);
    if (pendingDeletion) {
      const outcome = await pendingDeletion;
      if (outcome.kind === "deleted") return failDeletedRead(id);
      return this.read(id);
    }
    const pendingOwner = this.#pendingDeletionOwners.get(id);
    if (pendingOwner?.isDeletionPending()) return pendingOwner.text();
    const existing = this.#sessions.get(id);
    if (existing?.snapshot().lifecycle === "open") {
      existing.retain();
      return existing.text();
    }
    const version = this.#identityVersion(id);
    // Il vault della lettura è quello di quando parte: se mentre aspetta ne
    // viene aperto un altro, il testo è di prima e non deve diventare la
    // sessione di un documento omonimo del vault nuovo.
    const vault = this.#currentVault();
    // La lettura apre già sotto la chiave della sessione che forse nascerà:
    // se non nasce (un'altra sessione si è aperta nel frattempo, una
    // rinomina, un vault o un'identità cambiati, una cancellazione, una
    // lettura fallita) la chiave si chiude subito.
    const open = newOpenKey();
    let adopted = false;
    try {
      const leaving = this.#closedWrites.settled(vault, id);
      if (leaving) await leaving;
      const source = await this.#api.openDocument(id, open, ...vaultArg(vault));
      const current = this.#sessions.get(id);
      if (current?.snapshot().lifecycle === "open") return current.text();
      const renamedPendingOwner = this.#pendingDeletionOwners.get(id);
      if (renamedPendingOwner?.isDeletionPending()) return renamedPendingOwner.text();
      const deletion = this.#deletions.get(id);
      if (deletion) {
        const outcome = await deletion;
        if (outcome.kind === "deleted") return failDeletedRead(id);
        return this.read(id);
      }
      if (this.#renaming.has(id) || this.#identityVersion(id) !== version) return source.text;
      if (this.#currentVault() !== vault) return source.text;
      const session = this.#create(id, source.text, {
        kind: "descends_from",
        value: source.revision,
      }, vault, open);
      adopted = this.#keys.get(session) === open;
      this.#describe(session, source);
      return session.text();
    } finally {
      if (!adopted) this.#closeKey(open, vault);
    }
  }

  async readForSurface(id: string): Promise<DocumentSurfaceSource> {
    const text = await this.read(id);
    const session = this.#sessions.get(id) ?? this.#pendingDeletionOwners.get(id);
    const known = session ? this.#surfaceDescriptors.get(session) : undefined;
    if (known) {
      const base = session?.snapshot().base;
      const revision = base?.kind === "descends_from" ? base.value : known.revision;
      return { text, ...known, revision };
    }

    let source: DocumentSource;
    try {
      // Con una sessione si legge sotto la sua chiave; senza (la lettura non
      // è diventata una sessione) è una lettura semplice.
      const vault = this.#vaultFor(id);
      source = session
        ? await this.#underKey(session, (open) => this.#api.openDocument(id, open, ...vaultArg(vault)))
        : await this.#api.readDocument(id, ...vaultArg(vault));
    } catch (error) {
      // Una bozza ripristinata può essere l'unica copia rimasta. Se il backend
      // non sa più descriverne la sorgente, la superficie testuale generica la
      // rende comunque accessibile senza attribuirle capacità Markdown finte.
      if (!session) throw error;
      const fallback: DocumentSurfaceDescriptor = {
        formatId: null,
        sourceKind: "text",
        revision: "",
      };
      this.#surfaceDescriptors.set(session, fallback);
      return { text, ...fallback };
    }

    const current = this.#sessions.get(id) ?? this.#pendingDeletionOwners.get(id);
    if (current) this.#describe(current, source);
    return {
      text,
      formatId: source.format_id,
      sourceKind: source.source_kind,
      revision: source.revision,
    };
  }

  /**
   * Una superficie si sottoscrive alla sessione **unica** del documento. Non
   * c'è sessione, non c'è sottoscrizione: il disposer è comunque restituito,
   * così chi attacca non deve sapere se il documento era già aperto. Il
   * disposer copre solo la sessione a cui ha attaccato: una sessione nata
   * dopo sotto lo stesso id non perde la sua registrazione per un disposer
   * rimasto appeso.
   */
  attachSurface(id: string, surface: DocumentSurface): DetachSurface {
    const session = this.#sessions.get(id) ?? this.#pendingDeletionOwners.get(id);
    if (!session) return () => {};
    const dispose = session.attachSurface(surface);
    return (wait) => {
      // L'owner può cambiare chiave con una rinomina: si deve ancora poter
      // staccare la registrazione, ma mai una sessione nuova nata sotto l'id.
      if (this.#sessions.get(session.id) === session) return dispose(wait);
    };
  }

  /** La modifica di una superficie, validata e diffusa dalla sessione. */
  acceptSurfaceChange(id: string, surfaceId: string, edit: SurfaceEdit): SurfaceChangeResult {
    const former = this.#formerNames.get(id)?.deref();
    const session = this.#sessions.get(id) ?? this.#pendingDeletionOwners.get(id) ?? (former?.follows(surfaceId) ? former : undefined);
    return session?.acceptSurfaceChange(surfaceId, edit) ?? { kind: "untracked" };
  }
  async forceReload(id: string): Promise<ReloadResult> {
    return (await this.#sessions.get(id)?.forceReload()) ?? { kind: "missing" };
  }

  /// Le sessioni chiuse del vault aperto hanno finito di scrivere, o non si
  /// aspettano oltre: il recupero elenca le bozze dopo.
  async leftSettled(): Promise<void> {
    await this.#closedWrites.settled(this.#currentVault());
  }

  restore(id: string, text: string, base: WriteBase | null): Restored | null {
    if (vaultVisit() === null) return null;
    const session = this.#sessions.get(id) ?? this.#create(id, text, base ?? { kind: "dictated" }, this.#currentVault());
    session.restoreDraft(text, base);
    return { id: () => session.id, alive: () => this.#owns(session), protect: async () => await session.flushDraft() && this.#owns(session) };
  }

  /**
   * Le bozze che hanno ancora qualcosa da dire: una bozza con lo **stesso
   * testo** del file sul disco non protegge niente, e si toglie (IMP-1801).
   *
   * Succede quando l'app si chiude mentre un salvataggio è in volo: il file ha
   * già il testo nuovo, ma la bozza porta la revisione di prima, e le sole
   * impronte (`base` diversa da `current`) la fanno sembrare un conflitto a
   * ogni apertura. Qui si confrontano i testi, che la risposta delle bozze non
   * porta: si legge il file di ogni bozza di una nota che c'è, e sono poche
   * (ciò che un crash ha lasciato). Una lettura che non riesce, un testo
   * diverso o una sessione già aperta su quel documento tengono la bozza: si
   * toglie soltanto ciò che il disco ha già, byte per byte. Uno scarto che non
   * riesce tiene la bozza fuori dal recupero di adesso, perché il disco ha lo
   * stesso testo; alla prossima apertura si riprova.
   */
  async withoutSuperseded(drafts: DraftInfo[]): Promise<DraftInfo[]> {
    const vault = this.#currentVault();
    this.#draftSources.clear();
    const checked = await Promise.all(drafts.map(async (draft) => {
      if (!draft.exists || this.#sessions.has(draft.doc)) return draft;
      let source: DocumentSource;
      try {
        source = await this.#api.readDocument(draft.doc, ...vaultArg(vault));
      } catch {
        return draft;
      }
      if (source.text !== draft.text) {
        // La bozza resta: che file è lo si sa già, e la sessione che ne
        // nascerà non lo rilegge.
        this.#draftSources.set(draft.doc, { vault, source });
        // L'impronta di adesso è quella appena letta, non quella
        // dell'anagrafe: dopo un crash l'anagrafe può non averla ancora, e
        // una bozza su un file intatto sembrerebbe in conflitto (IMP-621).
        return source.revision ? { ...draft, current: source.revision } : draft;
      }
      // Nel frattempo il documento si è aperto, o il vault è cambiato: la
      // decisione non vale più per questa bozza.
      if (this.#sessions.has(draft.doc) || this.#currentVault() !== vault) return draft;
      try {
        await this.#api.discardDraft(draft.doc, ...vaultArg(vault));
      } catch {
        // Lo scarto è pulizia: il testo è già sul disco.
      }
      return null;
    }));
    return checked.filter((draft): draft is DraftInfo => draft !== null);
  }

  /**
   * Le bozze rientrano nei loro documenti e i buffer si salvano. Una sessione
   * nata qui dalla bozza (il documento non era aperto in nessuna scheda) si
   * descrive prima del salvataggio con la sorgente che `withoutSuperseded` ha
   * già letto: un giornale di celle si svuota dopo la scrittura invece di
   * restare nel buffer (e la griglia lo riapplicherebbe sui byte che lo
   * contengono già), un file senza formato si scrive a byte (#514). Senza
   * quella lettura lo fa il primo salvataggio stesso (`#knowSource`).
   */
  rejoin(drafts: DraftInfo[]): DraftInfo[] {
    const rejoined = rejoinDrafts(drafts, this);
    for (const draft of rejoined) {
      const session = this.#sessions.get(draft.doc);
      if (!session) continue;
      const read = this.#draftSources.get(draft.doc);
      if (!this.#described.has(session) && read && read.vault === (this.#vaults.get(session) ?? null)) {
        this.#describe(session, read.source);
      }
      session.scheduleSave();
    }
    this.#draftSources.clear();
    return rejoined;
  }

  /** I documenti ancora sporchi dopo il salvataggio, con l'id che hanno adesso. */
  async flushPendingSave(closing?: Closing): Promise<string[]> {
    return (await this.#flushOwners(closing)).map((session) => session.id).concat(await this.#packages?.flushAll(closing) ?? []);
  }

  /**
   * Salva ogni sessione sporca e restituisce quelle rimaste sporche. Segue
   * l'owner e non la chiave: una rinomina durante l'attesa sposta la stessa
   * sessione sotto un altro id, e il suo testo resta da proteggere. Esce
   * soltanto la sessione che nessuno possiede più.
   */
  async #flushOwners(closing?: Closing): Promise<DocumentSession[]> {
    const sessions = [...new Set(this.#sessions.values())];
    const outcomes = await Promise.all(
      sessions.map(async (session) => {
        // `flush` registra prima il testo che le superfici tengono ancora.
        if (!session.dirty && !session.hasPending() && !session.writesInFlight()) return null;
        const dirty = await session.flush(closing);
        return dirty && this.#owns(session) ? session : null;
      }),
    );
    return outcomes.filter((session): session is DocumentSession => session !== null);
  }

  #owns(session: DocumentSession): boolean {
    return this.#sessions.get(session.id) === session;
  }

  async flush(id: string): Promise<boolean> {
    const session = this.#sessions.get(id);
    if (!session) return (await this.#packages?.flush(id)) ?? false;
    const dirty = await session.flush();
    return this.#owns(session) && dirty;
  }

  async flushDraft(id: string): Promise<void> {
    const session = this.#sessions.get(id);
    if (session?.dirty || session?.hasPending()) await session.flushDraft();
  }

  /// Se una superficie di un documento tiene testo che la sessione non ha.
  holdsText(closing?: Closing): boolean {
    return [...this.#sessions.values()].some((session) => session.hasPending(closing));
  }

  writesInFlight(closing?: Closing): boolean {
    return [...this.#sessions.values()].some((session) => session.writesInFlight(closing)) || this.#packages?.writesInFlight(closing) === true;
  }

  /// Fa registrare il testo tenuto (di `id`, o di tutti i documenti), al più in
  /// `ms`, e dice chi non ci è riuscito. Da fare **prima** della sola lettura.
  /// `closing` è il giro di chi chiude: può lasciare ciò che tace (`record`).
  async recordHeld(id?: string, ms?: number, closing?: Closing): Promise<HeldRefusal[]> {
    const sessions = [...this.#sessions.values()].filter((session) => id === undefined || session.id === id);
    const [packaged, ...reasons] = await Promise.all([this.#packages?.recordHeld(id, ms, closing), ...sessions.map((session) => session.recordHeld(ms, closing))]);
    return sessions.flatMap((session, i) => reasons[i] === null ? [] : [{ doc: session.id, reason: reasons[i]! }]).concat(packaged ?? []);
  }

  /// La pagina sta per sparire e non aspetta: le bozze che mancano partono
  /// adesso. Restituisce i documenti il cui testo non ha ancora una copia.
  protectNow(): string[] {
    const exposed = [...this.#sessions.values()].filter((session) => session.protectNow()).map((session) => session.id);
    return exposed.concat(this.#packages?.protectNow() ?? []);
  }

  /**
   * Prima della chiusura: salva, mette in bozza ciò che non si è salvato, e
   * restituisce i documenti il cui buffer non ha nessuna copia persistente.
   * Una lista non vuota vieta la chiusura, perché la finestra distrutta
   * porterebbe via l'unica copia di quel testo.
   */
  async flushBeforeClose(closing?: Closing): Promise<string[]> {
    for (const session of this.#sessions.values()) session.cancelDraftTimer();
    const pending = new Set(await this.#flushOwners(closing));
    // Pulita, ma con del testo che una superficie non ha saputo dare: in bozza.
    for (const session of this.#sessions.values()) if (session.hasPending(closing)) pending.add(session);
    const unprotected: string[] = [];
    for (const session of pending) {
      if (!await session.flushDraft(closing)) unprotected.push(session.id);
    }
    return unprotected.concat(await this.#packages?.flushBeforeClose(closing) ?? []);
  }

  /// Chiude ogni sessione: un vault nuovo non eredita buffer, bozze pendenti
  /// né identità di quello vecchio. Restituisce i documenti ancora sporchi.
  closeAll(): string[] {
    const dirty: string[] = [];
    for (const [id, session] of [...this.#sessions]) {
      this.#invalidate(id);
      session.settlePending();
      if (session.dirty) dirty.push(id);
      session.close(true);
      this.#release(session);
    }
    this.#sessions.clear();
    this.#pendingDeletionOwners.clear();
    return dirty.concat(this.#packages?.closeAll() ?? []);
  }

  beginDeletion(id: string): boolean {
    const session = this.#sessions.get(id);
    if (!session) return this.#packages?.beginDeletion(id) ?? false;
    const started = session.beginDeletion();
    if (started) this.#rememberPendingOwner(id, session);
    return started;
  }

  cancelDeletion(id: string): void {
    const session = this.#pendingDeletionOwner(id);
    if (!session) return this.#packages?.cancelDeletion(id);
    session.cancelDeletion();
    if (!session.isDeletionPending()) this.#forgetPendingOwner(session);
  }

  async delete(id: string, run: (id: string) => Promise<void>): Promise<DeletionResult> {
    const pending =
      this.#deletions.get(id) ??
      (this.#pendingDeletionOwners.get(id)
        ? this.#deletions.get(this.#pendingDeletionOwners.get(id)!.id)
        : undefined);
    if (pending) {
      await pending;
      return { kind: "ignored" };
    }

    const session = this.#pendingDeletionOwner(id) ?? this.#sessions.get(id);
    if (session) this.#rememberPendingOwner(id, session);
    const aliases = session
      ? [...this.#pendingDeletionOwners.entries()]
          .filter(([, owner]) => owner === session)
          .map(([alias]) => alias)
      : [];
    if (!aliases.includes(id)) aliases.push(id);
    if (session && !aliases.includes(session.id)) aliases.push(session.id);
    for (const alias of aliases) {
      this.#deletionVersions.set(alias, this.#deletionVersion(alias) + 1);
      this.#invalidate(alias);
    }

    let settle!: (outcome: DeletionResult) => void;
    const reservation = new Promise<DeletionResult>((resolve) => {
      settle = resolve;
    });
    for (const alias of aliases) this.#deletions.set(alias, reservation);

    let outcome: DeletionResult | undefined;
    try {
      if (!session) {
        const packaged = this.#packages?.delete(id, run);
        if (packaged) return (outcome = { kind: "deleted", dirty: await packaged });
        // Il vault del gesto è quello di quando parte: `run` può durare.
        const vault = this.#currentVault();
        await run(id);
        try {
          await this.#api.discardDraft(id, ...vaultArg(vault));
        } catch {
          // Keep the same best-effort cleanup as a live session.
        }
        outcome = { kind: "deleted", dirty: false };
        return outcome;
      }

      session.settlePending();
      const dirty = session.dirty;
      const deletion = session.delete(run);
      this.#sessions.delete(session.id);
      try {
        if (!(await deletion)) {
          outcome = { kind: "ignored" };
          return outcome;
        }
        outcome = { kind: "deleted", dirty };
        return outcome;
      } catch (error) {
        if (session.snapshot().lifecycle === "open") this.#sessions.set(session.id, session);
        throw error;
      }
    } finally {
      settle(outcome ?? { kind: "ignored" });
      for (const alias of aliases) {
        if (this.#deletions.get(alias) === reservation) this.#deletions.delete(alias);
      }
      if (session) {
        this.#forgetPendingOwner(session);
        // Cancellata, o tolta da un errore che non l'ha riaperta: è uscita.
        // Riaperta da una cancellazione fallita, tiene la sua chiave.
        if (session.snapshot().lifecycle !== "open") this.#release(session);
      }
    }
  }

  /// Una promessa soltanto se una superficie ha ancora da scrivere: si aspetta
  /// poco (`LEAVE_WAIT_MS`), senza salvataggi che rifarebbero il file. Ciò che
  /// non arriva non è né nella bozza né nel testo reso, e `lost` lo dice.
  handleExternalRemoval(id: string): ExternalRemovalResult | Promise<ExternalRemovalResult> {
    this.#invalidate(id);
    const session = this.#sessions.get(id) ?? this.#pendingDeletionOwners.get(id);
    if (!session) return this.#packages?.removed(id) ?? { kind: "removed", dirty: false };
    this.#invalidate(session.id);
    session.settlePending();
    const own = session.isDeletionPending() || this.#deletions.has(session.id) || this.#deletions.has(id);
    if (own || !session.hasPending() && !session.writesInFlight()) return this.#removed(id, session);
    session.suspend();
    return inTime(session.landed(), LEAVE_WAIT_MS).catch(() => {}).then(() =>
      session.snapshot().lifecycle === "open" ? this.#removed(session.id, session) : { kind: "removed", dirty: false });
  }

  #removed(id: string, session: DocumentSession): ExternalRemovalResult {
    session.settlePending();
    const lost = session.hasPending() || session.writesInFlight() ? { lost: true } : {};
    const dirty = session.dirty;
    const text = session.text();
    // La cancellazione chiesta da qui (il cestino) butta anche la bozza: è
    // il gesto dell'utente. Solo quella arrivata da fuori ne conserva il testo.
    const own = session.isDeletionPending() || this.#deletions.has(session.id) || this.#deletions.has(id);
    // La base della bozza è la revisione da cui il buffer discendeva: al
    // recupero la bozza è «orfana» (la nota c'era) e non si riscrive da sola,
    // come farebbe una bozza «nuova». Resuscitare una nota cancellata è una
    // scelta di chi legge, non del recupero.
    const base = session.draftBase();
    session.close(true);
    if (this.#sessions.get(session.id) === session) this.#sessions.delete(session.id);
    this.#forgetPendingOwner(session);
    this.#release(session);
    if (!dirty || own) {
      void session.discardDraftAfterClose();
      return { kind: "removed", dirty, ...lost };
    }
    // Il file non c'è più, il lavoro sì: resta in bozza (la ritrova il
    // recupero al prossimo avvio) e torna a chi può offrire di ricrearlo.
    const vault = this.#vaults.get(session) ?? null;
    // Dalla coda delle bozze della sessione: l'host non le mette in fila da
    // sé (#485), e una bozza della sessione ancora in volo è più vecchia.
    const saving = session.saveDraftAfterClose(text, base).catch(() => {
      this.#emit({ kind: "draft-blind", id: session.id });
    });
    this.#removedDrafts.set(documentKey(session.id, vault), { text, saving });
    return { kind: "removed", dirty, text, ...lost };
  }

  /**
   * Il file cancellato da fuori è tornato con il testo della sua bozza
   * («Ricrea la nota», riuscita): la bozza non ha più niente da dire, e
   * lasciata lì alla riapertura farebbe un conflitto falso, perché la sua
   * base è la revisione del file cancellato e non quella ricreata (IMP-047).
   * Si aspetta che la sua scrittura sia finita, così non arriva dopo lo
   * scarto. Si scarta soltanto la bozza che tiene `text`, il testo ricreato:
   * una sessione nel frattempo riaperta sull'id tiene la sua bozza, e una
   * rimozione più nuova (un «Ricrea» rimasto su un avviso di prima) tiene la
   * bozza col testo più nuovo.
   */
  async discardRemovedDraft(id: string, vault: string | null | undefined, text: string): Promise<void> {
    const key = documentKey(id, vault ?? null);
    const entry = this.#removedDrafts.get(key);
    if (!entry) {
      // La nota si è già riaperta e la bozza è passata a lei. Se è pulita,
      // senza salvataggi in coda e mostra proprio il testo ricreato, la bozza
      // sul disco non tiene niente che lei non abbia: alla riapertura dopo
      // farebbe un conflitto falso, e si toglie.
      const reopened = this.#sessions.get(id);
      if (reopened && !reopened.dirty && !reopened.hasPending() && reopened.text() === text) {
        await this.#api.discardDraft(id, ...vaultArg(vault));
      }
      return;
    }
    if (entry.text !== text) return;
    this.#removedDrafts.delete(key);
    await entry.saving;
    // Nell'attesa la nota si è riaperta, o è sparita un'altra volta con una
    // bozza sua: quella non è la bozza di questo testo.
    if (this.#sessions.has(id) || this.#removedDrafts.has(key)) return;
    await this.#api.discardDraft(id, ...vaultArg(vault));
  }
  async release(id: string): Promise<CloseResult> {
    if ((this.#openIntents.get(id) ?? 0) > 0) return { kind: "active" };

    const pendingOwner = this.#pendingDeletionOwner(id);
    const deletingOwner = this.#pendingDeletionOwners.get(id);
    if (pendingOwner) return { kind: "active" };
    const deletionVersion = this.#deletionVersion(id);
    const pendingDeletion =
      this.#deletions.get(id) ??
      (deletingOwner ? this.#deletions.get(deletingOwner.id) : undefined);
    if (pendingDeletion) {
      const ownerId = deletingOwner?.id ?? id;
      const outcome = await pendingDeletion;
      if (outcome.kind === "deleted") return { kind: "missing" };
      // A failed deletion reopened the exact old owner. Re-run the release
      // decision against that owner instead of leaving it unwatched.
      return this.release(ownerId);
    }

    const session = this.#sessions.get(id);
    if (!session) {
      // A panel can finish its last render after its tab has gone away. Bump
      // identity even without an owner so that the in-flight read cannot
      // create an orphan session when it resolves.
      this.#invalidate(id);
      return { kind: "missing" };
    }
    if (this.#leased(session)) return { kind: "active" };

    // Il testo tenuto dalle superfici entra prima, anche quello che la
    // superficie conferma col suo provider: non è un'attività nuova.
    const held = session.settled();
    if (held) await held;
    const activity = session.activityGeneration();
    await session.flush();
    if (session.dirty) await session.flushDraft();

    if (session.isDeletionPending()) return { kind: "active" };
    if (this.#sessions.get(id) !== session) {
      const pending = this.#deletions.get(id) ?? this.#deletions.get(session.id);
      if (pending) {
        const outcome = await pending;
        if (outcome.kind === "deleted") return { kind: "missing" };
        return this.release(session.id);
      }
      // A rename can move this owner while it is being flushed. If no newer
      // owner replaced it, continue the same close decision under its key.
      if (session.id !== id && this.#sessions.get(session.id) === session) {
        return this.release(session.id);
      }
      return { kind: "missing" };
    }
    if ((this.#openIntents.get(id) ?? 0) > 0 || this.#leased(session)) return { kind: "active" };
    if (this.#deletionVersion(id) !== deletionVersion) {
      // The deletion failed after this release started; its reopen activity is
      // internal, so retry once rather than treating it as a user reopen.
      if (this.#sessions.get(id) === session && session.snapshot().lifecycle === "open") {
        return this.release(id);
      }
      return { kind: "missing" };
    }
    if (session.activityGeneration() !== activity) return { kind: "active" };
    // Anche ciò che una superficie non è riuscita a registrare (una formula
    // rifiutata, un host che tace): chiudere lo butterebbe.
    if (session.dirty || session.hasPending() || session.writesInFlight()) return { kind: "unsaved" };
    return this.close(id);
  }

  /// Chiude una sessione il cui buffer non si è potuto salvare, perché chi
  /// l'ha chiusa ha scelto di scartarlo: il buffer e la sua bozza se ne vanno
  /// insieme, come se le modifiche non ci fossero mai state.
  discardUnsaved(id: string): CloseResult {
    const session = this.#sessions.get(id);
    const outcome = this.close(id);
    if (outcome.kind === "closed" && session) void session.discardDraftAfterClose();
    return outcome;
  }

  async resolveConflict(id: string, choice: ConflictChoice, keep?: KeepDiscarded): Promise<ConflictResolutionResult> {
    return (await this.#sessions.get(id)?.resolveConflict(choice, keep)) ?? (await this.#packages?.resolveConflict(id, choice)) ?? { kind: "none" };
  }
  /// Se «Usa disco» su `id` ha un testo da conservare: no per i documenti a
  /// giornale (la griglia), dove il buffer non è il file.
  keepsDiscardedText(id: string): boolean {
    const session = this.#sessions.get(id);
    return session !== undefined && !this.#journals.has(session);
  }
  /// Se su `to` è aperto un altro documento: lì `from` non può arrivare.
  destinationOpen(from: string, to: string): boolean {
    const target = this.#sessions.get(to);
    return (target !== undefined && target !== this.#renameSource(from)) || (from !== to && this.#packages?.occupies(to) === true);
  }
  async renameKeepingBuffer(from: string, to: string): Promise<RenameResult> {
    if (this.destinationOpen(from, to)) return { kind: "collision", from, to };
    let command;
    const [outcome] = await this.renameManyKeepingBuffers([[from, to]], async () => {
      command = await renameNote(from, to);
      return [];
    });
    const links = command ? renamedLinks(command) : null;
    // L'esito del kernel va a chi ha fatto il gesto: la frase, l'annullamento e i link aggiornati.
    return outcome!.kind === "collision"
      ? outcome!
      : { ...outcome!, command, ...(links === null ? {} : { links }) };
  }
  /// Più rinomine fatte da un comando solo (`run`, che torna le sorgenti
  /// rimaste dov'erano): le sessioni aperte restano sospese per tutto il
  /// comando, poi seguono il path nuovo o riprendono dov'erano. `null` per
  /// chi è rimasto.
  async renameManyKeepingBuffers(pairs: ReadonlyArray<readonly [string, string]>, run: () => Promise<Iterable<string>>): Promise<Array<RenameResult | null>> {
    const sessions = pairs.map(([from]) => this.#renameSource(from));
    const ids = pairs.flat();
    for (const id of ids) this.#invalidate(id);
    for (const id of ids) this.#renaming.add(id);
    for (const session of sessions) session?.suspend();
    try {
      const stayed = new Set(await run().catch((error: unknown) => {
        for (const session of sessions) session?.resume();
        throw error;
      }));
      return pairs.map(([from, to], i) => {
        if (!stayed.has(from)) return this.rename(from, to);
        sessions[i]?.resume();
        return null;
      });
    } finally {
      for (const id of ids) this.#renaming.delete(id);
    }
  }
  #renameSource(from: string): DocumentSession | undefined {
    const pendingAlias = this.#pendingDeletionOwners.get(from);
    return this.#sessions.get(from) ?? (pendingAlias?.snapshot().lifecycle === "open" ? pendingAlias : undefined);
  }

  rename(from: string, to: string): RenameResult {
    this.#invalidate(from);
    this.#invalidate(to);
    if (from === to) return { kind: "already-renamed", from, to };
    const session = this.#renameSource(from);
    const target = this.#sessions.get(to);
    if (!session && this.#packages?.has(from)) {
      if (target || this.#packages.occupies(to)) return { kind: "collision", from, to };
      this.#blind.renaming(from, to, () => this.#packages!.rename(from, to));
      return { kind: "renamed", from, to };
    }
    if (!session) return target ? { kind: "already-renamed", from, to } : { kind: "missing", from, to };
    if (session.id === to && target === session) return { kind: "already-renamed", from, to };
    if ((target && target !== session) || this.#packages?.occupies(to)) {
      session.resume();
      return { kind: "collision", from, to };
    }
    this.#blind.renaming(from, to, () => session.rename(to));
    this.#formerNames.set(from, new WeakRef(session)).delete(to);
    if (this.#sessions.get(from) === session) this.#sessions.delete(from);
    this.#sessions.set(to, session);
    this.#closedWrites.take(documentKey(to, this.#vaults.get(session) ?? null));
    if (session.isDeletionPending()) this.#rememberPendingOwner(from, session);
    return { kind: "renamed", from, to };
  }

  close(id: string): CloseResult {
    const session = this.#sessions.get(id) ?? this.#pendingDeletionOwners.get(id);
    if (!session) {
      this.#invalidate(id);
      return { kind: "missing" };
    }
    if (session.isDeletionPending()) return { kind: "active" };
    this.#invalidate(id);
    session.settlePending();
    const dirty = session.dirty;
    if (!session.close()) return { kind: "active" };
    if (this.#sessions.get(session.id) === session) this.#sessions.delete(session.id);
    this.#release(session);
    return { kind: "closed", dirty };
  }

  /// L'unica uscita della chiave: la sessione è uscita per sempre (chiusa,
  /// chiusa con tutte, cancellata, sparita dal disco, sostituita), e l'host
  /// lascia andare ciò che teneva sotto la sua chiave. Una volta sola; un
  /// errore dell'host non cambia la chiusura.
  #release(session: DocumentSession): void {
    if (this.#released.has(session)) return;
    this.#released.add(session);
    const [vault, id, writing] = [this.#vaults.get(session) ?? null, session.id, session.writing()];
    if (writing) this.#closedWrites.add(documentKey(id, vault), session, writing, () => {
      if (this.#ownsIn(id, vault)) this.#sessions.get(id)!.redraft();
    });
    const open = this.#keys.get(session);
    if (open !== undefined) this.#closeKey(open, vault);
  }

  /// Una sessione aperta ha `id` in quel vault.
  #ownsIn(id: string, vault: string | null): boolean {
    const owner = this.#sessions.get(id);
    return owner !== undefined && (this.#vaults.get(owner) ?? null) === vault;
  }

  #closeKey(open: string, vault: string | null): void {
    try {
      void this.#api.documentClosed(open, ...vaultArg(vault)).catch(() => {});
    } catch {
      // Una porta che fallisce prima di promettere non cambia la chiusura.
    }
  }

  /// Una lettura o una scrittura sotto la chiave della sessione. Se finisce
  /// quando la sessione è già uscita, l'host può aver segnato di nuovo la
  /// chiave appena chiusa: la si richiude, e per l'host chiudere due volte non
  /// costa niente.
  #underKey<T>(session: DocumentSession, call: (open: string) => Promise<T>): Promise<T> {
    const open = this.#keys.get(session);
    if (open === undefined) return Promise.reject(new Error(`document session ${session.id} has no open key`));
    const pending = call(open);
    const settled = (): void => {
      if (this.#released.has(session)) this.#closeKey(open, this.#vaults.get(session) ?? null);
    };
    void pending.then(settled, settled);
    return pending;
  }

  #identityVersion(id: string): number {
    return this.#identityVersions.get(id) ?? 0;
  }

  #deletionVersion(id: string): number {
    return this.#deletionVersions.get(id) ?? 0;
  }

  #pendingDeletionOwner(id: string): DocumentSession | undefined {
    const direct = this.#sessions.get(id);
    if (direct?.isDeletionPending()) return direct;
    const alias = this.#pendingDeletionOwners.get(id);
    return alias?.isDeletionPending() ? alias : undefined;
  }

  #rememberPendingOwner(alias: string, session: DocumentSession): void {
    this.#pendingDeletionOwners.set(alias, session);
    this.#pendingDeletionOwners.set(session.id, session);
  }

  #forgetPendingOwner(session: DocumentSession): void {
    for (const [alias, owner] of this.#pendingDeletionOwners) {
      if (owner === session) this.#pendingDeletionOwners.delete(alias);
    }
  }

  #invalidate(id: string): void {
    this.#identityVersions.set(id, this.#identityVersion(id) + 1);
  }
  #describe(session: DocumentSession, source: DocumentSource): void {
    this.#surfaceDescriptors.set(session, {
      formatId: source.format_id,
      sourceKind: source.source_kind,
      revision: source.revision,
    });
    if (source.format_id === null && source.source_kind === "text") this.#formatless.add(session);
    else this.#formatless.delete(session);
    if (source.text_kind === "grid_journal") this.#journals.add(session);
    else this.#journals.delete(session);
    this.#described.add(session);
  }

  /// Prima di scrivere, la sessione deve sapere che file salva: la porta
  /// (byte o documento) e se il suo testo è un giornale di celle dipendono da
  /// lì. Una sessione nata da una bozza non l'ha mai letto, e lo legge adesso
  /// sotto la sua chiave. Un file che non c'è più si ricrea dalla porta dei
  /// documenti, come una nota nuova; una lettura che fallisce per un altro
  /// motivo fa fallire il salvataggio, e la bozza resta: un giornale scritto
  /// alla cieca resterebbe nel buffer e si riapplicherebbe (#514).
  async #knowSource(session: DocumentSession, id: string, vault: string | null): Promise<void> {
    if (this.#described.has(session)) return;
    let source: DocumentSource;
    try {
      source = await this.#underKey(session, (open) => this.#api.openDocument(id, open, ...vaultArg(vault)));
    } catch (error) {
      if (isErrorKind(error, "not_found")) return;
      throw error;
    }
    this.#describe(session, source);
  }

  /// Il salvataggio di un file senza formato. `Revision::of(testo)` è
  /// `Revision::of_bytes(utf8)`, quindi la revisione da cui il buffer discende
  /// è anche l'attesa del CAS, e un file cambiato sotto risponde `conflict`
  /// come per una nota. Una base dettata non attende niente: si rilegge la
  /// revisione del disco e il CAS si fa su quella; se il file non c'è più, lo
  /// si crea — e se nel frattempo qualcuno l'ha creato, è un conflitto.
  async #writeFormatless(
    session: DocumentSession,
    id: string,
    text: string,
    base: WriteBase,
    vault: string | null,
  ): Promise<string> {
    const expected =
      base.kind === "descends_from"
        ? base.value
        : await this.#underKey(session, (open) => this.#api.openDocument(id, open, ...vaultArg(vault))).then(
            (source) => source.revision,
            () => null,
          );
    const receipt = await this.#api.resourceWrite(id, new TextEncoder().encode(text), expected, ...vaultArg(vault));
    return receipt.revision;
  }

  /// Crea la sessione legandola al `vault` in cui il documento è stato letto e
  /// alla chiave `open` con cui è stato letto; senza lettura (una bozza, un
  /// documento nuovo) la chiave nasce qui. Se c'è già una sessione aperta la
  /// chiave non serve, e chi l'ha fatta la chiude.
  #create(id: string, text: string, base: WriteBase, vault: string | null, open?: string): DocumentSession {
    const existing = this.#sessions.get(id);
    if (existing?.snapshot().lifecycle === "open") return existing;
    if (existing) {
      this.#sessions.delete(id);
      this.#release(existing);
    }
    // La sessione scrive dalla porta che il suo file accetta: il testo per un
    // formato, i byte per un file che nessun formato serve. La scelta è della
    // collezione, che sa cosa ha letto; la sessione vede una porta sola. Ogni
    // lettura e ogni scrittura passa la chiave della sessione.
    const api: SessionPort = {
      readDocument: (doc) =>
        this.#underKey(session, (key) => this.#api.openDocument(doc, key, ...vaultArg(vault))),
      writeDocument: (doc, source, writeBase) => {
        const write = (): Promise<string> =>
          this.#formatless.has(session)
            ? this.#writeFormatless(session, doc, source, writeBase, vault)
            : this.#underKey(session, (key) => this.#api.writeDocument(doc, source, writeBase, vault, key));
        // Una sessione già descritta scrive subito, senza un giro in più.
        return this.#described.has(session) ? write() : this.#knowSource(session, doc, vault).then(write);
      },
      saveDraft: (doc, source, draftBase, saving) =>
        saving === undefined
          ? this.#api.saveDraft(doc, source, draftBase, ...vaultArg(vault))
          : this.#api.saveDraft(doc, source, draftBase, vault, saving),
      discardDraft: (doc) => this.#api.discardDraft(doc, ...vaultArg(vault)),
    };
    const session: DocumentSession = new DocumentSession(OWNER_TOKEN, id, text, base, api, {
      emit: (event) => this.#emit(event),
      journal: (): boolean => this.#journals.has(session),
      replaced: () => this.#closedWrites.replaced(session),
      taken: (doc) => this.#ownsIn(doc, vault),
      draftSucceeded: (doc) => this.#draftNet({ kind: "draft-restored", id: doc }),
      draftFailed: (doc) => this.#draftNet({ kind: "draft-blind", id: doc }),
    });
    this.#vaults.set(session, vault);
    this.#keys.set(session, open ?? newOpenKey());
    this.#sessions.set(id, session); this.#formerNames.delete(id);
    this.#closedWrites.take(documentKey(id, vault));
    // La bozza di una rimozione di prima è adesso di questa sessione: un
    // «Ricrea» rimasto sul vecchio avviso non la deve toccare.
    this.#removedDrafts.delete(documentKey(id, vault));
    return session;
  }

  /// L'esito di ogni bozza, detto solo quando l'avviso di tutti cambia.
  #draftNet(event: DocumentSessionEvent): void {
    if (event.kind === "draft-blind" ? this.#blind.failed(event.id) : event.kind !== "draft-restored" || this.#blind.written(event.id)) void this.#emit(event);
  }

  #emit(event: DocumentSessionEvent): void | Promise<void> {
    const pending: Promise<void>[] = [];
    for (const listener of this.#listeners) {
      const result = listener(event);
      if (result) pending.push(result);
    }
    return pending.length === 0 ? undefined : Promise.all(pending).then(() => undefined);
  }
}

export const documentSessions = new DocumentSessionCollection();

export function flushPendingSave(closing?: Closing): Promise<string[]> {
  return documentSessions.flushPendingSave(closing);
}

/// Annuncia la scrittura di un comando su `id` (`expectWrite`): la ricarica
/// che ne viene, a buffer pulito, non si dice.
export function expectDocumentWrite(id: string): (graceMs?: number) => void {
  return documentSessions.expectWrite(id);
}

export function flushBeforeClose(closing?: Closing): Promise<string[]> {
  return documentSessions.flushBeforeClose(closing);
}

export const renameKeepingBuffer = (from: string, to: string): Promise<RenameResult> => documentSessions.renameKeepingBuffer(from, to);
export const renameManyKeepingBuffers: DocumentSessionCollection["renameManyKeepingBuffers"] = (pairs, run) =>
  documentSessions.renameManyKeepingBuffers(pairs, run);
