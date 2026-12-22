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

/// Quante volte si ripassa se intanto si continua a scrivere. Oltre, è una
/// superficie che non smette mai di dire che ne tiene.
const MAX_ROUNDS = 100;

/// Un testo che non è entrato nella sessione: di quale documento, e perché.
export interface HeldRefusal {
  readonly doc: string;
  readonly reason: string;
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
/// scrive davanti a una finestra che non si chiude mai. Un'attesa scaduta dice
/// già di riprovare.
export function withExit(reason: string): string {
  if (reason === t("document.held_no_answer")) return reason;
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
  /// Gli avvisi di testo nuovo: dicono se si è scritto mentre si registrava.
  #inputs = 0;

  /// L'ultima bozza composta (`draft`) ha dentro tutto il testo tenuto.
  inDraft = true;

  constructor(surfaces: ReadonlyMap<string, DocumentSurface>, onHeld: () => void) {
    this.#surfaces = surfaces;
    this.#onHeld = onHeld;
  }

  get any(): boolean {
    return this.#holding.size > 0;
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
      this.#inputs++;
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
  async record(session: HeldSession, ms = HELD_WAIT_MS): Promise<string | null> {
    const until = Date.now() + ms;
    for (let round = 0; this.any; round++) {
      if (round >= MAX_ROUNDS || Date.now() >= until) return t("document.held_no_answer");
      const holders = this.holders();
      const inputs = this.#inputs;
      const accepted = session.accepted();
      const text = session.text();
      let changes: boolean;
      try {
        const differs = holders.map((surface) => (surface.pendingText?.() ?? null) !== text);
        const outcomes = await Promise.all(holders.map((surface): CommitOutcome | Promise<CommitOutcome> => {
          const done = surface.commitPending?.();
          return done instanceof Promise ? inTime(done, until - Date.now()) : done;
        }));
        changes = differs.some((differ, i) => differ && outcomes[i] !== "nothing");
      } catch (error) {
        return this.any ? withExit(heldReason(error)) : heldReason(error);
      }
      if (this.#inputs !== inputs) continue;
      if (this.any) return withExit(t("document.held_refused"));
      if (changes && session.accepted() === accepted) return t("document.held_lost");
    }
    return null;
  }
}
