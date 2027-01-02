// I pezzi di `DocumentSession` che non hanno stato: le forme di ciò che la
// sessione tiene, e piccole funzioni sulle basi, le bozze e le letture.
import type { WriteBase } from "../host/contract";
import { isErrorKind } from "../host/errors";
import { t } from "../i18n/strings";
import type { DocumentSessionEvent, SessionPort } from "./document-session-contract";
import { inTime, LEAVE_WAIT_MS } from "./document-session-held";
import { rebaseGridJournalText } from "./grid-journal";
import type { Outcome } from "./saving";

export interface SessionState {
  text: string;
  base: WriteBase;
  dirty: boolean;
  result: Outcome;
  echoes: number;
  suspended: boolean;
  pendingDeletion: boolean;
  lifecycle: "open" | "closed";
}

export interface DraftWork {
  readonly id: string;
  readonly generation: number;
  readonly promise: Promise<void>;
}

export interface DraftOutcome {
  readonly generation: number;
  readonly succeeded: boolean;
  /// La bozza ha dentro anche il testo tenuto dalle superfici. Falso quando una
  /// non ha saputo dirlo: quel testo vive ancora soltanto nella pagina.
  readonly whole: boolean;
}

export function copyBase(base: WriteBase): WriteBase {
  return base.kind === "dictated"
    ? { kind: "dictated" }
    : { kind: "descends_from", value: base.value };
}

export type SessionListener = (event: DocumentSessionEvent) => void | Promise<void>;

/// Ciò che la collezione dà alla sua sessione.
export interface SessionHooks {
  emit(event: DocumentSessionEvent): void | Promise<void>;
  /// Il testo della sessione è il giornale delle celle di una cartella
  /// (`text_kind` `grid_journal`): salvarlo lo mette nei byte.
  journal(): boolean;
  /// La sessione è chiusa, e il suo documento è passato a un'altra (`ClosedWrites`).
  replaced(): boolean;
  /// `id`, un nome di prima, è adesso di un'altra sessione dello stesso vault.
  taken(id: string): boolean;
  draftSucceeded(id: string): void;
  draftFailed(id: string): void;
}

/// L'errore di un testo che nessuno ha più davanti e che non è entrato.
export function notLeft(): Error {
  return new Error(t("document.held_lost"));
}

/// Ciò che resta di un giornale dopo che `written` è andato nei byte. Un testo
/// che non è un giornale resta com'è, sporco: l'host lo rifiuterà al prossimo
/// salvataggio, e niente si perde.
export function journalLeft(text: string, written: string): string {
  try {
    return rebaseGridJournalText(text, written);
  } catch {
    return text;
  }
}

/// Il file contro cui si è detto «Mantieni il mio testo»: la sua revisione, o
/// `null` se non si è potuta leggere.
export function chosenFile(port: SessionPort, id: string): Promise<string | null> {
  return port.readDocument(id).then((source) => source.revision, () => null);
}

/// La base dell'ultima scrittura di una sessione già chiusa. Nessuno è più
/// davanti a un conflitto, quindi si scrive soltanto sul file che si conosceva:
/// quello da cui il testo discende, quello della scelta (`chosen`), o nessuno
/// per una nota mai nata. Ogni altro caso è un errore, e il testo va in bozza.
export async function baseAfterClose(
  port: SessionPort, id: string, base: WriteBase, chosen: Promise<string | null> | null,
): Promise<WriteBase> {
  if (base.kind === "dictated" && chosen !== null) {
    const revision = await chosen;
    if (revision === null) throw notLeft();
    return { kind: "descends_from", value: revision };
  }
  if (base.kind === "dictated") {
    const there = await port.readDocument(id).then(() => true, (error: unknown) => {
      if (isErrorKind(error, "not_found")) return false;
      throw error;
    });
    if (there) throw notLeft();
  }
  return base;
}

/// Le sessioni chiuse che hanno ancora una scrittura in corso, per vault e
/// documento. **L'unico posto** che decide a chi tocca il documento:
///
/// - chi lo riapre le aspetta (`settled`), al più `LEAVE_WAIT_MS`, e parte da
///   ciò che hanno lasciato;
/// - se non finiscono in tempo il documento è di chi arriva (`take`): da lì non
///   scrivono più né file né bozza, e la sessione lo dice.
export class ClosedWrites<Session extends object> {
  readonly #writing = new Map<string, Map<Session, Promise<void>>>();
  readonly #replaced = new WeakSet<Session>();

  /// `after` corre quando la scrittura è finita, se intanto il documento è passato ad altri.
  add(key: string, session: Session, writing: Promise<void>, after: () => void): void {
    const all = this.#writing.get(key) ?? new Map<Session, Promise<void>>();
    this.#writing.set(key, all);
    all.set(session, writing.then(() => {
      all.delete(session);
      if (all.size === 0 && this.#writing.get(key) === all) this.#writing.delete(key);
      if (this.#replaced.has(session)) after();
    }));
  }

  take(key: string): void {
    for (const session of this.#writing.get(key)?.keys() ?? []) this.#replaced.add(session);
  }

  replaced(session: Session): boolean {
    return this.#replaced.has(session);
  }

  /// L'attesa di chi apre il documento `id`, o di chi recupera le bozze di tutto
  /// il vault (`id` assente); `null` se non c'è nessuno da aspettare.
  settled(vault: string | null, id?: string): Promise<void> | null {
    const wanted = documentKey(id ?? "", vault);
    const waits = [...this.#writing].filter(([key]) => id === undefined ? key.startsWith(wanted) : key === wanted)
      .flatMap(([, all]) => [...all.values()]);
    return waits.length ? inTime(Promise.all(waits), LEAVE_WAIT_MS).then(() => {}, () => {}) : null;
  }
}

/// I documenti sporchi la cui ultima bozza non si è scritta. L'avviso è uno per
/// tutti: `failed` e `written` dicono vero quando l'insieme si apre e si svuota.
export class BlindDrafts {
  readonly #ids = new Set<string>();
  readonly #unsaved: (id: string) => boolean;

  constructor(unsaved: (id: string) => boolean) {
    this.#unsaved = unsaved;
  }

  /// Chi si è salvato o chiuso non ha più niente da mettere in bozza.
  any(): boolean {
    for (const id of this.#ids) if (!this.#unsaved(id)) this.#ids.delete(id);
    return this.#ids.size > 0;
  }

  failed(id: string): boolean {
    const first = !this.any();
    this.#ids.add(id);
    return first;
  }

  written(id: string): boolean {
    return this.#ids.delete(id) && !this.any();
  }

  /// La rinomina da `from` a `to`, fatta da `move`.
  renaming(from: string, to: string, move: () => void): void {
    const blind = this.#ids.delete(from);
    move();
    if (blind) this.#ids.add(to);
  }
}

/// La chiave di un documento nel suo vault.
export function documentKey(id: string, vault: string | null): string {
  return `${vault ?? ""}\u0000${id}`;
}

/// La lettura di un documento cancellato mentre si apriva: chi apre la riconosce
/// e non la racconta come un guasto.
class DocumentDeletedDuringRead extends Error {
  constructor(id: string) {
    super(`document ${id} was deleted while it was loading`);
    this.name = "DocumentDeletedDuringRead";
  }
}

export function failDeletedRead(id: string): never {
  throw new DocumentDeletedDuringRead(id);
}

export function isDocumentDeletedDuringRead(error: unknown): boolean {
  return error instanceof DocumentDeletedDuringRead;
}
