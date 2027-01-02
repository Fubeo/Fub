// La battitura arrivata dopo l'ultima copia del documento (i byte da cui si è
// aperto, o l'ultima serializzazione), per ridarla a un motore nuovo quando
// quello di adesso cade.
//
// Si tiene solo ciò che si può ridare senza indovinare: lettere, cancellature,
// a capo e tabulazioni nel corpo, con la selezione da cui sono partite e quella
// che hanno lasciato. Le posizioni sono quelle del documento che dà quei byte, e
// un documento riaperto dagli stessi byte ha le stesse. Il primo comando di
// un altro tipo chiude l'elenco: ciò che viene dopo ne dipende, e non si ridà.
import type { DocCommandExtra } from "./client";
import type { DocPos, DocSelection } from "./protocol";

/** Un comando eseguito, da rifare uguale. */
export interface TypedCommand {
  /** `null`: il cursore del documento appena aperto, che nessuno aveva ancora scelto. */
  readonly selection: DocSelection | null;
  readonly command: string;
  readonly params: unknown;
  readonly extra: DocCommandExtra | undefined;
  /** La selezione che ha lasciato: rifatto, deve lasciare la stessa. */
  readonly after: DocSelection;
}

/** Ciò che si sa di quel che è arrivato dopo una copia. */
export interface TypedSince {
  /** Il numero della copia (`TypedLog.copied`). */
  readonly copy: number;
  readonly commands: readonly TypedCommand[];
  /** `commands` è tutto ciò che ha cambiato il documento dopo la copia. */
  readonly whole: boolean;
}

const TYPING = new Set([
  "text.insert",
  "text.backspace",
  "text.delete",
  "text.deleteWordBack",
  "text.deleteWordForward",
  "text.newParagraph",
  "text.lineBreak",
  "text.tab",
  "text.backTab",
]);
/** Spostano solo la selezione: la formattazione scelta al cursore e non ancora usata si lascia. */
const MOVES = /^(caret|select)\./;
/** Non toccano né il documento né ciò che aspetta al cursore. */
const LOOKS = /^view\.|^edit\.copy$/;

/** Oltre, si smette di segnare: fra due copie passano pochi secondi. */
const MAX_COMMANDS = 2_000;
const MAX_CHARS = 256 * 1024;

const textOf = (params: unknown): string => {
  const text = (params as { readonly text?: unknown } | null | undefined)?.text;
  return typeof text === "string" ? text : "";
};
/** La selezione senza il nome del suo posto, che vale solo per il motore che l'ha dato. */
export const unplaced = ({ place: _, ...ends }: DocSelection): DocSelection => ends;
const samePos = (a: DocPos, b: DocPos): boolean =>
  a.off === b.off && JSON.stringify([a.story, a.path]) === JSON.stringify([b.story, b.path]);
/** Gli stessi estremi. */
export const sameEnds = (a: DocSelection, b: DocSelection): boolean => samePos(a.anchor, b.anchor) && samePos(a.focus, b.focus);

export class TypedLog {
  #copy = 0;
  #commands: TypedCommand[] = [];
  #chars = 0;
  #whole = true;
  /**
   * Il motore può avere al cursore una formattazione scelta e non ancora usata:
   * non sta nei byte, e la lettera dopo, ridata, non l'avrebbe.
   */
  #waiting = false;
  /** Dall'apertura nessun comando ha scelto o cambiato niente: senza selezione si scrive dove si apre. */
  #fresh = true;

  /** Una copia nuova, che ha dentro tutto ciò che è arrivato finora. */
  copied(): number {
    this.#fresh = false;
    this.#start(!this.#waiting);
    return this.#copy;
  }

  /** Il documento si è aperto. `redone`: ci si è già ridata della battitura, che non si ridà una seconda volta. */
  opened(redone: boolean): number {
    this.#waiting = false;
    this.#fresh = !redone;
    this.#start(!redone);
    return this.#copy;
  }

  #start(whole: boolean): void {
    this.#copy += 1;
    this.#commands = [];
    this.#chars = 0;
    this.#whole = whole;
  }

  get copy(): number {
    return this.#copy;
  }

  since(): TypedSince {
    return { copy: this.#copy, commands: this.#commands, whole: this.#whole };
  }

  /** Ha cambiato il documento qualcosa che non si ridà. */
  stop(): void {
    this.#whole = false;
  }

  /** Un comando eseguito, nell'ordine delle risposte. */
  ran(selection: DocSelection | null, command: string, params: unknown, extra: DocCommandExtra | undefined, after: DocSelection, changed: boolean): void {
    const fresh = this.#fresh;
    if (selection !== null || changed || MOVES.test(command)) this.#fresh = false;
    if (TYPING.has(command)) {
      this.#waiting = command !== "text.insert" || textOf(params) === "";
      if (!changed || !this.#whole) return;
      this.#chars += textOf(params).length;
      const from = selection ?? (fresh ? after : null);
      const plain = from !== null && from.cells === undefined && from.anchor.story === "body" && from.focus.story === "body" && !extra?.also?.length;
      if (!plain || this.#commands.length >= MAX_COMMANDS || this.#chars > MAX_CHARS) this.stop();
      else this.#commands.push({ selection, command, params, extra, after });
      return;
    }
    if (changed) this.stop();
    // Senza un riquadro è il motore che se lo manda da sé, e al cursore non sceglie niente.
    if ((selection === null && extra?.pane === undefined) || LOOKS.test(command)) return;
    this.#waiting = !MOVES.test(command);
    if (this.#waiting) this.stop();
  }
}
