// Il testo che le superfici di un documento tengono ancora per sé: la scheda
// della lavagna prima della sua pausa, la cella aperta di un foglio, un testo
// scritto sulla tela. La sessione non ce l'ha ancora; qui si sa chi ne tiene, e
// lo si fa registrare.
import { errorText } from "../host/errors";
import { catalogFor, languageCurrent, t } from "../i18n/strings";
import type { CommitOutcome, DocumentSurface } from "./document-session-contract";

/// Quanto si aspetta una superficie che registra il suo testo con un passo
/// asincrono (il provider di un foglio, il motore di un disegno). Oltre, chi
/// chiude rinuncia e lo dice: aspettare senza fine terrebbe in ostaggio la
/// finestra. È la stessa attesa di una finestra di documento che non risponde
/// (`document-windows.ts`).
export const HELD_WAIT_MS = 15_000;

/// Quanto si aspetta di nuovo, alla seconda chiusura, ciò che la prima volta non
/// ha risposto: basta a un host che ha ripreso, e non tiene chi vuole uscire.
export const LEAVE_WAIT_MS = 2_000;

/// Quante volte si ripassa se intanto si continua a scrivere. Oltre, è una
/// superficie che non smette mai di dire che ne tiene.
const MAX_ROUNDS = 100;

/// Un testo che non è entrato nella sessione: di quale documento, e perché.
export interface HeldRefusal {
  readonly doc: string;
  readonly reason: string;
}

/// Un giro di chiusura (della finestra, del vault), e ciò che lascia indietro
/// perché ancora senza risposta. Vale per quel giro soltanto: chi non lo riceve
/// (la bozza, `beforeunload`, il giro dopo) conta tutto.
export class Closing {
  readonly #left = new Map<HeldText, string>();
  /// Fra i lasciati, quelli il cui testo è tutto nella bozza: il file resta
  /// com'è, perché un salvataggio la toglierebbe.
  /// Con l'identità del documento.
  readonly drafted = new Map<HeldText, string>();

  leave(held: HeldText): void {
    this.#left.set(held, held.mark());
  }

  /// Lasciato indietro, e da allora non si è scritto altro.
  leaves(held: HeldText): boolean {
    return this.#left.get(held) === held.mark();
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

/// `reason`, e come uscirne: un rifiuto che si ripete non deve lasciare chi
/// scrive davanti a una finestra che non si chiude mai. Un'attesa scaduta (di
/// chi chiude, o della coda di un foglio) dice già di riprovare.
export function withExit(reason: string): string {
  if (reason === t("document.held_no_answer") || reason === t("grid.leap.waiting")) return reason;
  return t("document.held_exit", { reason: reason.replace(/[.\s]+$/, "") });
}

/// Fa registrare a una superficie ciò che tiene mentre la si stacca: nessuno può
/// più fermarsi, e un rifiuto resta nella console.
export function commitLeaving(port: Pick<DocumentSurface, "commitPending"> | null | undefined): Promise<void> {
  try {
    const done = port?.commitPending?.();
    if (done instanceof Promise) return done.then(() => {}, (error: unknown) => console.error(error));
  } catch (error) {
    console.error(error);
  }
  return Promise.resolve();
}

/// Le superfici di una sessione che tengono testo, e i loro avvisi.
export class HeldText {
  readonly #surfaces: ReadonlyMap<string, DocumentSurface>;
  readonly #onHeld: () => void;
  /// Le superfici che tengono testo non ancora registrato, per identità.
  readonly #holding = new Set<string>();
  /// Lo stop dell'avviso di ogni registrazione.
  readonly #watches = new Map<DocumentSurface, () => void>();
  /// Gli avvisi di testo nuovo, per superficie: dicono se si è scritto mentre
  /// si registrava.
  readonly #inputs = new Map<string, number>();
  /// Ciò che l'ultima chiusura ha aspettato invano, dicendolo, col segno di
  /// ogni superficie: la prossima lo aspetta poco, e poi lo lascia.
  #silent: ReadonlyMap<string, string> = new Map();

  /// L'ultima bozza composta (`draft`) ha dentro tutto il testo tenuto.
  inDraft = true;

  constructor(surfaces: ReadonlyMap<string, DocumentSurface>, onHeld: () => void) {
    this.#surfaces = surfaces;
    this.#onHeld = onHeld;
  }

  get any(): boolean {
    return this.#holding.size > 0;
  }

  /// Se una superficie ha scritture confermate in viaggio verso l'host.
  get inFlight(): boolean {
    return [...this.#surfaces.values()].some((surface) => surface.inFlight?.any());
  }

  /// Le superfici con del testo o delle scritture che la sessione non ha.
  #outstanding(): DocumentSurface[] {
    return [...this.#surfaces.values()].filter((surface) => this.#holding.has(surface.id) || surface.inFlight?.any());
  }

  /// Cambia a ogni testo o scrittura nuova, di una superficie o di tutte. Chi
  /// ha scritture in viaggio lo sa meglio degli avvisi, che ripetono anche ciò
  /// che la superficie porta avanti da sé.
  #markOf(surface: DocumentSurface): string {
    return surface.inFlight?.mark() ?? String(this.#inputs.get(surface.id) ?? 0);
  }

  #marks(): ReadonlyMap<string, string> {
    return new Map([...this.#surfaces.values()].map((surface) => [surface.id, this.#markOf(surface)]));
  }

  mark(): string {
    return JSON.stringify([...this.#marks()]);
  }

  /// Qualcosa manca, e tutto era già lì, uguale, quando si è preso `marks`.
  #sameAs(marks: ReadonlyMap<string, string>): boolean {
    const missing = this.#outstanding();
    return missing.length > 0 && missing.every((surface) => marks.get(surface.id) === this.#markOf(surface));
  }

  holders(): DocumentSurface[] {
    return [...this.#surfaces.values()].filter((surface) => this.#holding.has(surface.id));
  }

  watch(surface: DocumentSurface): void {
    if (!surface.watchPending || this.#watches.has(surface)) return;
    this.#watches.set(surface, surface.watchPending((pending) => {
      if (this.#surfaces.get(surface.id) !== surface) return;
      if (!pending) {
        this.#holding.delete(surface.id);
        return;
      }
      this.#inputs.set(surface.id, (this.#inputs.get(surface.id) ?? 0) + 1);
      this.#holding.add(surface.id);
      this.#onHeld();
    }));
  }

  unwatch(surface: DocumentSurface): void {
    const stop = this.#watches.get(surface);
    this.#watches.delete(surface);
    // Una registrazione nuova con la stessa identità tiene il suo stato.
    const current = this.#surfaces.get(surface.id);
    if (current === undefined || current === surface) this.#holding.delete(surface.id);
    try {
      stop?.();
    } catch (error) {
      console.error(error);
    }
  }

  clear(): void {
    this.#holding.clear();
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
  /// in tempo, non ferma le altre: chi deve saperlo usa `record`.
  commit(): Promise<void> | null {
    const waits: Promise<void>[] = [];
    for (const surface of this.holders()) {
      try {
        const done = surface.commitPending?.();
        if (done instanceof Promise) waits.push(inTime(done).then(() => {}).catch((error: unknown) => console.error(error)));
      } catch (error) {
        console.error(error);
      }
    }
    return waits.length ? Promise.all(waits).then(() => undefined) : null;
  }

  /// `commit`, e poi l'attesa delle scritture in viaggio: per chi salva. Un
  /// rifiuto o un host che tace non fermano il salvataggio di ciò che c'è.
  commitAndLand(): Promise<void> | null {
    const held = this.commit();
    if (!held && !this.inFlight) return null;
    return (held ?? Promise.resolve()).then(async () => {
      await Promise.all(this.#landings().map((landing) => inTime(landing).catch((error: unknown) => console.error(error))));
    });
  }

  /// Le attese delle scritture in viaggio. `gone` riceve chi ha rifiutato, e
  /// con quale errore.
  #landings(gone?: Map<string, unknown>): Promise<void>[] {
    return [...this.#surfaces.values()].flatMap(({ id, inFlight }) => inFlight?.any()
      ? [inFlight.landed().catch((error: unknown) => {
        gone?.set(id, error);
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
    let start: ReadonlyMap<string, string> = new Map();
    /// Ci si ferma qui: la ragione, o `null` se ciò che manca si lascia. `told`
    /// se l'errore è di scritture già perse (una riapertura fallita).
    const stop = (reason: string, told = false): string | null => {
      const silent = reason === t("document.held_no_answer") || reason === t("grid.leap.waiting");
      if (closing && (silent || told) && this.#sameAs(start)) {
        if (again) {
          closing.leave(this);
          return null;
        }
        this.#silent = this.#marks();
        return t("document.held_leave", { reason });
      }
      if (closing) this.#silent = new Map();
      return this.any ? withExit(reason) : reason;
    };
    for (let round = 0; this.any || this.inFlight; round++) {
      if (round >= MAX_ROUNDS || (round > 0 && Date.now() >= until)) return stop(t("document.held_no_answer"));
      const gone = new Map<string, unknown>();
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
          const done = surface.commitPending?.();
          return done instanceof Promise ? inTime(done, until - Date.now()) : done;
        });
        // Dopo la conferma: una cella aperta è diventata una scrittura.
        if (round === 0) start = this.#marks();
        const outcomes = await Promise.all([inTime(landing, until - Date.now()), ...commits]);
        changes = differs.some((differ, i) => differ && outcomes[i + 1] !== "nothing");
      } catch (error) {
        // Nessuna risposta, ma la sessione ha già tutto: il file lo avrà.
        const all = !this.any && !this.inFlight && session.accepted() !== accepted;
        const reason = heldReason(error);
        if (all && reason === t("document.held_no_answer")) return null;
        const told = [...gone.values()].includes(error) && this.#outstanding().every(({ id }) => gone.has(id));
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
