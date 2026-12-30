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
//   più nuova del file: si apre lei, sporca. Quella di un'altra revisione si
//   apre sulla sua base, e il primo salvataggio trova il conflitto; se il file
//   ha già quei byte si toglie, e se è di sola lettura resta dov'è e si dice;
// - le aperture vanno una per volta, e un motore caduto lo riapre un giro
//   solo. Si riparte da ciò che la persona stava scrivendo (l'ultima copia, o
//   la bozza): il disco dice soltanto se è a posto, da salvare o in conflitto.
//   Il file prende il suo posto solo a documento pulito, e lo si guarda subito
//   prima di sostituirlo;
// - un file che non si apre resta detto (`error`, l'evento `failed`) e non si
//   scrive: si riprova quando la persona lo chiede (`retry`) o quando il file
//   cambia sul disco;
// - una cancellazione chiesta da qui ferma la scrittura e i salvataggi finché
//   non riesce (e la bozza se ne va con il file) o non si annulla (e tutto
//   riprende);
// - l'ultimo riquadro che se ne va salva, con un tetto; ciò che non si salva
//   va in bozza, poi motore e chiave si chiudono;
// - un comando dato e non ancora eseguito dal motore conta come una modifica
//   (`PackageLease.command`): il documento non si dice salvato, e chi salva o
//   chiude lo aspetta come le scritture in viaggio degli altri editor
//   (`document-session-held.ts`). Il motore che tace vale come un host che tace.
import type { Origin } from "../host/contract";
import {
  DocumentPackageFailure,
  type DocumentPackagePort,
  type PackageMeta,
  type ReadPackage,
} from "../host/contract-documents";
import { t } from "../i18n/strings";
import { Queue } from "../ui/race";
import type {
  ConflictChoice,
  ConflictResolutionResult,
  DiskReloadResult,
  DocumentSessionEvent,
  ExternalChangeResult,
  ExternalRemovalResult,
  PackageCompanion,
  ReloadResult,
} from "./document-session-contract";
import { HeldText, inTime, LEAVE_WAIT_MS, type Closing, type HeldRefusal } from "./document-session-held";
import { newOpenKey } from "./open-key";
import { consumeOwnEcho, stateOf, writeCountingEcho, type Outcome, type SaveState } from "./saving";

/** Il salvataggio più presto dopo l'ultima modifica, e il più tardi. */
export const PACKAGE_SAVE_MS = { min: 400, max: 5_000 } as const;
/** La bozza più presto dopo la prima modifica non messa in bozza. */
export const PACKAGE_DRAFT_MIN_MS = 1_000;
/** Quanto l'ultimo riquadro che chiude aspetta il salvataggio prima della bozza. */
export const PACKAGE_CLOSE_WAIT_MS = 5_000;

/** Oltre, i byte dell'ultima copia non si tengono: dopo un guasto si rilegge l'host, senza ridare niente. */
const PACKAGE_KEEP_BYTES = 16 * 1024 * 1024;

/** Le porte dell'host che la sessione usa: il pacchetto, le bozze, la chiave. */
export interface PackageSessionPort extends DocumentPackagePort {
  discardDraft(id: string, vault?: string | null): Promise<void>;
  documentClosed(open: string, vault?: string | null): Promise<void>;
}

/** Il motore di un documento, per quel che serve a salvare. */
export interface PackageEngine {
  /** Apre il documento da questi byte; riaperto, sostituisce quello di prima. */
  open(bytes: Uint8Array, meta: PackageMeta): Promise<void>;
  /** I byte del documento com'è adesso, quanto ci è voluto, e il numero di questa copia (`reopen`). */
  serialize(): Promise<{ readonly bytes: Uint8Array; readonly elapsedMs: number; readonly copy?: number }>;
  /** Il numero dell'ultima copia: quella da cui si è aperto, o l'ultima serializzata. */
  readonly copy?: number;
  /** Dopo un guasto: riapre la copia `copy` e ci ridà ciò che sa rifare di quanto era arrivato dopo. */
  reopen?(bytes: Uint8Array, meta: PackageMeta, copy: number): Promise<PackageReopened>;
  dispose(): void;
}

/** Com'è andata una riapertura dopo un guasto. */
export interface PackageReopened {
  /** Il documento ha qualcosa in più della copia. */
  readonly changed: boolean;
  /** Ciò che il motore aveva eseguito c'è tutto. */
  readonly whole: boolean;
}

/** L'ultima copia del documento che la sessione può ridare al motore. */
interface KeptCopy {
  readonly copy: number;
  /** I suoi byte; `null` se sono quelli letti dall'host, che li ha ancora. */
  readonly bytes: Uint8Array | null;
  /** Letta dalla bozza e non dal file. */
  readonly draft: boolean;
}

/** Da che cosa si apre il documento. */
interface Source {
  readonly bytes: Uint8Array;
  /** La revisione da cui questo testo discende: se il disco ne ha un'altra, è in conflitto. */
  readonly base: string;
  /** Ha qualcosa che il file non ha. */
  readonly dirty: boolean;
  /** È la copia che il motore di prima conosce: ci si può ridare la battitura dopo. */
  readonly kept: KeptCopy | null;
  readonly draft: boolean;
  /** C'è una bozza di un'altra revisione, che resta da parte. */
  readonly aside?: true;
  /** La bozza è sotto un nome di prima, o di una base di prima: si rifà. */
  readonly elsewhere?: true;
}

const sameBytes = (a: Uint8Array, b: Uint8Array): boolean =>
  a.byteLength === b.byteLength && a.every((byte, i) => byte === b[i]);

/** Quante volte di fila un motore appena riaperto può cadere, prima di fermarsi e dirlo. */
const MAX_FALLS = 3;

/** Ciò che la sessione dice del documento oltre al salvataggio. */
export type PackageNotice =
  /** Aperto dalla bozza: le modifiche non salvate sono tornate. */
  | "recovered"
  /** Il motore è caduto e il documento si è riaperto dall'ultima copia. */
  | "crashed"
  /** Di un documento che non si scrive, una bozza di un'altra revisione resta da parte. */
  | "draft-kept";

export type PackageSessionEvent =
  /** Il motore ha di nuovo il documento (riletto da fuori, dopo un guasto o riprovando): si rimisura. */
  | {
      readonly kind: "reopened";
      /** Dopo un guasto non è tornato tutto: i posti di prima indicano un altro testo. */
      readonly moved?: true;
    }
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
  /**
   * Un comando che può cambiare il documento è stato dato: la sessione lo conta
   * finché non si chiama ciò che ritorna, dopo `edited` se l'ha cambiato. Vale
   * anche per un riquadro che si sta chiudendo.
   */
  command(): () => void;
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

interface PackageSessionDeps<E extends PackageEngine> extends PackageSessionsDeps<E> {
  /** `true` se un altro documento è aperto sotto questo nome. */
  readonly taken: (id: string) => boolean;
  /** Il segno con cui il registro ricorda chi ha avuto un nome. */
  readonly owner: object;
  /** `true` se dopo questa sessione il nome l'ha avuto un'altra, anche già chiusa: file, bozza e notizie sono sue. */
  readonly passed: (id: string) => boolean;
}

/// Un nome vale nel suo vault: lo stesso in un altro è un altro documento.
const nameIn = (vault: string | null, id: string): string => `${vault ?? ""}\0${id}`;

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
  readonly #deps: PackageSessionDeps<E>;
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
  /** I nomi che questo documento aveva da sporco: può restarci una bozza di questo lavoro, tolta solo quando è al sicuro altrove. */
  readonly #leftDrafts = new Set<string>();
  #serializeMs = 0;
  /** Cresce a ogni apertura del motore: un esito di prima non tocca il documento di adesso. */
  #generation = 0;
  #saveTimer: unknown = undefined;
  #draftTimer: unknown = undefined;
  #writing: Promise<void> | null = null;
  #holders = 0;
  /** La base di prima di «Tieni la mia», finché la bozza non è rifatta o il file scritto. */
  #chosenOver: string | null = null;
  #closing: Promise<void> | null = null;
  #closed = false;
  /**
   * Il documento non è nel motore e un'apertura già in fila ce lo rimette: ciò
   * che fallisce adesso è il guasto, non il disco. Lo scioglie solo `#back`.
   */
  #lost = false;
  /** Le aperture, una per volta. */
  readonly #openings = new Queue();
  /** Le cadute di fila senza che il motore abbia fatto niente di utile. */
  #falls = 0;
  /** Perché il documento non è nel motore: con un errore non si salva e non si mette in bozza. */
  #error: unknown = null;
  /** Il file è sparito: niente più salvataggi, soltanto bozze. */
  #gone = false;
  /** Si sta cancellando da qui: `asked` finché la persona conferma, `running` mentre l'host cancella. */
  #deletion: "no" | "asked" | "running" = "no";
  #onClosed: () => void = () => {};
  /** I comandi dati e non ancora eseguiti, e quanti se ne sono dati in tutto. */
  #commands = 0;
  #given = 0;
  /** Le serializzazioni che il motore sta facendo, e quante ne ha finite. */
  #serializing = 0;
  #serialized = 0;
  /** Il conto di modifiche che l'ultima serializzazione riuscita contiene. */
  #served = -1;
  /** Che cosa aveva il motore appena caduto, finché non si riapre. */
  #fell: {
    readonly commands: boolean;
    readonly edits: boolean;
    /** Nessuna copia ha tutto: né i byte in memoria, né la bozza. */
    readonly alone: boolean;
  } | null = null;
  /**
   * Il documento non si è riaperto, e manca della battitura che solo il motore
   * ricorda («Riprova» può ridarla): chi chiude lo sa una volta.
   */
  #missing: "no" | "untold" | "told" = "no";
  /** Quante volte il motore è caduto portandosi via delle modifiche. */
  #losses = 0;
  /** L'ultima copia, e i numeri di quelle che sono nel file e nella bozza. */
  #kept: KeptCopy | null = null;
  #fileCopy: number | null = null;
  #draftCopy: number | null = null;
  /** Chi aspetta il motore (`#until`). */
  readonly #waiting = new Set<() => void>();
  /** Ciò che il motore non ha ancora dato, con le regole di chi chiude degli altri editor. */
  readonly #held = new HeldText([{
    id: "motore",
    sync: () => {},
    inFlight: { any: () => this.#busy(), landed: () => this.#landed(), mark: () => String(this.#given) },
  }], () => {});

  constructor(id: string, deps: PackageSessionDeps<E>, emit: (event: DocumentSessionEvent) => void) {
    this.id = id;
    this.vault = deps.vault();
    this.open = (deps.openKey ?? newOpenKey)();
    this.#deps = deps;
    this.#timers = deps.timers ?? realTimers;
    this.#emit = emit;
    this.engine = deps.engine({ crashed: () => this.#crashed() });
    this.#ready = this.#load("open").then(() => {});
    // Un'apertura fallita la dice `ready` a chi la aspetta; qui non resta appesa.
    this.#ready.catch(() => {});
  }

  get ready(): Promise<void> { return this.#ready; }
  error(): unknown { return this.#error; }

  retry(): Promise<void> {
    if (this.#closed || this.#gone || this.#error === null) return this.#ready;
    this.#error = null;
    this.#lost = true;
    this.#falls = 0;
    this.#ready = this.#load("retry").then(() => {});
    this.#ready.catch(() => {});
    this.#tell({ kind: "opening" });
    return this.#ready;
  }

  get dirty(): boolean { return this.#state.dirty || this.#commands > 0; }
  get holders(): number { return this.#holders; }
  get closed(): boolean { return this.#closed; }
  get gone(): boolean { return this.#gone || this.#closed; }
  get owner(): object { return this.#deps.owner; }
  get deleting(): boolean { return this.#deletion !== "no"; }
  meta(): PackageMeta | null { return this.#meta; }
  notice(): PackageNotice | null { return this.#notice; }
  saveState(): SaveState | null { return this.#closed ? null : stateOf({ dirty: this.dirty, result: this.#state.result }); }

  hold(): void {
    this.#holders += 1;
  }

  subscribe(listener: (event: PackageSessionEvent) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  renamed(to: string): void {
    const from = this.id;
    this.id = to;
    if (this.#state.dirty) {
      this.#leftDrafts.add(from);
      // Un documento pulito che torna a un nome di prima ha ancora lì la bozza vecchia da togliere.
      this.#leftDrafts.delete(to);
      this.#drafted = -1;
      this.#draftCopy = null;
      if (!this.#closed) this.#armDraft();
    }
    this.#tell({ kind: "renamed" });
    // Un salvataggio fallito sul nome di prima si riprova sul nuovo.
    if (this.#state.dirty && this.#state.result === "fallito" && !this.#closed && !this.#gone) this.#scheduleSave();
  }

  /** Un altro documento ha preso questo nome: le bozze là non sono più nostre. */
  forgetName(id: string): void {
    this.#leftDrafts.delete(id);
  }

  #tell(event: PackageSessionEvent): void {
    for (const listener of [...this.#listeners]) listener(event);
  }

  #changed(): void {
    this.#tell({ kind: "state" });
    this.#emit({ kind: "changed", id: this.id });
  }

  /// Legge il file (e la bozza, se serve) e apre il documento nel motore, dopo
  /// le aperture già chieste. `retry` è un'apertura come la prima, di un
  /// documento che i riquadri mostrano già come illeggibile. `false`: non si è
  /// sostituito niente, perché intanto si è scritto, il motore è caduto, o a
  /// `keeps` la revisione letta va bene com'è.
  #load(cause: "open" | "reload" | "crash" | "retry", keeps?: (revision: string) => boolean): Promise<boolean> {
    return this.#openings.enqueue(async () => {
      /** Da qui in poi il motore non ha più il documento di prima. */
      let replacing = cause !== "reload";
      try {
        return await this.#read(cause, () => (replacing = true), keeps);
      } catch (error) {
        // Una rilettura che non legge il file lascia a schermo il documento di
        // prima. Un motore caduto mentre apriva lo riapre il giro di `#crashed`,
        // già in fila; se era quel giro, o «Riprova», ci si ferma e lo si dice.
        const last = cause === "crash" || cause === "retry";
        if (!this.#closed && (last || (replacing && !this.#lost))) this.#broken(error, cause === "crash");
        throw error;
      }
    });
  }

  #broken(error: unknown, crashed: boolean): void {
    this.#error = error ?? new Error(`${this.id} non si apre`);
    if (this.#fell?.alone) this.#missing = "untold";
    this.#back(false);
    this.#tell({ kind: "failed", error: this.#error });
    if (!crashed) return;
    this.#state.result = "fallito";
    this.#changed();
    // Ciò che solo la memoria ha va al sicuro adesso, non quando si chiude.
    void this.#writeDraft();
  }

  async #read(cause: "open" | "reload" | "crash" | "retry", replacing: () => void, keeps?: (revision: string) => boolean): Promise<boolean> {
    if (cause === "crash") {
      if (this.#falls > MAX_FALLS) throw new Error(t("document.engine_lost"));
      // Una scrittura già serializzata finisce prima: i suoi byte sono
      // nell'host, e la rilettura deve vederla, o la base resterebbe quella di
      // prima. Anche la bozza in volo finisce, o si toglie.
      await this.#writing;
      await this.#draftQueue.enqueue(async () => {});
    }
    const edits = this.#edits;
    const read = await this.#deps.port.readPackage(this.id, this.open, ...vaultArg(this.vault));
    if (keeps?.(read.revision)) return false;
    let notice: PackageNotice | null = cause === "crash" ? "crashed" : null;
    let from: Source = { bytes: read.bytes, base: read.revision, dirty: false, kept: null, draft: false };
    if (cause === "reload") {
      // Riletto da fuori a buffer pulito, la bozza non c'entra: il disco è
      // nuovo. Pulito dev'esserlo adesso, che si sostituisce: ciò che si è
      // scritto mentre si leggeva resta, e il file diventa un avviso.
      if (this.#commands > 0) await inTime(this.#until(() => this.#commands === 0)).catch(() => {});
      if (this.#lost || this.#commands > 0 || this.#state.dirty || this.#edits !== edits) return false;
    } else {
      from = await this.#writtenBefore(read);
      if (from.aside) notice ??= "draft-kept";
      else if (from.draft) notice ??= "recovered";
    }
    if (this.#closed) return false;
    replacing();
    this.#generation += 1;
    let again: PackageReopened | null = null;
    if (from.kept) again = await this.engine.reopen!(from.bytes, read.meta, from.kept.copy);
    else await this.engine.open(from.bytes, read.meta);
    if (this.#closed) return false;
    let whole = again?.whole === true;
    if (from.base !== read.revision && !from.dirty && !again?.changed) {
      // La copia non aveva niente in più del file di allora, e la battitura dopo
      // non è tornata: non c'è niente da mettere in conflitto, vale il disco.
      from = { bytes: read.bytes, base: read.revision, dirty: false, kept: null, draft: false };
      whole = false;
      await this.engine.open(from.bytes, read.meta);
      if (this.#closed) return false;
    }
    this.#opened(from, read, notice, again?.changed === true, whole);
    if (cause !== "open") this.#tell(whole || cause === "reload" ? { kind: "reopened" } : { kind: "reopened", moved: true });
    this.#changed();
    if (this.#state.dirty) {
      if (this.#state.result !== "conflitto") this.#scheduleSave();
      if (this.#drafted !== this.#edits) this.#armDraft();
    }
    return true;
  }

  /// Ciò che la persona stava scrivendo, o ciò che il disco ha se non c'è altro.
  async #writtenBefore(read: ReadPackage): Promise<Source> {
    const base = this.#base;
    const kept = this.engine.reopen ? this.#kept : null;
    const same = read.revision === base;
    if (base !== null && kept?.bytes && (same || this.#state.dirty)) {
      return { bytes: kept.bytes, base, dirty: this.#state.dirty && kept.copy !== this.#fileCopy, kept, draft: false };
    }
    const readDraft = async (name: string) => {
      try {
        return await this.#deps.port.readDraftPackage(name, ...vaultArg(this.vault));
      } catch (error) {
        // Una bozza che non si legge l'host la mette da parte: il file si apre.
        console.warn(`documenti: la bozza di ${name} non si legge`, error);
        return null;
      }
    };
    const draft = await readDraft(this.id);
    // Di un'altra revisione vale solo quella che si stava scrivendo qui.
    if (draft && (draft.base === read.revision || (draft.base === base && this.#state.dirty))) {
      return { bytes: draft.bytes, base: draft.base, dirty: true, kept: base !== null && draft.base === base && kept?.draft ? kept : null, draft: true };
    }
    // «Tieni la mia» ha cambiato la base e la bozza è ancora di quella di prima:
    // è lo stesso lavoro, e la scelta vale. Va riscritta sulla base di adesso.
    if (draft && base !== null && this.#state.dirty && draft.base === this.#chosenOver) {
      return { bytes: draft.bytes, base, dirty: true, kept: null, draft: true, elsewhere: true };
    }
    if (draft && base === null && read.meta.readonly == null) {
      // Il file è cambiato a documento chiuso: il lavoro rimasto si riapre sulla
      // sua base, e il primo salvataggio trova il conflitto. Se il file ha già
      // quei byte era salvato, e la bozza si toglie.
      if (!sameBytes(draft.bytes, read.bytes)) return { bytes: draft.bytes, base: draft.base, dirty: true, kept: null, draft: true };
      this.#dropDraft();
      return { bytes: read.bytes, base: read.revision, dirty: false, kept: null, draft: false };
    }
    if (base !== null && this.#state.dirty) {
      for (const name of [...this.#leftDrafts].reverse()) {
        if (name === this.id || this.#deps.taken(name)) continue;
        const left = await readDraft(name);
        if (left && (left.base === base || left.base === this.#chosenOver)) {
          return {
            bytes: left.bytes,
            base,
            dirty: true,
            kept: left.base === base && kept?.draft ? kept : null,
            draft: true,
            elsewhere: true,
          };
        }
      }
    }
    return {
      bytes: read.bytes,
      base: read.revision,
      dirty: false,
      kept: same && kept && !kept.draft && !kept.bytes ? kept : null,
      draft: false,
      ...(draft ? { aside: true } : {}),
    };
  }

  /// Il documento è nel motore: da qui la sessione è la sua.
  #opened(from: Source, read: ReadPackage, notice: PackageNotice | null, more: boolean, whole: boolean): void {
    const conflict = from.base !== read.revision;
    const { copy } = this.engine;
    const drafted = !from.elsewhere && (from.draft || (from.kept !== null && from.kept.copy === this.#draftCopy));
    this.#kept = copy === undefined ? null : { copy, bytes: from.kept?.bytes ?? null, draft: from.draft };
    this.#fileCopy = copy === undefined || from.dirty || conflict ? null : copy;
    this.#draftCopy = copy === undefined || !drafted ? null : copy;
    if (more) this.#edits += 1;
    // I byte tenuti sono il documento di adesso, se non ci si è ridato niente.
    this.#served = this.#kept?.bytes && !more ? this.#edits : -1;
    this.#missing = "no";
    this.#ready = Promise.resolve();
    // Una copia tenuta qui, o la battitura ridata, può non essere nella bozza: la si rifà.
    this.#drafted = drafted && !more ? this.#edits : -1;
    this.#back(whole);
    this.#error = null;
    this.#base = from.base;
    this.#meta = read.meta;
    this.#notice = notice;
    this.#state.dirty = from.dirty || more;
    // Un conflitto che la persona vedeva resta suo da risolvere; uno nuovo lo
    // trova il salvataggio, e lo dice come sempre.
    this.#state.result = conflict && this.#state.result === "conflitto" ? "conflitto" : "ok";
    this.#conflict = conflict ? read.revision : null;
  }

  /// Il guasto è finito, bene o male: il solo posto che lo dice. `whole`: è
  /// tornato tutto. Se no conta come una perdita ciò che è mancato: un comando
  /// senza risposta, o delle modifiche che la copia non aveva.
  #back(whole: boolean): void {
    const fell = this.#fell;
    this.#fell = null;
    if (fell && (fell.commands || (fell.edits && !whole))) this.#losses += 1;
    this.#lost = false;
    this.#wake();
  }

  /// Il worker è caduto: ciò che teneva dopo l'ultima copia non c'è più. Se lo
  /// si stava già riaprendo, quel giro se ne accorge da sé.
  #crashed(): void {
    if (this.#closed || this.#lost) return;
    this.#lost = true;
    this.#falls += 1;
    const commands = this.#commands > 0;
    const edits = this.#state.dirty && this.#drafted !== this.#edits;
    this.#fell = { commands, edits, alone: commands || (edits && (this.#served !== this.#edits || !this.#kept?.bytes)) };
    this.#clearTimers();
    void this.#load("crash").catch((error: unknown) => {
      if (!this.#closed) console.warn(`documenti: ${this.id} non si riapre dopo il guasto del motore`, error);
    });
  }

  #readonly(): boolean {
    return this.#meta?.readonly != null;
  }

  /// Un comando dato al motore, fino a quando ciò che ritorna dice che è finito.
  /// Un documento che non si scrive non ha niente da aspettare.
  command(): () => void {
    if (this.#readonly()) return () => {};
    this.#given += 1;
    this.#commands += 1;
    if (this.#commands === 1 && !this.#state.dirty) this.#changed();
    let done = false;
    return () => {
      if (done) return;
      done = true;
      this.#commands -= 1;
      if (!this.#lost) this.#falls = 0;
      if (this.#commands > 0) return;
      this.#wake();
      if (!this.#state.dirty && !this.#closed) this.#changed();
    };
  }

  #wake(): void {
    const waiting = [...this.#waiting];
    this.#waiting.clear();
    for (const wake of waiting) wake();
  }

  /// Quando `done` è vero, o la sessione si chiude.
  async #until(done: () => boolean): Promise<void> {
    while (!done() && !this.#closed) await new Promise<void>((resolve) => this.#waiting.add(resolve));
  }

  /// I byte del documento, contando chi li sta aspettando. Se la copia tenuta è
  /// già quella di adesso, è lei.
  async #serialize(): ReturnType<PackageEngine["serialize"]> {
    const edits = this.#edits;
    if (this.#kept?.bytes && this.#served === edits && this.#commands === 0 && !this.#lost) {
      return { bytes: this.#kept.bytes, elapsedMs: this.#serializeMs, copy: this.#kept.copy };
    }
    this.#serializing += 1;
    this.#wake();
    try {
      const generation = this.#generation;
      const out = await this.engine.serialize();
      if (generation === this.#generation && !this.#lost) {
        this.#falls = 0;
        this.#served = edits;
        this.#serializeMs = out.elapsedMs;
        if (out.copy !== undefined) {
          this.#kept = out.bytes.byteLength > PACKAGE_KEEP_BYTES ? null : { copy: out.copy, bytes: out.bytes, draft: false };
        }
      }
      return out;
    } finally {
      this.#serializing -= 1;
      this.#serialized += 1;
      this.#wake();
    }
  }

  /// Il motore deve ancora qualcosa: dei comandi, i byte, il documento riaperto.
  #busy(): boolean {
    return !this.#closed && (this.#commands > 0 || this.#serializing > 0 || (this.#lost && this.#state.dirty));
  }

  /// Chiede al motore i byte che non ha ancora dato. Solo a lui: scriverli è di
  /// chi salva, e un disco fermo non è un motore che tace.
  #ask(): void {
    if (this.#serializing > 0 || this.#commands > 0 || this.#lost || this.#error !== null || !this.#state.dirty || this.#served === this.#edits) return;
    void this.#serialize().catch(() => {});
  }

  /// Quando il motore ha eseguito ciò che gli si è chiesto e ha dato i byte.
  /// Rifiuta se intanto è caduto con delle modifiche.
  async #landed(): Promise<void> {
    const losses = this.#losses;
    await this.#until(() => this.#commands === 0 && !this.#serializing && !this.#lost);
    this.#ask();
    await this.#until(() => !this.#serializing && !this.#lost);
    if (this.#losses === losses) return;
    this.#tellMissing();
    throw new Error(t("document.engine_lost"));
  }

  /// `true` la prima volta che lo si chiede, se della battitura manca da ogni copia.
  #tellMissing(): boolean {
    if (this.#missing !== "untold") return false;
    this.#missing = "told";
    return true;
  }

  /// Aspetta `work` finché il motore risponde; `false` se tace troppo a lungo.
  /// L'host, che scrive, si aspetta quanto serve.
  async #whileAnswering(work: Promise<unknown>): Promise<boolean> {
    let done = false;
    const end = (): void => {
      done = true;
      this.#wake();
    };
    work.then(end, end);
    while (!done && !this.#closed) {
      if (this.#serializing === 0) {
        await this.#until(() => done || this.#serializing > 0);
        continue;
      }
      const before = this.#serialized;
      try {
        await inTime(this.#until(() => done || this.#serialized > before));
      } catch {
        return false;
      }
    }
    return true;
  }

  /// Fa finire al motore ciò che ha in mano e gli chiede i byte, e dice perché
  /// se qualcosa è rimasto fuori: la porta di chi chiude (`HeldText.record`).
  async recordHeld(ms?: number, closing?: Closing): Promise<string | null> {
    if (this.#closed) return null;
    this.#ask();
    const reason = await this.#held.record({ text: () => "", accepted: () => this.#edits }, ms, closing);
    return reason ?? (this.#tellMissing() ? t("document.engine_lost") : null);
  }

  writesInFlight(closing?: Closing): boolean {
    return this.#busy() && !closing?.leaves(this.#held);
  }

  /// Chi chiude lascia ciò che questo motore non ha dato: non risponde.
  #left(closing?: Closing): boolean {
    return this.#busy() && closing?.leaves(this.#held) === true;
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
    if (this.#closed || !this.#state.dirty || this.#state.result === "conflitto" || base === null || this.#readonly() || this.#lost || this.#gone || this.deleting || this.#error !== null) return;
    const generation = this.#generation;
    const edits = this.#edits;
    this.#state.result = "in_corso";
    this.#changed();
    let bytes: Uint8Array;
    let copy: number | undefined;
    try {
      const out = await this.#serialize();
      ({ bytes, copy } = out);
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
      if (generation !== this.#generation || this.#passed()) return;
      this.#base = written.revision;
      this.#chosenOver = null;
      this.#fileCopy = copy ?? null;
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
        this.#draftCopy = null;
        if (!this.#closed) this.#armDraft();
      }
      this.#changed();
      this.#emit({ kind: "saved", id: this.id });
    } catch (error) {
      if (generation !== this.#generation || this.#passed()) return;
      // Rinominato mentre la scrittura era in volo: quel nome non c'è più, e il
      // testo va subito al nuovo, senza aspettare un'altra battuta.
      if (id !== this.id && !this.#closed) return this.#write();
      this.#failed(error);
    }
  }

  /// Chiusa o col file sparito, e il documento riaperto da un'altra sessione: ciò
  /// che finisce adesso non è più affare suo, e la bozza sul disco può essere più nuova.
  #passed(): boolean {
    return this.gone && this.#deps.passed(this.id);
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
    const write = async (): Promise<boolean> => {
      const base = this.#base;
      if (!this.#state.dirty) return true;
      if (base === null || this.#readonly() || this.#deletion === "running") return false;
      if (this.#lost || this.#error !== null) return await this.#draftKept(base) && !this.#lost;
      if (this.#drafted === this.#edits) return true;
      const generation = this.#generation;
      const edits = this.#edits;
      try {
        const out = await this.#serialize();
        if (generation !== this.#generation || this.#passed()) return false;
        const id = this.id;
        await this.#deps.port.saveDraft(id, base, out.bytes, ...vaultArg(this.vault));
        // Rinominato mentre la bozza era in volo: è andata al nome di prima, e si rifà sul nuovo.
        if (generation === this.#generation && id !== this.id) return this.#closed ? false : await write();
        // Un salvataggio arrivato intanto ha cambiato la base: questa bozza è
        // già della revisione di prima, e si rifà.
        if (generation === this.#generation && base !== this.#base) {
          // Dopo un secondo «Tieni la mia» è questa la base che la bozza ha.
          if (this.#chosenOver !== null) this.#chosenOver = base;
          return await write();
        }
        if (generation === this.#generation) {
          this.#draftCopy = out.copy ?? null;
          this.#chosenOver = null;
        }
        this.#draftNet("draft-restored");
      } catch (error) {
        if (!this.#lost) this.#draftNet("draft-blind", error);
        return false;
      }
      this.#drafted = edits;
      await this.#dropLeftDrafts();
      return !this.dirty || this.#drafted === this.#edits;
    };
    return this.#draftQueue.enqueue(write);
  }

  /// La copia in memoria, se ha modifiche che né il file né la bozza hanno.
  #onlyHere(): (KeptCopy & { readonly bytes: Uint8Array }) | null {
    const kept = this.#kept;
    if (!this.#state.dirty || !kept?.bytes || kept.copy === this.#fileCopy || kept.copy === this.#draftCopy) return null;
    return { ...kept, bytes: kept.bytes };
  }

  /// L'esito di ogni bozza, per l'avviso della shell: la collezione, che lo tiene
  /// insieme a quello delle note, lo passa solo quando cambia.
  #draftNet(kind: "draft-blind" | "draft-restored", error?: unknown): void {
    if (kind === "draft-blind") console.warn(`documenti: la bozza di ${this.id} non si scrive`, error);
    if (!this.#closed) this.#emit({ kind, id: this.id });
  }

  /// Senza il motore: in bozza ci va la copia in memoria. `false` se non si scrive.
  async #draftKept(base: string): Promise<boolean> {
    const kept = this.#onlyHere();
    if (!kept) return true;
    const id = this.id;
    try {
      await this.#deps.port.saveDraft(id, base, kept.bytes, ...vaultArg(this.vault));
    } catch (error) {
      this.#draftNet("draft-blind", error);
      return false;
    }
    if (id !== this.id) return this.#closed ? false : this.#draftKept(base);
    this.#draftNet("draft-restored");
    if (this.#kept?.copy === kept.copy) this.#draftCopy = kept.copy;
    await this.#dropLeftDrafts();
    return id === this.id;
  }

  /// Toglie le bozze rimaste sotto i nomi di prima, ora che il lavoro è al
  /// sicuro altrove. Chiamata sempre da dentro `#draftQueue`: non mette niente
  /// in coda, e salta i nomi presi da un altro documento.
  async #dropLeftDrafts(): Promise<void> {
    if (this.#leftDrafts.size === 0) return;
    for (const name of [...this.#leftDrafts]) {
      if (!this.#leftDrafts.delete(name)) continue;
      if (this.#deps.passed(name) || (name === this.id && this.#state.dirty)) continue;
      try {
        await this.#deps.port.discardDraft(name, this.vault);
      } catch {
        // Una bozza vecchia rimasta la riconosce l'apertura dopo (base diversa).
      }
    }
  }

  /// Salvato tutto, la bozza è vecchia: si toglie nella coda delle bozze, dopo
  /// quella che fosse in volo, e solo se nel frattempo non è tornato sporco.
  #dropDraft(): void {
    const id = this.id;
    void this.#draftQueue.enqueue(async () => {
      if (this.#state.dirty) {
        if (id !== this.id) this.#leftDrafts.add(id);
        return;
      }
      this.#drafted = -1;
      this.#draftCopy = null;
      // Chiusa questa sessione, quel nome può averlo già un'altra, con la sua bozza.
      if (!this.#deps.passed(id)) {
        try {
          await this.#deps.port.discardDraft(id, this.vault);
        } catch {
          // Una bozza vecchia rimasta la riconosce l'apertura dopo (base diversa).
        }
      }
      await this.#dropLeftDrafts();
    });
  }

  /** Salva adesso, dopo i comandi già dati; `true` se resta sporco. `closing` può lasciare un motore che tace. */
  async flush(closing?: Closing): Promise<boolean> {
    if (this.#closed || this.#left(closing)) return false;
    if (this.#commands > 0 || this.#lost) {
      try {
        await inTime(this.#until(() => this.#commands === 0 && !this.#lost));
      } catch {
        return this.dirty;
      }
      if (this.#closed) return false;
    }
    const saving = this.#state.dirty && this.#state.result !== "conflitto" ? this.#save() : this.#writing;
    if (saving) await this.#whileAnswering(saving);
    return this.dirty;
  }

  /** Prima di chiudere l'app: `true` se ciò che c'è ha una copia, o se non c'è più niente da mettere in salvo. */
  async protect(closing?: Closing): Promise<boolean> {
    if (await this.flush(closing)) {
      const draft = this.flushDraft();
      if (!await this.#whileAnswering(draft) || !await draft) return false;
    }
    return !this.#tellMissing();
  }

  /** La bozza adesso; `true` se ciò che non è salvato è protetto. */
  async flushDraft(): Promise<boolean> {
    if (this.#draftTimer !== undefined) this.#timers.clear(this.#draftTimer);
    this.#draftTimer = undefined;
    return this.#writeDraft();
  }

  /** Se la pagina sparisse adesso si perderebbe del lavoro: `true`, e la bozza parte. */
  protectNow(): boolean {
    if (this.#closed) return false;
    if (this.#error !== null) {
      if (!this.#onlyHere()) return this.#missing !== "no";
      void this.flushDraft();
      return true;
    }
    if (this.#commands === 0 && (!this.#state.dirty || this.#drafted === this.#edits)) return false;
    void this.flushDraft();
    return true;
  }

  async handleExternalChange(source: Origin): Promise<ExternalChangeResult> {
    if (consumeOwnEcho(this.#state, source)) return { kind: "echo" };
    const reload = await this.#reread(false);
    if (reload.kind === "missing") return { kind: "untracked" };
    if (reload.kind !== "dirty" && reload.kind !== "stale") return reload;
    return { kind: "warning", cause: source.actor.kind === "watcher" ? "altra_app" : "riscrittura" };
  }

  /** Persi degli eventi: si rilegge il file, se il documento è pulito. Uguale a prima, il motore non si tocca. */
  reloadIfClean(): Promise<ReloadResult> {
    return this.#reread(true);
  }

  async #reread(onlyIfChanged: boolean): Promise<ReloadResult> {
    if (this.#closed || this.#gone) return { kind: "missing" };
    // Un comando ancora in fila agirebbe sul documento riletto, e un motore
    // caduto si sta già riaprendo: si aspetta.
    if (this.#commands > 0 || this.#lost) await inTime(this.#until(() => this.#commands === 0 && !this.#lost)).catch(() => {});
    if (this.#closed || this.#gone) return { kind: "missing" };
    // Un file che non si apriva è cambiato: forse adesso si apre.
    if (this.#error !== null) {
      try {
        await this.retry();
      } catch {
        return { kind: "unavailable" };
      }
      return this.#conflict !== null ? { kind: "stale" } : { kind: "reloaded", text: "", changed: true };
    }
    if (this.#base === null) return { kind: "missing" };
    if (this.dirty || this.#writing) return { kind: "dirty" };
    return this.#reload(onlyIfChanged);
  }

  /// Il file al posto del documento. `stale`: intanto si è scritto, e resta ciò che c'è.
  async #reload(onlyIfChanged = false): Promise<DiskReloadResult> {
    let loaded = false;
    let same = false;
    const keeps = (revision: string): boolean => (same = onlyIfChanged && revision === this.#base);
    try {
      loaded = await this.#load("reload", keeps);
    } catch {
      if (!this.#lost) return { kind: "unavailable" };
    }
    if (!loaded) {
      // Se il motore è caduto, chi lo riapre legge il file che c'è adesso.
      if (this.#lost) await inTime(this.#until(() => !this.#lost)).catch(() => {});
      if (this.#error !== null) return { kind: "unavailable" };
      if (this.dirty || this.#lost) return { kind: "stale" };
    }
    return { kind: "reloaded", text: "", changed: !same };
  }

  async resolveConflict(choice: ConflictChoice): Promise<ConflictResolutionResult> {
    if (this.#closed || this.#state.result !== "conflitto") return { kind: "none" };
    if (choice === "mine") {
      // La scelta è scrivere sopra il disco che il conflitto ha visto.
      // La bozza è della revisione di prima: se non si salva si rifà su questa.
      if (this.#conflict !== null) {
        // Dopo due scelte di fila la bozza può essere ancora di prima della prima.
        this.#chosenOver ??= this.#base;
        this.#base = this.#conflict;
        this.#drafted = -1;
        this.#draftCopy = null;
      }
      this.#state.result = "ok";
      await this.#save();
      return { kind: "kept" };
    }
    // «Usa disco»: le modifiche si lasciano e la bozza con loro, e così i
    // comandi dati prima della scelta; ciò che si scrive dopo no.
    if (this.#commands > 0 || this.#lost) await inTime(this.#until(() => this.#commands === 0 && !this.#lost)).catch(() => {});
    if (this.#closed || this.#state.result !== "conflitto") return { kind: "none" };
    this.#clearTimers();
    this.#state.dirty = false;
    this.#state.result = "ok";
    // Nemmeno un guasto adesso le riporta.
    this.#kept = null;
    const reload = await this.#reload();
    if (reload.kind === "reloaded") this.#dropDraft();
    else if (!this.#closed && this.#error === null) {
      // Nel motore c'è ancora il testo di prima, che il file non ha: la scelta resta da fare.
      if (this.#saveTimer !== undefined) this.#timers.clear(this.#saveTimer);
      this.#saveTimer = undefined;
      this.#state.dirty = true;
      this.#state.result = "conflitto";
      this.#armDraft();
      this.#changed();
    }
    return { kind: "discarded", reload, kept: false };
  }

  /// Il file è sparito: il lavoro non salvato va in bozza, e i salvataggi si
  /// fermano finché la sessione non si chiude. Ciò che il motore deve ancora dare
  /// si aspetta poco, come per le altre superfici: `lost` se la bozza non ha tutto.
  removed(): ExternalRemovalResult | Promise<ExternalRemovalResult> {
    const dirty = this.dirty;
    if (this.#closed) return { kind: "removed", dirty: false };
    const drafted = this.#commands === 0 && !this.#lost && this.#drafted === this.#edits;
    this.#clearTimers();
    this.#gone = true;
    // Cancellato da qui, il lavoro non salvato se ne va col file: è il gesto
    // della persona, e la bozza la toglie `delete`.
    const own = this.deleting;
    if (dirty && !own) this.#state.result = "fallito";
    this.#tell({ kind: "gone" });
    this.#changed();
    if (own || !dirty) return { kind: "removed", dirty };
    if (drafted) return { kind: "removed", dirty, package: true };
    return this.#lastDraft().then((whole) => ({ kind: "removed", dirty, package: true, ...(whole ? {} : { lost: true }) }));
  }

  /// La bozza del file sparito, coi comandi già dati: `true` se ha tutto. Dopo un
  /// guasto del motore ci va ciò che è tornato; se il motore tace e risponde più
  /// tardi la bozza si scrive lo stesso, ma qui non si aspetta oltre.
  #lastDraft(): Promise<boolean> {
    const draft = async (): Promise<boolean> => {
      const landed = await this.#landed().then(() => true, () => false);
      return await this.#writeDraft() && landed && this.#missing === "no";
    };
    return inTime(draft(), LEAVE_WAIT_MS).catch(() => false);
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
    const edits = this.#edits;
    this.#closing = this.#settle().then(() => {
      this.#closing = null;
      if (this.#holders > 0 || this.#closed || this.deleting) return;
      // Riaperta, scritta e lasciata mentre si chiudeva: anche quelle parole si salvano.
      // Col disco che scrive vanno nel file; se non scrive basta la bozza.
      if (this.#edits !== edits && this.#state.dirty && (this.#state.result === "ok" || this.#drafted !== this.#edits)) return this.#leave();
      this.close();
      this.#onClosed();
    });
  }

  async #settle(): Promise<void> {
    await inTime(this.#ready).catch(() => {});
    // `dirty` conta anche i comandi in viaggio: l'ultima lettera può non essere
    // ancora nel documento, che allora sembra pulito.
    if (!this.dirty && !this.#writing) return;
    const saved = this.#flushAll().then((dirty) => !dirty, () => false);
    const ok = await Promise.race([saved, delay(this.#timers, PACKAGE_CLOSE_WAIT_MS).then(() => false)]);
    if (!ok && this.#state.dirty) await this.#whileAnswering(this.flushDraft());
    // Il motore tace ancora su un comando: ciò che portava non è da nessuna parte, e si dice.
    if (!ok && this.#commands > 0 && this.#holders === 0 && !this.#closed) this.#emit({ kind: "save-failed", id: this.id, error: new Error(t("document.held_no_answer")), outcome: "fallito" });
  }

  /// `flush`, ripetuto per i comandi dati mentre si salvava.
  async #flushAll(): Promise<boolean> {
    let dirty = await this.flush();
    while (this.#commands > 0 && !this.#closed) dirty = await this.flush();
    return dirty;
  }

  /** Chiude subito: motore, timer, chiave. */
  close(): void {
    if (this.#closed) return;
    this.#closed = true;
    this.#wake();
    this.#clearTimers();
    this.#listeners.clear();
    this.engine.dispose();
    void this.#deps.port.documentClosed(this.open, this.vault).catch(() => {});
  }
}

/** Scrive un documento nuovo sotto una chiave sua, senza aprirne la sessione: un nome già preso si rifiuta. */
export async function createPackage(
  port: Pick<PackageSessionPort, "writePackage" | "documentClosed">,
  id: string,
  bytes: Uint8Array,
  vault: string | null | undefined,
  openKey: () => string = newOpenKey,
): Promise<void> {
  const open = openKey();
  try {
    await port.writePackage({ id, base: "0", ...(vault ? { vault } : {}), open, create: true }, bytes);
  } finally {
    // Nessuna sessione la chiuderà: l'host terrebbe quel documento come aperto.
    await port.documentClosed(open, vault).catch(() => {});
  }
}

/// Il registro delle sessioni del pacchetto, per id del documento. È il
/// `PackageCompanion` che la collezione delle sessioni interroga.
export class PackageSessions<E extends PackageEngine> implements PackageCompanion {
  readonly #deps: PackageSessionsDeps<E>;
  readonly #sessions = new Map<string, PackageSession<E>>();
  /** Chi ha avuto ogni nome per ultimo, anche dopo che si è chiuso: un segno, non la sessione. */
  readonly #lastOwner = new Map<string, object>();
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
    // Col file sparito la sessione non scrive più, anche mentre si chiude ancora:
    // un documento rinato sotto quel nome ha la sua.
    if (!session || session.gone) {
      for (const other of this.#sessions.values()) other.forgetName(id);
      const vault = this.#deps.vault();
      const owner = {};
      session = new PackageSession(
        id,
        {
          ...this.#deps,
          owner,
          taken: (name) => this.#sessions.has(name),
          passed: (name) => {
            const last = this.#lastOwner.get(nameIn(vault, name));
            return last !== undefined && last !== owner;
          },
        },
        (event) => this.#emit(event),
      );
      this.#sessions.set(id, session);
      this.#lastOwner.set(nameIn(vault, id), owner);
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
      command: () => owner.command(),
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
    await createPackage(this.#deps.port, id, bytes, this.#deps.vault(), this.#deps.openKey);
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

  writesInFlight(closing?: Closing): boolean {
    return [...this.#sessions.values()].some((session) => session.writesInFlight(closing));
  }

  async recordHeld(id?: string, ms?: number, closing?: Closing): Promise<HeldRefusal[]> {
    const sessions = [...this.#sessions.values()].filter((session) => id === undefined || session.id === id);
    const reasons = await Promise.all(sessions.map((session) => session.recordHeld(ms, closing)));
    return sessions.flatMap((session, i) => (reasons[i] == null ? [] : [{ doc: session.id, reason: reasons[i]! }]));
  }

  async flushAll(closing?: Closing): Promise<string[]> {
    const sessions = [...this.#sessions.values()];
    const dirty = await Promise.all(sessions.map((session) => session.flush(closing)));
    return sessions.filter((_, i) => dirty[i]).map((session) => session.id);
  }

  async flushBeforeClose(closing?: Closing): Promise<string[]> {
    const sessions = [...this.#sessions.values()];
    const safe = await Promise.all(sessions.map((session) => session.protect(closing)));
    return sessions.filter((_, i) => !safe[i]).map((session) => session.id);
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

  /// Un file sparito non tiene il suo nome, anche se un riquadro lo mostra ancora.
  occupies(id: string): boolean {
    return this.#sessions.get(id)?.gone === false;
  }

  reloadIfClean(id: string): Promise<ReloadResult> | null {
    return this.#sessions.get(id)?.reloadIfClean() ?? null;
  }

  rename(from: string, to: string): void {
    const session = this.#sessions.get(from);
    if (!session || from === to) return;
    for (const other of this.#sessions.values()) if (other !== session) other.forgetName(to);
    this.#sessions.delete(from);
    session.renamed(to);
    this.#sessions.set(to, session);
    this.#lastOwner.set(nameIn(session.vault, to), session.owner);
  }

  removed(id: string): ExternalRemovalResult | Promise<ExternalRemovalResult> | null {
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
