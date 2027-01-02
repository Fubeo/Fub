// Il testo che le superfici di un documento tengono ancora per sé: la scheda
// della lavagna prima della sua pausa, la cella aperta di un foglio, un testo
// scritto sulla tela. La sessione non ce l'ha ancora; qui si sa chi ne tiene, e
// lo si fa registrare.
import { errorText } from "../host/errors";
import { catalogFor, languageCurrent, t } from "../i18n/strings";
import { UNREAD_MS, type CommitOutcome, type DocumentSurface, type RefusedText } from "./document-session-contract";

/// Quanto si aspetta una superficie che registra il suo testo con un passo
/// asincrono (il provider di un foglio, il motore di un disegno). Oltre, chi
/// chiude rinuncia e lo dice: aspettare senza fine terrebbe in ostaggio la
/// finestra. È la stessa attesa di una finestra di documento che non risponde
/// (`document-windows.ts`).
export const HELD_WAIT_MS = 15_000;

/// Quanto si aspetta di nuovo, alla seconda chiusura, ciò che la prima volta non
/// ha risposto: basta a un host che ha ripreso, e non tiene chi vuole uscire.
export const LEAVE_WAIT_MS = 2_000;

/// Ogni quanto si riguarda una superficie che se ne va e il cui host ha
/// rifiutato o tace (`emptied`).
const LOOK_AGAIN_MS = 1_000;

/// Quante volte si ripassa se intanto si continua a scrivere. Oltre, è una
/// superficie che non smette mai di dire che ne tiene.
const MAX_ROUNDS = 100;

/// Un testo che non è entrato nella sessione: di quale documento, e perché.
export interface HeldRefusal {
  readonly doc: string;
  readonly reason: string;
}

/// Il segno di ogni superficie in un certo momento (`HeldText.marks`).
export type HeldMarks = ReadonlyMap<DocumentSurface, string>;

/// Un giro di chiusura (della finestra, del vault), e ciò che lascia indietro
/// perché ancora senza risposta. Vale per quel giro soltanto: chi non lo riceve
/// (la bozza, `beforeunload`, il giro dopo) conta tutto.
export class Closing {
  readonly #left = new Map<HeldText, HeldMarks>();
  /// Fra i lasciati, quelli il cui testo è tutto nella bozza: il file resta
  /// com'è, perché un salvataggio la toglierebbe.
  /// Con l'identità del documento.
  readonly drafted = new Map<HeldText, string>();
  /// Le scritture dei campi aperti lasciate indietro, col testo che il campo
  /// teneva (`commitFields`).
  readonly fields = new Map<object, string | null>();

  leave(held: HeldText): void {
    this.#left.set(held, held.marks());
  }

  /// Lasciato indietro, e da allora non si è scritto altro.
  leaves(held: HeldText): boolean {
    const marks = this.#left.get(held);
    return marks !== undefined && held.unchangedSince(marks);
  }

  /// I documenti il cui ultimo testo è nella bozza, da dire a chi se ne va.
  draftedDocs(): string[] {
    return [...this.drafted].filter(([held]) => this.leaves(held)).map(([, doc]) => doc);
  }
}

/// Che cosa la sessione dice di sé a chi registra: il testo di adesso, e un
/// numero che cresce a ogni modifica che ha accettato.
export interface HeldSession {
  text(): string;
  accepted(): number;
}

/// `work`, o un errore che dice che non ha risposto entro `ms`.
export function inTime<T>(work: Promise<T>, ms = HELD_WAIT_MS): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = globalThis.setTimeout(() => reject(new Error(t("document.held_no_answer"))), Math.max(0, ms));
    work.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

/// La ragione di un testo che non entra, da mostrare. Chi non ha le stringhe (il
/// motore di un foglio) rifiuta con una chiave del catalogo: si traduce, e una
/// che il catalogo non ha diventa la frase generale. Grezza non arriva a nessuno.
export function heldReason(error: unknown): string {
  const text = errorText(error);
  if (!/^[a-z][\w-]*(\.[\w-]+)+$/.test(text)) return text;
  return catalogFor(languageCurrent())[text] ?? t("document.held_refused");
}

/// Se `reason` dice solo che l'host non ha ancora risposto: non è un rifiuto, e
/// il testo può ancora entrare.
export function stillSilent(reason: string): boolean {
  return reason === t("document.held_no_answer") || reason === t("grid.leap.waiting");
}

/// `reason`, e come uscirne: un rifiuto che si ripete non deve lasciare chi
/// scrive davanti a una finestra che non si chiude mai. Un'attesa scaduta (di
/// chi chiude, o della coda di un foglio) dice già di riprovare.
export function withExit(reason: string): string {
  if (stillSilent(reason)) return reason;
  return t("document.held_exit", { reason: reason.replace(/[.\s]+$/, "") });
}

/// Fa registrare a una superficie ciò che tiene mentre la si stacca: `null`, o
/// la ragione se non è entrato, che resta anche nella console.
export function commitLeaving(port: Pick<DocumentSurface, "commitPending"> | null | undefined): Promise<string | null> {
  const failed = (error: unknown): string => {
    console.error(error);
    return heldReason(error);
  };
  try {
    const done = port?.commitPending?.();
    if (done instanceof Promise) return done.then(() => null, failed);
  } catch (error) {
    return Promise.resolve(failed(error));
  }
  return Promise.resolve(null);
}

/// I rifiuti di una superficie che non sa avvisare (`watchRefused`).
interface Refusals {
  last: { readonly reason: string; readonly at: number } | null;
  readonly listeners: Set<(reason: string) => void>;
}

const refusals = new WeakMap<LeavingBuffer, Refusals>();

function refusalsOf(buffer: LeavingBuffer): Refusals {
  let each = refusals.get(buffer);
  if (!each) refusals.set(buffer, each = { last: null, listeners: new Set() });
  return each;
}

/// Fa registrare a `buffer` ciò che tiene, per conto della sessione. Chi salva o
/// chiude lo fa prima che la superficie se ne vada, e tiene un rifiuto per sé:
/// quello di una superficie che non sa avvisare (un disegno) resta qui, per chi
/// la porta via (`Leaving`).
export function commitBuffer(buffer: LeavingBuffer, keepOpen?: boolean): CommitOutcome | Promise<CommitOutcome> {
  const failed = (error: unknown): void => {
    const reason = heldReason(error);
    if (buffer.watchRefused || stillSilent(reason)) return;
    const each = refusalsOf(buffer);
    if (each.listeners.size) for (const listener of [...each.listeners]) listener(reason);
    else each.last = { reason, at: performance.now() };
  };
  try {
    const done = buffer.commitPending?.(keepOpen);
    if (done instanceof Promise) done.catch(failed);
    return done;
  } catch (error) {
    failed(error);
    throw error;
  }
}

/// Una superficie che lascia il posto dove si vedeva: il riquadro la mette da
/// parte o la chiude, la scheda della lavagna si chiude. **L'unico posto** che
/// decide se un testo rifiutato va ridetto:
///
/// - finché la superficie è davanti lo dice lei, e qui non c'è nessuno;
/// - da quando se ne va (prima ancora di registrare ciò che tiene) a quando
///   torna (`end`) ogni scrittura che non entra e che lei non tiene più passa a
///   `say`, col testo, una volta: poco conta se la sua scheda c'è ancora, o se il
///   rifiuto arriva subito o dopo minuti;
/// - un testo rifiutato che la superficie tiene ancora (`refused`: una formula
///   che non si legge) non è perso: chi l'ha portata via la riporta davanti, o la
///   smonta e lo ridice.
export class Leaving {
  /// La sessione conta ancora la superficie: ha del testo o delle scritture sue.
  held: boolean;
  refused: RefusedText | null = null;
  /// La prima risposta su ciò che teneva, anche se è «non ha ancora risposto».
  readonly answered: Promise<void>;
  #told = 0;
  #over = false;
  readonly #stop: (() => void) | undefined;
  /// Le ragioni già dette senza un testo: lo stesso rifiuto torna da più parti.
  readonly #reasons = new Set<string>();

  /// `detach` stacca la superficie dalla sessione, che dice se le resta da
  /// scrivere; `changed` arriva quando ha finito, o quando ciò che tiene è
  /// rifiutato.
  constructor(
    readonly buffer: LeavingBuffer | null | undefined,
    detach: () => Promise<void> | void,
    readonly say: (refused: RefusedText) => void,
    readonly changed: () => void,
  ) {
    this.#stop = buffer?.watchRefused
      ? buffer.watchRefused((refused) => this.#tell(refused))
      : buffer ? this.#watchCommits(buffer) : undefined;
    const first = commitLeaving(buffer);
    const left: unknown = detach();
    // Lo stacco di un pacchetto rende altro: solo una promessa dice che resta
    // da scrivere.
    this.held = left instanceof Promise;
    this.answered = this.#ask(first, 0);
    if (left instanceof Promise) void left.then(() => {
      if (this.#over) return;
      this.held = false;
      this.#settle();
      this.changed();
    });
  }

  /// La superficie è di nuovo davanti, o non c'è più.
  end(): void {
    this.#over = true;
    this.held = false;
    this.#stop?.();
  }

  /// I rifiuti di una superficie che non sa avvisare, anche quello di un attimo
  /// fa.
  #watchCommits(buffer: LeavingBuffer): () => void {
    const each = refusalsOf(buffer);
    const { last } = each;
    each.last = null;
    if (last && performance.now() - last.at < UNREAD_MS) this.#tell({ reason: last.reason, text: null });
    const listener = (reason: string): void => this.#refuse(reason, this.#told);
    each.listeners.add(listener);
    return () => each.listeners.delete(listener);
  }

  #tell(refused: RefusedText): void {
    this.#told++;
    if (refused.text === null) this.#reasons.add(refused.reason);
    try {
      this.say(refused);
    } catch (error) {
      console.error(error);
    }
  }

  /// Finché l'host tace si continua a chiedere, perché può rifiutare tardi.
  async #ask(commit: Promise<string | null>, told: number): Promise<void> {
    const reason = await commit;
    if (reason === null || this.#over) return;
    if (stillSilent(reason)) {
      if (this.held) void this.#ask(commitLeaving(this.buffer), this.#told);
      return;
    }
    this.#refuse(reason, told);
  }

  /// Un rifiuto arrivato a chi registrava. `told`: quanti se n'erano detti prima.
  #refuse(reason: string, told: number): void {
    const text = this.buffer?.openText?.() ?? null;
    if (this.#over || (text === null && (this.#told > told || this.#reasons.has(reason)))) return;
    this.refused = { reason, text };
    if (this.held) this.changed();
    else this.#settle();
  }

  /// Chi non sa avvisare di un rifiuto (un disegno) ne dà solo la ragione: vuota,
  /// il testo non c'è più.
  #settle(): void {
    if (!this.refused || this.refused.text !== null) return;
    this.#tell(this.refused);
    this.refused = null;
  }
}

/// Ciò che di una superficie guarda chi la porta via.
export interface LeavingBuffer extends Pick<DocumentSurface, "commitPending"> {
  openText?(): string | null;
  watchRefused?(listener: (refused: RefusedText) => void): () => void;
}

/// Le superfici di una sessione che tengono testo, e i loro avvisi.
export class HeldText {
  /// Le superfici che contano: quelle attaccate, e quelle che se ne vanno e
  /// hanno ancora qualcosa da scrivere (`SessionSurfaces`). Si contano una per
  /// una e non per identità: la superficie che se ne va e quella montata al suo
  /// posto nello stesso riquadro hanno la stessa.
  readonly #surfaces: Iterable<DocumentSurface>;
  readonly #onHeld: () => void;
  /// Le superfici che tengono testo non ancora registrato.
  readonly #holding = new Set<DocumentSurface>();
  /// Le superfici che stanno registrando adesso, e quante volte: c'è chi dice
  /// di non tenere più niente un attimo prima di scriverlo.
  readonly #recording = new Map<DocumentSurface, number>();
  /// Lo stop dell'avviso di ogni registrazione.
  readonly #watches = new Map<DocumentSurface, () => void>();
  /// Gli avvisi di testo nuovo, per superficie: dicono se si è scritto mentre
  /// si registrava.
  readonly #inputs = new Map<DocumentSurface, number>();
  /// Ciò che l'ultima chiusura ha aspettato invano, dicendolo, col segno di
  /// ogni superficie: la prossima lo aspetta poco, e poi lo lascia.
  #silent: HeldMarks = new Map();
  /// Chi aspetta che qualcosa cambi (`emptied`).
  readonly #waiting = new Set<() => void>();

  /// L'ultima bozza composta (`draft`) ha dentro tutto il testo tenuto.
  inDraft = true;

  constructor(surfaces: Iterable<DocumentSurface>, onHeld: () => void) {
    this.#surfaces = surfaces;
    this.#onHeld = onHeld;
  }

  get any(): boolean {
    return this.#holding.size > 0;
  }

  /// Se una superficie ha scritture confermate in viaggio verso l'host.
  get inFlight(): boolean {
    return [...this.#surfaces].some((surface) => surface.inFlight?.any());
  }

  /// Le superfici con del testo o delle scritture che la sessione non ha.
  #outstanding(): DocumentSurface[] {
    return [...this.#surfaces].filter((surface) => this.has(surface));
  }

  /// Se `surface` ha del testo o delle scritture che la sessione non ha.
  has(surface: DocumentSurface): boolean {
    return this.#holding.has(surface) || surface.inFlight?.any() === true;
  }

  /// Se ciò che `surface` scrive adesso è testo che teneva già.
  awaits(surface: DocumentSurface): boolean {
    return this.has(surface) || this.#recording.has(surface);
  }

  /// Fa registrare a `surface` il suo testo, e fino alla risposta la conta fra
  /// chi sta registrando.
  #commitOf(surface: DocumentSurface, keepOpen?: boolean): CommitOutcome | Promise<CommitOutcome> {
    const over = (): void => {
      const left = (this.#recording.get(surface) ?? 1) - 1;
      if (left > 0) this.#recording.set(surface, left);
      else this.#recording.delete(surface);
    };
    this.#recording.set(surface, (this.#recording.get(surface) ?? 0) + 1);
    let done: CommitOutcome | Promise<CommitOutcome>;
    try {
      done = surface.commitPending?.(keepOpen);
    } catch (error) {
      over();
      throw error;
    }
    if (done instanceof Promise) void done.then(over, over);
    else over();
    return done;
  }

  /// Quando `surface` non ha più niente da dare, o `gone` dice che non conta
  /// più. Le scritture che l'host accetta tardi, o che una riapertura porta
  /// dentro, non avvisano: dopo un rifiuto si riguarda ogni tanto.
  async emptied(surface: DocumentSurface, gone: () => boolean): Promise<void> {
    while (!gone() && this.has(surface)) {
      let timer: number | undefined;
      const changed = new Promise<void>((resolve) => {
        const wake = (): void => {
          this.#waiting.delete(wake);
          resolve();
        };
        this.#waiting.add(wake);
        timer = globalThis.setTimeout(wake, LOOK_AGAIN_MS);
      });
      const landed = surface.inFlight?.any()
        ? surface.inFlight.landed().catch(() => this.has(surface) ? changed : undefined)
        : changed;
      // Chi aspetta le scritture sente anche la sessione che si chiude.
      await Promise.race([landed, changed]);
      clearTimeout(timer);
    }
  }

  /// Sveglia chi aspetta: una superficie si è svuotata o non conta più.
  wake(): void {
    for (const wake of [...this.#waiting]) wake();
  }

  /// Cambia a ogni testo o scrittura nuova, di una superficie o di tutte. Chi
  /// ha scritture in viaggio lo sa meglio degli avvisi, che ripetono anche ciò
  /// che la superficie porta avanti da sé.
  #markOf(surface: DocumentSurface): string {
    return surface.inFlight?.mark() ?? String(this.#inputs.get(surface) ?? 0);
  }

  marks(): HeldMarks {
    return new Map([...this.#surfaces].map((surface) => [surface, this.#markOf(surface)]));
  }

  /// Da `marks` non si è scritto altro. Una superficie fermata, che ha buttato
  /// ciò che teneva, o smontata non è una scrittura nuova; una nata dopo conta
  /// se tiene qualcosa.
  unchangedSince(marks: HeldMarks): boolean {
    return [...this.#surfaces].every((surface) =>
      marks.has(surface) ? marks.get(surface) === this.#markOf(surface) : !this.has(surface));
  }

  /// Qualcosa manca, e tutto era già lì, uguale, quando si è preso `marks`.
  #sameAs(marks: HeldMarks): boolean {
    const missing = this.#outstanding();
    return missing.length > 0 && missing.every((surface) => marks.get(surface) === this.#markOf(surface));
  }

  holders(): DocumentSurface[] {
    return [...this.#surfaces].filter((surface) => this.#holding.has(surface));
  }

  watch(surface: DocumentSurface): void {
    if (!surface.watchPending || this.#watches.has(surface)) return;
    this.#watches.set(surface, surface.watchPending((pending) => {
      if (!pending) {
        this.#holding.delete(surface);
        this.wake();
        return;
      }
      this.#inputs.set(surface, (this.#inputs.get(surface) ?? 0) + 1);
      this.#holding.add(surface);
      this.#onHeld();
    }));
  }

  unwatch(surface: DocumentSurface): void {
    const stop = this.#watches.get(surface);
    this.#watches.delete(surface);
    this.#holding.delete(surface);
    this.#inputs.delete(surface);
    this.wake();
    try {
      stop?.();
    } catch (error) {
      console.error(error);
    }
  }

  clear(): void {
    this.#holding.clear();
    this.wake();
  }

  /// Il documento intero col testo tenuto, per la bozza, se a tenerne è una
  /// superficie sola. `null` se non ce n'è una, o se non sa dirlo: allora vale
  /// l'ultimo testo accettato, e `inDraft` è falso.
  draft(): string | null {
    const holders = this.holders();
    this.inDraft = holders.length === 0;
    if (holders.length !== 1) return null;
    try {
      const text = holders[0]!.pendingText?.() ?? null;
      this.inDraft = text !== null;
      return text;
    } catch (error) {
      console.error(error);
      return null;
    }
  }

  /// Fa registrare il testo tenuto, e dà la promessa dei passi asincroni, o
  /// `null` se non ce ne sono. Una superficie che fallisce, o che non risponde
  /// in tempo, non ferma le altre: chi deve saperlo usa `record`. `keepOpen`
  /// lascia aperto il campo in cui si sta scrivendo (`commitPending`).
  commit(keepOpen = false): Promise<void> | null {
    const waits: Promise<void>[] = [];
    for (const surface of this.holders()) {
      try {
        const done = this.#commitOf(surface, keepOpen);
        if (done instanceof Promise) waits.push(inTime(done).then(() => {}).catch((error: unknown) => console.error(error)));
      } catch (error) {
        console.error(error);
      }
    }
    return waits.length ? Promise.all(waits).then(() => undefined) : null;
  }

  /// `commit`, e poi l'attesa delle scritture in viaggio: per chi salva. Un
  /// rifiuto o un host che tace non fermano il salvataggio di ciò che c'è.
  commitAndLand(keepOpen = false): Promise<void> | null {
    const held = this.commit(keepOpen);
    if (!held && !this.inFlight) return null;
    return (held ?? Promise.resolve()).then(async () => {
      await Promise.all(this.#landings().map((landing) => inTime(landing).catch((error: unknown) => console.error(error))));
    });
  }

  /// Le attese delle scritture in viaggio. `gone` riceve chi ha rifiutato, e
  /// con quale errore.
  #landings(gone?: Map<DocumentSurface, unknown>): Promise<void>[] {
    return [...this.#surfaces].flatMap((surface) => surface.inFlight?.any()
      ? [surface.inFlight.landed().catch((error: unknown) => {
        gone?.set(surface, error);
        throw error;
      })]
      : []);
  }

  /// Registra tutto e **dice se è riuscito**: `null` quando nessuna superficie
  /// tiene più testo, altrimenti la ragione. Ciò che si scrive durante l'attesa
  /// si registra al giro dopo.
  ///
  /// Una superficie può rifiutare in tre modi: la promessa fallisce o non
  /// arriva; il testo resta suo; lo lascia andare senza che la sessione l'abbia
  /// avuto (la cella di un foglio che il provider non accetta). Il terzo si
  /// riconosce dalla sessione: c'era del testo da registrare, e non ha
  /// accettato nessuna modifica. Chi dice `"nothing"` non ne aveva. Il testo
  /// allora non c'è più, e la ragione lo dice; negli altri due è ancora aperto,
  /// e la ragione dice come lasciarlo.
  ///
  /// Le scritture in viaggio si aspettano allo stesso modo.
  ///
  /// Un host che tace non tiene la finestra aperta per sempre: con `closing` ciò
  /// che è rimasto senza risposta per tutta l'attesa si dice (`held_leave`), e
  /// la chiusura dopo lo aspetta ancora un poco (`LEAVE_WAIT_MS`), poi lo lascia.
  /// Vale solo per ciò che c'era già all'inizio dell'attesa, e mai per il
  /// rifiuto di un'altra superficie: chi non ha avuto il suo tempo lo ha dopo.
  async record(session: HeldSession, ms = HELD_WAIT_MS, closing?: Closing): Promise<string | null> {
    if (closing?.leaves(this)) return null;
    const again = closing !== undefined && this.#sameAs(this.#silent);
    const until = Date.now() + (again ? Math.min(ms, LEAVE_WAIT_MS) : ms);
    let start: HeldMarks = new Map();
    /// Ci si ferma qui: la ragione, o `null` se ciò che manca si lascia. `told`
    /// se l'errore è di scritture già perse (una riapertura fallita).
    const stop = (reason: string, told = false): string | null => {
      const silent = stillSilent(reason);
      if (closing && (silent || told) && this.#sameAs(start)) {
        if (again) {
          closing.leave(this);
          return null;
        }
        this.#silent = this.marks();
        return t("document.held_leave", { reason });
      }
      if (closing) this.#silent = new Map();
      return this.any ? withExit(reason) : reason;
    };
    for (let round = 0; this.any || this.inFlight; round++) {
      if (round >= MAX_ROUNDS || (round > 0 && Date.now() >= until)) return stop(t("document.held_no_answer"));
      const gone = new Map<DocumentSurface, unknown>();
      const landing = Promise.all(this.#landings(gone));
      landing.catch(() => {});
      const holders = this.holders();
      const accepted = session.accepted();
      const text = session.text();
      const before = this.#inputCount();
      let changes: boolean;
      try {
        const differs = holders.map((surface) => (surface.pendingText?.() ?? null) !== text);
        const commits = holders.map((surface): CommitOutcome | Promise<CommitOutcome> => {
          const done = this.#commitOf(surface);
          return done instanceof Promise ? inTime(done, until - Date.now()) : done;
        });
        // Dopo la conferma: una cella aperta è diventata una scrittura.
        if (round === 0) start = this.marks();
        const outcomes = await Promise.all([inTime(landing, until - Date.now()), ...commits]);
        changes = differs.some((differ, i) => differ && outcomes[i + 1] !== "nothing");
      } catch (error) {
        // Nessuna risposta, ma la sessione ha già tutto: il file lo avrà.
        const all = !this.any && !this.inFlight && session.accepted() !== accepted;
        const reason = heldReason(error);
        if (all && reason === t("document.held_no_answer")) return null;
        const told = [...gone.values()].includes(error) && this.#outstanding().every((surface) => gone.has(surface));
        return stop(reason, told);
      }
      if (this.#inputCount() !== before) continue;
      if (this.any) return withExit(t("document.held_refused"));
      if (changes && session.accepted() === accepted) return t("document.held_lost");
    }
    return null;
  }

  #inputCount(): number {
    return [...this.#inputs.values()].reduce((sum, count) => sum + count, 0);
  }
}
