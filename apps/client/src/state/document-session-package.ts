// La sessione del pacchetto di un documento (piano dell'editor Word, T21b).
//
// Per l'editor nuovo dei documenti il buffer non è un testo: è il documento
// aperto nel motore, e il file si scrive coi byte del pacchetto `.docx`
// (`writePackage`, ADR 0255). Una sessione per documento, come la
// `DocumentSession` dei testi: i riquadri che mostrano lo stesso documento la
// prendono in prestito (`PackageSessions.acquire`) e condividono il motore, la
// revisione di base, la coda dei salvataggi, quella delle bozze e l'annulla
// (ADR 0252); selezione, scorrimento e fuoco restano di ogni riquadro.
//
// Non sta dentro `DocumentSession`: quella possiede un testo, e quasi ogni suo
// ramo (bozze di testo, giornali delle celle, operazioni, riletture) lo
// legge. Questo registro sta accanto, e la collezione delle sessioni lo
// interroga (`DocumentSessionCollection.attachPackages`): la shell vede gli
// stessi fatti (sporco, stato del salvataggio, salvare prima di chiudere,
// l'eco e i cambi da fuori, il conflitto, la rinomina) da un posto solo.
//
// Il motore lo costruisce chi monta l'editor (`editors/documenti/`), con un
// worker per documento: un guasto del WebAssembly ferma quel documento e
// nessun altro. Qui il motore è soltanto ciò che serve a salvare: aprire dei
// byte, serializzarli, chiudersi.
//
// Le regole:
// - salvataggio `max(400 ms, 4 × la serializzazione)` dopo l'ultima modifica,
//   al più 5 s; bozza `max(1 s, 4 × la serializzazione)` dopo la prima
//   modifica non messa in bozza. La revisione scritta diventa la base;
// - `conflict` ferma i salvataggi automatici finché la persona non sceglie
//   (insistere sarebbe la sovrascrittura che il CAS impedisce); le bozze
//   continuano;
// - all'apertura, una bozza scritta sulla revisione che il disco ha ancora è
//   più nuova del file: si apre lei, sporca. Una bozza di un'altra revisione
//   resta dov'è e la sessione lo dice;
// - un motore caduto si riapre dall'ultima copia: la bozza se è sporco e la
//   bozza è della base, altrimenti il file;
// - un file che non si apre resta detto (`error`, l'evento `failed`) e non si
//   scrive: si riprova quando la persona lo chiede (`retry`) o quando il file
//   cambia sul disco;
// - una cancellazione chiesta da qui ferma la scrittura e i salvataggi finché
//   non riesce (e la bozza se ne va con il file) o non si annulla (e tutto
//   riprende);
// - l'ultimo riquadro che se ne va salva, con un tetto; ciò che non si salva
//   va in bozza, poi motore e chiave si chiudono.
import type { Origin } from "../host/contract";
import {
  DocumentPackageFailure,
  type DocumentPackagePort,
  type PackageMeta,
} from "../host/contract-documents";
import { Queue } from "../ui/race";
import type {
  ConflictChoice,
  ConflictResolutionResult,
  DocumentSessionEvent,
  ExternalChangeResult,
  ExternalRemovalResult,
  PackageCompanion,
} from "./document-session-contract";
import { newOpenKey } from "./open-key";
import { consumeOwnEcho, stateOf, writeCountingEcho, type Outcome, type SaveState } from "./saving";

/** Il salvataggio più presto dopo l'ultima modifica, e il più tardi. */
export const PACKAGE_SAVE_MS = { min: 400, max: 5_000 } as const;
/** La bozza più presto dopo la prima modifica non messa in bozza. */
export const PACKAGE_DRAFT_MIN_MS = 1_000;
/** Quanto l'ultimo riquadro che chiude aspetta il salvataggio prima della bozza. */
export const PACKAGE_CLOSE_WAIT_MS = 5_000;

/** Le porte dell'host che la sessione usa: il pacchetto, le bozze, la chiave. */
export interface PackageSessionPort extends DocumentPackagePort {
  discardDraft(id: string, vault?: string | null): Promise<void>;
  documentClosed(open: string, vault?: string | null): Promise<void>;
}

/** Il motore di un documento, per quel che serve a salvare. */
export interface PackageEngine {
  /** Apre il documento da questi byte; riaperto, sostituisce quello di prima. */
  open(bytes: Uint8Array, meta: PackageMeta): Promise<void>;
  /** I byte del documento com'è adesso, e quanto ci è voluto. */
  serialize(): Promise<{ readonly bytes: Uint8Array; readonly elapsedMs: number }>;
  dispose(): void;
}

/** Ciò che la sessione dice del documento oltre al salvataggio. */
export type PackageNotice =
  /** Aperto dalla bozza: le modifiche non salvate sono tornate. */
  | "recovered"
  /** Il motore è caduto e il documento si è riaperto dall'ultima copia. */
  | "crashed"
  /** Una bozza di una revisione che il disco non ha più resta da parte. */
  | "draft-kept";

export type PackageSessionEvent =
  /** Il motore ha di nuovo il documento (riletto da fuori, dopo un guasto o riprovando): si rimisura. */
  | { readonly kind: "reopened" }
  /** Un file che non si apriva si riprova: i riquadri tornano a caricare. */
  | { readonly kind: "opening" }
  /** Il documento non si apre (o non si riapre): nel motore non c'è niente da mostrare. */
  | { readonly kind: "failed"; readonly error: unknown }
  /** Un riquadro ha cambiato il documento: gli altri ridipingono. */
  | { readonly kind: "edited"; readonly pane: string }
  /** Il documento ha cambiato nome: `id()` dà quello nuovo. */
  | { readonly kind: "renamed" }
  /** Il file è sparito: non si salva più, e chi scrive si ferma (`gone()`). */
  | { readonly kind: "gone" }
  /** Lo stato del salvataggio o l'avviso sono cambiati. */
  | { readonly kind: "state" };

/** Il prestito di un riquadro: lo stesso motore per tutti, un `release` a testa. */
export interface PackageLease<E extends PackageEngine> {
  readonly engine: E;
  /** Il documento adesso: segue un cambio di nome. */
  id(): string;
  /** Si compie quando il documento è aperto nel motore; dopo `retry` è l'apertura nuova. */
  readonly ready: Promise<void>;
  /** Perché il documento non si apre, o `null`. */
  error(): unknown;
  /** Riprova ad aprire un documento che non si apriva; altrimenti non fa niente. */
  retry(): Promise<void>;
  meta(): PackageMeta | null;
  notice(): PackageNotice | null;
  saveState(): SaveState | null;
  /** Il file è sparito, o la sessione si è chiusa sotto il prestito: niente si salva più. */
  gone(): boolean;
  /** Un comando di `pane` ha cambiato il documento. */
  edited(pane: string): void;
  subscribe(listener: (event: PackageSessionEvent) => void): () => void;
  /** Il riquadro se ne va; il secondo `release` non fa niente. */
  release(): void;
}

export interface PackageTimers {
  set(run: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

/// I timer veri: la sessione tiene la maniglia e la cancella lei (`#clearTimers`).
const realTimers: PackageTimers = {
  set: (run, ms) => {
    const timer = globalThis.setTimeout(run, ms);
    return timer;
  },
  clear: (handle) => {
    const timer = handle as ReturnType<typeof setTimeout>;
    globalThis.clearTimeout(timer);
  },
};

export interface PackageSessionsDeps<E extends PackageEngine> {
  readonly port: PackageSessionPort;
  /** Il motore di un documento; `crashed` lo chiama quando il worker cade. */
  readonly engine: (events: { crashed(): void }) => E;
  /** Il vault aperto adesso: la sessione lo fissa alla nascita. */
  readonly vault: () => string | null;
  readonly timers?: PackageTimers;
  readonly openKey?: () => string;
}

const vaultArg = (vault: string | null): [string] | [] => (vault ? [vault] : []);

function delay(timers: PackageTimers, ms: number): Promise<void> {
  return new Promise((resolve) => timers.set(resolve, ms));
}

class PackageSession<E extends PackageEngine> {
  id: string;
  readonly vault: string | null;
  readonly open: string;
  readonly engine: E;
  #ready: Promise<void>;
  readonly #deps: PackageSessionsDeps<E>;
  readonly #timers: PackageTimers;
  readonly #emit: (event: DocumentSessionEvent) => void;
  readonly #listeners = new Set<(event: PackageSessionEvent) => void>();
  readonly #queue = new Queue();
  readonly #draftQueue = new Queue();
  /** Il conto degli echi è di `saving.ts`: qui sta soltanto il campo. */
  readonly #state: { dirty: boolean; result: Outcome; echoes: number } = { dirty: false, result: "ok", echoes: 0 };
  #base: string | null = null;
  #meta: PackageMeta | null = null;
  #notice: PackageNotice | null = null;
  /** La revisione che il disco aveva quando il salvataggio ha trovato il conflitto. */
  #conflict: string | null = null;
  /** Le modifiche contate: un salvataggio pulisce solo se non ne sono arrivate altre. */
  #edits = 0;
  /** Il conto di modifiche che l'ultima bozza scritta contiene. */
  #drafted = -1;
  #serializeMs = 0;
  /** Cresce a ogni apertura del motore: un esito di prima non tocca il documento di adesso. */
  #generation = 0;
  #saveTimer: unknown = undefined;
  #draftTimer: unknown = undefined;
  #writing: Promise<void> | null = null;
  #holders = 0;
  #closing: Promise<void> | null = null;
  #closed = false;
  /** Il motore è caduto e non si è ancora riaperto: ciò che fallisce adesso è il guasto, non il disco. */
  #lost = false;
  /** Perché il documento non è nel motore: con un errore non si salva e non si mette in bozza. */
  #error: unknown = null;
  /** Il file è sparito: niente più salvataggi, soltanto bozze. */
  #gone = false;
  /** Si sta cancellando da qui: `asked` finché la persona conferma, `running` mentre l'host cancella. */
  #deletion: "no" | "asked" | "running" = "no";
  #onClosed: () => void = () => {};

  constructor(id: string, deps: PackageSessionsDeps<E>, emit: (event: DocumentSessionEvent) => void) {
    this.id = id;
    this.vault = deps.vault();
    this.open = (deps.openKey ?? newOpenKey)();
    this.#deps = deps;
    this.#timers = deps.timers ?? realTimers;
    this.#emit = emit;
    this.engine = deps.engine({ crashed: () => this.#crashed() });
    this.#ready = this.#load("open");
    // Un'apertura fallita la dice `ready` a chi la aspetta; qui non resta appesa.
    this.#ready.catch(() => {});
  }

  get ready(): Promise<void> { return this.#ready; }
  error(): unknown { return this.#error; }

  retry(): Promise<void> {
    if (this.#closed || this.#gone || this.#error === null) return this.#ready;
    this.#error = null;
    this.#ready = this.#load("retry");
    this.#ready.catch(() => {});
    this.#tell({ kind: "opening" });
    return this.#ready;
  }

  get dirty(): boolean { return this.#state.dirty; }
  get holders(): number { return this.#holders; }
  get closed(): boolean { return this.#closed; }
  get gone(): boolean { return this.#gone || this.#closed; }
  get deleting(): boolean { return this.#deletion !== "no"; }
  meta(): PackageMeta | null { return this.#meta; }
  notice(): PackageNotice | null { return this.#notice; }
  saveState(): SaveState | null { return this.#closed ? null : stateOf(this.#state); }

  hold(): void {
    this.#holders += 1;
  }

  subscribe(listener: (event: PackageSessionEvent) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  renamed(to: string): void {
    this.id = to;
    this.#tell({ kind: "renamed" });
    // Un salvataggio fallito sul nome di prima si riprova sul nuovo.
    if (this.#state.dirty && this.#state.result === "fallito" && !this.#closed && !this.#gone) this.#scheduleSave();
  }

  #tell(event: PackageSessionEvent): void {
    for (const listener of [...this.#listeners]) listener(event);
  }

  #changed(): void {
    this.#tell({ kind: "state" });
    this.#emit({ kind: "changed", id: this.id });
  }

  /// Legge il file (e la bozza, se serve) e apre il documento nel motore.
  /// `retry` è un'apertura come la prima, di un documento che i riquadri
  /// mostrano già come illeggibile.
  async #load(cause: "open" | "reload" | "crash" | "retry"): Promise<void> {
    const generation = ++this.#generation;
    /** Da qui in poi il motore non ha più il documento di prima. */
    let replacing = cause !== "reload";
    try {
      await this.#read(cause, generation, () => (replacing = true));
    } catch (error) {
      // Una rilettura che non legge il file lascia a schermo il documento di
      // prima. Un motore caduto mentre apriva lo riapre `#crashed`.
      const reopening = this.#lost && cause !== "crash";
      if (replacing && !reopening && !this.#closed && generation === this.#generation) {
        this.#error = error ?? new Error(`${this.id} non si apre`);
        this.#tell({ kind: "failed", error: this.#error });
      }
      throw error;
    }
  }

  async #read(cause: "open" | "reload" | "crash" | "retry", generation: number, replacing: () => void): Promise<void> {
    const stale = (): boolean => this.#closed || generation !== this.#generation;
    const read = await this.#deps.port.readPackage(this.id, this.open, ...vaultArg(this.vault));
    if (stale()) return;
    let bytes = read.bytes;
    let dirty = false;
    let notice: PackageNotice | null = cause === "crash" ? "crashed" : null;
    // Riletto da fuori a buffer pulito, la bozza non c'entra: il disco è nuovo.
    if (cause !== "reload") {
      let draft: Awaited<ReturnType<PackageSessionPort["readDraftPackage"]>> = null;
      try {
        draft = await this.#deps.port.readDraftPackage(this.id, ...vaultArg(this.vault));
      } catch (error) {
        // Una bozza che non si legge l'host la mette da parte: il file si apre.
        console.warn(`documenti: la bozza di ${this.id} non si legge`, error);
      }
      if (stale()) return;
      if (draft && draft.base === read.revision) {
        bytes = draft.bytes;
        dirty = true;
        notice ??= "recovered";
      } else if (draft) {
        notice ??= "draft-kept";
      }
    }
    replacing();
    await this.engine.open(bytes, read.meta);
    if (stale()) return;
    this.#lost = false;
    this.#error = null;
    this.#base = read.revision;
    this.#meta = read.meta;
    this.#conflict = null;
    this.#notice = notice;
    this.#state.dirty = dirty;
    this.#state.result = "ok";
    this.#drafted = dirty ? this.#edits : -1;
    if (cause !== "open") this.#tell({ kind: "reopened" });
    this.#changed();
    if (dirty) this.#scheduleSave();
  }

  /// Il worker è caduto: ciò che teneva dopo l'ultima bozza non c'è più. Si
  /// riapre dall'ultima copia, e la sessione lo dice. Una scrittura già
  /// serializzata finisce prima: i suoi byte sono nell'host, e la rilettura
  /// deve vederla, o la base resterebbe quella di prima.
  #crashed(): void {
    if (this.#closed || this.#lost) return;
    this.#lost = true;
    this.#clearTimers();
    // Anche la bozza in volo finisce (o si toglie) prima della rilettura.
    const written = (this.#writing ?? Promise.resolve()).then(() => this.#draftQueue.enqueue(async () => {}));
    void written.then(() => this.#load("crash")).catch((error: unknown) => {
      this.#lost = false;
      if (this.#closed) return;
      console.warn(`documenti: ${this.id} non si riapre dopo il guasto del motore`, error);
      this.#state.result = "fallito";
      this.#changed();
    });
  }

  #readonly(): boolean {
    return this.#meta?.readonly != null;
  }

  edited(pane: string): void {
    if (this.#closed || this.#readonly()) return;
    this.#edits += 1;
    const was = this.#state.dirty;
    this.#state.dirty = true;
    const told = this.#notice === "recovered" || this.#notice === "crashed";
    if (told) this.#notice = null;
    // In conflitto si aspetta la scelta; la bozza tiene comunque il lavoro.
    if (this.#state.result !== "conflitto") this.#scheduleSave();
    this.#armDraft();
    this.#tell({ kind: "edited", pane });
    if (!was || told) this.#changed();
  }

  #saveDelay(): number {
    return Math.min(PACKAGE_SAVE_MS.max, Math.max(PACKAGE_SAVE_MS.min, 4 * this.#serializeMs));
  }

  #scheduleSave(): void {
    if (this.deleting) return;
    if (this.#saveTimer !== undefined) this.#timers.clear(this.#saveTimer);
    this.#saveTimer = this.#timers.set(() => {
      this.#saveTimer = undefined;
      void this.#save();
    }, this.#saveDelay());
  }

  #armDraft(): void {
    if (this.#draftTimer !== undefined || this.deleting) return;
    this.#draftTimer = this.#timers.set(() => {
      this.#draftTimer = undefined;
      void this.#writeDraft();
    }, Math.max(PACKAGE_DRAFT_MIN_MS, 4 * this.#serializeMs));
  }

  #clearTimers(): void {
    if (this.#saveTimer !== undefined) this.#timers.clear(this.#saveTimer);
    if (this.#draftTimer !== undefined) this.#timers.clear(this.#draftTimer);
    this.#saveTimer = undefined;
    this.#draftTimer = undefined;
  }

  /// Un salvataggio in fila: serializza, scrive sulla base, e la revisione
  /// nuova diventa la base. Si compie quando l'esito è nella sessione.
  #save(): Promise<void> {
    if (this.#saveTimer !== undefined) this.#timers.clear(this.#saveTimer);
    this.#saveTimer = undefined;
    const run = this.#queue.enqueue(() => this.#write());
    const writing = run.finally(() => {
      if (this.#writing === writing) this.#writing = null;
    });
    this.#writing = writing;
    return writing;
  }

  async #write(): Promise<void> {
    const base = this.#base;
    if (!this.#state.dirty || this.#state.result === "conflitto" || base === null || this.#readonly() || this.#lost || this.#gone || this.deleting || this.#error !== null) return;
    const generation = this.#generation;
    const edits = this.#edits;
    this.#state.result = "in_corso";
    this.#changed();
    let bytes: Uint8Array;
    try {
      const out = await this.engine.serialize();
      bytes = out.bytes;
      this.#serializeMs = out.elapsedMs;
    } catch (error) {
      // Il motore caduto in mezzo lo riapre `#crashed`: non è un salvataggio fallito.
      if (!this.#lost && generation === this.#generation && !this.#closed) this.#failed(error);
      return;
    }
    if (generation !== this.#generation) return;
    const id = this.id;
    try {
      const written = await writeCountingEcho(this.#state, () =>
        this.#deps.port.writePackage(
          { id, base, ...(this.vault ? { vault: this.vault } : {}), open: this.open, create: false },
          bytes,
        ),
      );
      if (generation !== this.#generation) return;
      this.#base = written.revision;
      this.#conflict = null;
      this.#state.result = "ok";
      if (this.#edits === edits) {
        this.#state.dirty = false;
        if (this.#draftTimer !== undefined) this.#timers.clear(this.#draftTimer);
        this.#draftTimer = undefined;
        this.#dropDraft();
      } else {
        // La bozza di ciò che si è scritto intanto è della revisione di prima,
        // e un'apertura la metterebbe da parte: si rifà su questa.
        this.#drafted = -1;
        this.#armDraft();
      }
      this.#changed();
      this.#emit({ kind: "saved", id: this.id });
    } catch (error) {
      if (generation !== this.#generation) return;
      // Rinominato mentre la scrittura era in volo: quel nome non c'è più, e il
      // testo va subito al nuovo, senza aspettare un'altra battuta.
      if (id !== this.id && !this.#closed) return this.#write();
      this.#failed(error);
    }
  }

  #failed(error: unknown): void {
    const conflict = error instanceof DocumentPackageFailure && error.detail.kind === "conflict" ? error.detail : null;
    this.#state.result = conflict ? "conflitto" : "fallito";
    if (conflict) this.#conflict = conflict.current;
    this.#changed();
    this.#emit({ kind: "save-failed", id: this.id, error, outcome: conflict ? "conflitto" : "fallito" });
    // La bozza tiene il lavoro che il file non ha preso.
    void this.#writeDraft();
  }

  /// La bozza del documento com'è adesso, se è sporco. `true` quando ciò che
  /// non è salvato è in una bozza (o non c'è niente da proteggere).
  #writeDraft(): Promise<boolean> {
    return this.#draftQueue.enqueue(async () => {
      const base = this.#base;
      if (!this.#state.dirty) return true;
      if (base === null || this.#readonly() || this.#lost || this.#deletion === "running" || this.#error !== null) return false;
      if (this.#drafted === this.#edits) return true;
      const generation = this.#generation;
      const edits = this.#edits;
      try {
        const out = await this.engine.serialize();
        if (generation !== this.#generation) return false;
        await this.#deps.port.saveDraft(this.id, base, out.bytes, ...vaultArg(this.vault));
      } catch (error) {
        if (!this.#lost) console.warn(`documenti: la bozza di ${this.id} non si scrive`, error);
        return false;
      }
      this.#drafted = edits;
      return this.#edits === edits;
    });
  }

  /// Salvato tutto, la bozza è vecchia: si toglie nella coda delle bozze, dopo
  /// quella che fosse in volo, e solo se nel frattempo non è tornato sporco.
  #dropDraft(): void {
    void this.#draftQueue.enqueue(async () => {
      if (this.#state.dirty) return;
      this.#drafted = -1;
      try {
        await this.#deps.port.discardDraft(this.id, this.vault);
      } catch {
        // Una bozza vecchia rimasta la riconosce l'apertura dopo (base diversa).
      }
    });
  }

  /** Salva adesso; `true` se resta sporco. */
  async flush(): Promise<boolean> {
    if (this.#closed) return false;
    if (this.#state.dirty && this.#state.result !== "conflitto") await this.#save();
    else if (this.#writing) await this.#writing;
    return this.#state.dirty;
  }

  /** La bozza adesso; `true` se ciò che non è salvato è protetto. */
  async flushDraft(): Promise<boolean> {
    if (this.#draftTimer !== undefined) this.#timers.clear(this.#draftTimer);
    this.#draftTimer = undefined;
    return this.#writeDraft();
  }

  /** Se la pagina sparisse adesso si perderebbe del lavoro: `true`, e la bozza parte. */
  protectNow(): boolean {
    if (this.#closed || !this.#state.dirty || this.#drafted === this.#edits) return false;
    void this.flushDraft();
    return true;
  }

  async handleExternalChange(source: Origin): Promise<ExternalChangeResult> {
    if (consumeOwnEcho(this.#state, source)) return { kind: "echo" };
    if (this.#closed || this.#gone) return { kind: "untracked" };
    // Un file che non si apriva è cambiato: forse adesso si apre.
    if (this.#error !== null) {
      try {
        await this.retry();
      } catch {
        return { kind: "unavailable" };
      }
      return { kind: "reloaded", text: "", changed: true };
    }
    if (this.#base === null) return { kind: "untracked" };
    if (this.#state.dirty || this.#writing) {
      return { kind: "warning", cause: source.actor.kind === "watcher" ? "altra_app" : "riscrittura" };
    }
    try {
      await this.#load("reload");
    } catch {
      return { kind: "unavailable" };
    }
    return { kind: "reloaded", text: "", changed: true };
  }

  async resolveConflict(choice: ConflictChoice): Promise<ConflictResolutionResult> {
    if (this.#closed || this.#state.result !== "conflitto") return { kind: "none" };
    if (choice === "mine") {
      // La scelta è scrivere sopra il disco che il conflitto ha visto.
      if (this.#conflict !== null) this.#base = this.#conflict;
      this.#state.result = "ok";
      await this.#save();
      return { kind: "kept" };
    }
    // «Usa disco»: le modifiche si lasciano e la bozza con loro.
    this.#clearTimers();
    this.#state.dirty = false;
    this.#state.result = "ok";
    try {
      await this.#load("reload");
    } catch {
      return { kind: "discarded", reload: { kind: "unavailable" }, kept: false };
    }
    this.#dropDraft();
    return { kind: "discarded", reload: { kind: "reloaded", text: "", changed: true }, kept: false };
  }

  /// Il file è sparito: il lavoro non salvato va in bozza, e i salvataggi si
  /// fermano finché la sessione non si chiude.
  removed(): ExternalRemovalResult {
    const dirty = this.#state.dirty;
    if (this.#closed) return { kind: "removed", dirty: false };
    this.#clearTimers();
    this.#gone = true;
    // Cancellato da qui, il lavoro non salvato se ne va col file: è il gesto
    // della persona, e la bozza la toglie `delete`.
    if (dirty && !this.deleting) {
      this.#state.result = "fallito";
      void this.#writeDraft();
    }
    this.#tell({ kind: "gone" });
    this.#changed();
    return { kind: "removed", dirty };
  }

  beginDeletion(): boolean {
    if (this.gone || this.deleting) return false;
    this.#clearTimers();
    this.#deletion = "asked";
    this.#emit({ kind: "deletion-changed", id: this.id, pending: true });
    return true;
  }

  cancelDeletion(): void {
    if (this.#deletion === "asked") this.#resume();
  }

  /// La cancellazione non c'è più: chi scrive riprende, e ciò che era sporco
  /// torna in fila per il file e per la bozza.
  #resume(): void {
    this.#deletion = "no";
    if (this.#closed) return;
    if (this.#state.dirty && !this.#gone) {
      if (this.#state.result !== "conflitto") this.#scheduleSave();
      this.#armDraft();
    } else if (this.#state.dirty) {
      // Sparito da fuori mentre la persona ci ripensava: il lavoro va in bozza.
      this.#state.result = "fallito";
      void this.#writeDraft();
    }
    this.#emit({ kind: "deletion-changed", id: this.id, pending: false });
    this.#leave();
  }

  /// Cancella il file con `run`, dietro la scrittura in volo. Riuscita, la
  /// bozza se ne va e i riquadri si fermano; fallita, tutto riprende.
  async delete(run: (id: string) => Promise<void>): Promise<boolean> {
    if (!this.deleting) this.beginDeletion();
    this.#clearTimers();
    this.#deletion = "running";
    const dirty = this.#state.dirty;
    try {
      await this.#queue.enqueue(() => run(this.id));
    } catch (error) {
      this.#resume();
      throw error;
    }
    this.#state.dirty = false;
    this.#state.result = "ok";
    this.#dropDraft();
    // Detto anche quando la notizia dell'host è arrivata prima.
    if (!this.#gone) {
      this.#gone = true;
      this.#tell({ kind: "gone" });
    }
    this.#deletion = "no";
    this.#changed();
    this.#leave();
    return dirty;
  }

  /// Un riquadro se ne va. L'ultimo salva (con un tetto), mette in bozza ciò
  /// che resta, e chiude motore e chiave. Un riquadro che arriva intanto
  /// trova la sessione ancora sua.
  release(onClosed: () => void): void {
    this.#holders = Math.max(0, this.#holders - 1);
    this.#onClosed = onClosed;
    this.#leave();
  }

  /// Senza più riquadri la sessione si chiude; mentre si cancella aspetta
  /// l'esito, che può ancora ridarle il lavoro da salvare.
  #leave(): void {
    if (this.#holders > 0 || this.#closing || this.#closed || this.deleting) return;
    this.#closing = this.#settle().then(() => {
      this.#closing = null;
      if (this.#holders > 0 || this.#closed || this.deleting) return;
      this.close();
      this.#onClosed();
    });
  }

  async #settle(): Promise<void> {
    await this.#ready.catch(() => {});
    if (this.#state.dirty || this.#writing) {
      const saved = this.flush().then((dirty) => !dirty, () => false);
      const ok = await Promise.race([saved, delay(this.#timers, PACKAGE_CLOSE_WAIT_MS).then(() => false)]);
      if (!ok && this.#state.dirty) await this.flushDraft();
    }
  }

  /** Chiude subito: motore, timer, chiave. */
  close(): void {
    if (this.#closed) return;
    this.#closed = true;
    this.#clearTimers();
    this.#listeners.clear();
    this.engine.dispose();
    void this.#deps.port.documentClosed(this.open, this.vault).catch(() => {});
  }
}

/// Il registro delle sessioni del pacchetto, per id del documento. È il
/// `PackageCompanion` che la collezione delle sessioni interroga.
export class PackageSessions<E extends PackageEngine> implements PackageCompanion {
  readonly #deps: PackageSessionsDeps<E>;
  readonly #sessions = new Map<string, PackageSession<E>>();
  /** Chi si sta cancellando, col nome di quando è stato chiesto: una rinomina in mezzo non lo perde. */
  readonly #deleting = new Map<string, PackageSession<E>>();
  #emit: (event: DocumentSessionEvent) => void = () => {};

  constructor(deps: PackageSessionsDeps<E>) {
    this.#deps = deps;
  }

  /** Chi riceve gli eventi della shell (la collezione, quando si aggancia). */
  connect(emit: (event: DocumentSessionEvent) => void): void {
    this.#emit = emit;
  }

  /** Il prestito di `id` per un riquadro: la sessione nasce col primo. */
  acquire(id: string): PackageLease<E> {
    let session = this.#sessions.get(id);
    if (!session || session.closed) {
      session = new PackageSession(id, this.#deps, (event) => this.#emit(event));
      this.#sessions.set(id, session);
    }
    session.hold();
    const owner = session;
    let released = false;
    return {
      engine: owner.engine,
      id: () => owner.id,
      get ready() { return owner.ready; },
      error: () => owner.error(),
      retry: () => owner.retry(),
      meta: () => owner.meta(),
      notice: () => owner.notice(),
      saveState: () => owner.saveState(),
      gone: () => owner.gone,
      edited: (pane) => owner.edited(pane),
      subscribe: (listener) => owner.subscribe(listener),
      release: () => {
        if (released) return;
        released = true;
        owner.release(() => {
          if (this.#sessions.get(owner.id) === owner) this.#sessions.delete(owner.id);
        });
      },
    };
  }

  /** Un documento nuovo del vault coi byte di un pacchetto (la copia `.docx` di un formato di prima), sotto una chiave sua. */
  async createCopy(id: string, bytes: Uint8Array): Promise<void> {
    const vault = this.#deps.vault();
    const open = (this.#deps.openKey ?? newOpenKey)();
    await this.#deps.port.writePackage({ id, base: "0", ...(vault ? { vault } : {}), open, create: true }, bytes);
  }

  has(id: string): boolean {
    return this.#sessions.has(id);
  }

  isDirty(id: string): boolean {
    return this.#sessions.get(id)?.dirty === true;
  }

  dirtyIds(): string[] {
    return [...this.#sessions].filter(([, session]) => session.dirty).map(([id]) => id);
  }

  saveState(id: string): SaveState | null {
    return this.#sessions.get(id)?.saveState() ?? null;
  }

  saveStates(): (SaveState | null)[] {
    return [...this.#sessions.values()].map((session) => session.saveState());
  }

  async flush(id: string): Promise<boolean> {
    return (await this.#sessions.get(id)?.flush()) ?? false;
  }

  async flushAll(): Promise<string[]> {
    const sessions = [...this.#sessions.values()];
    const dirty = await Promise.all(sessions.map((session) => session.flush()));
    return sessions.filter((_, i) => dirty[i]).map((session) => session.id);
  }

  async flushBeforeClose(): Promise<string[]> {
    const unprotected: string[] = [];
    for (const session of this.#sessions.values()) {
      if (!await session.flush()) continue;
      if (!await session.flushDraft()) unprotected.push(session.id);
    }
    return unprotected;
  }

  protectNow(): string[] {
    return [...this.#sessions.values()].filter((session) => session.protectNow()).map((session) => session.id);
  }

  handleExternalChange(id: string, source: Origin): Promise<ExternalChangeResult> | null {
    return this.#sessions.get(id)?.handleExternalChange(source) ?? null;
  }

  resolveConflict(id: string, choice: ConflictChoice): Promise<ConflictResolutionResult> | null {
    return this.#sessions.get(id)?.resolveConflict(choice) ?? null;
  }

  rename(from: string, to: string): void {
    const session = this.#sessions.get(from);
    if (!session || from === to) return;
    this.#sessions.delete(from);
    session.renamed(to);
    this.#sessions.set(to, session);
  }

  removed(id: string): ExternalRemovalResult | null {
    return this.#sessions.get(id)?.removed() ?? null;
  }

  beginDeletion(id: string): boolean {
    const session = this.#sessions.get(id);
    if (!session?.beginDeletion()) return false;
    this.#deleting.set(id, session);
    return true;
  }

  cancelDeletion(id: string): void {
    const session = this.#deleting.get(id) ?? this.#sessions.get(id);
    session?.cancelDeletion();
    if (session && !session.deleting) this.#forgetDeletion(session);
  }

  isDeletionPending(id: string): boolean {
    return (this.#deleting.get(id) ?? this.#sessions.get(id))?.deleting === true;
  }

  delete(id: string, run: (id: string) => Promise<void>): Promise<boolean> | null {
    const session = this.#deleting.get(id) ?? this.#sessions.get(id);
    if (!session || session.closed) return null;
    this.#deleting.set(id, session);
    return session
      .delete(run)
      .then((dirty) => {
        // Il nome è libero: un file nuovo con lo stesso nome ha la sua sessione.
        if (this.#sessions.get(session.id) === session) this.#sessions.delete(session.id);
        return dirty;
      })
      .finally(() => this.#forgetDeletion(session));
  }

  #forgetDeletion(session: PackageSession<E>): void {
    for (const [name, owner] of [...this.#deleting]) if (owner === session) this.#deleting.delete(name);
  }

  closeAll(): string[] {
    const dirty = this.dirtyIds();
    this.#deleting.clear();
    for (const session of this.#sessions.values()) session.close();
    this.#sessions.clear();
    return dirty;
  }
}
