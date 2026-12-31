// Il testo scritto in un campo e non ancora confermato, quando il campo passa a
// un altro elemento: scegliere un'altra scheda o un altro filo col dito sulla
// lavagna arriva prima del `change` del campo, che a quel punto mostra già
// l'elemento nuovo. La regola è una per la riga delle opzioni e per
// l'ispettore: il testo va all'elemento di prima, se si poteva scrivere e se il
// campo dice davvero altro da ciò che gli si era messo.

/** Un testo da scrivere sull'elemento `id`, che il campo non mostra più. */
export interface LeftText {
  readonly id: string;
  readonly text: string;
}

/** Di chi è il testo di un campo, e che cosa diceva l'ultima volta che si è letto o confermato. */
export interface TypedText {
  /** L'elemento che il campo mostra, o `null`. */
  owner(): string | null;
  /** Il campo dice `value`, che non è ciò che vi si è messo o confermato, anche se adesso non si può scrivere. */
  differs(value: string): boolean;
  /** Il campo si può scrivere e dice `value`, che non è ciò che vi si è messo o confermato. */
  dirty(value: string): boolean;
  /**
   * Il campo mostra `id`. `text` è ciò che vi si è messo o confermato; senza,
   * il campo è di chi scrive e il testo di partenza resta quello di prima.
   */
  shows(id: string, editable: boolean, text?: string): void;
  /**
   * Il campo sta per mostrare `next` (`null`: niente) e dice `value`: il testo
   * da scrivere sull'elemento di prima, o `null`. Il campo non è più suo: lo
   * stesso testo non esce due volte.
   */
  leave(next: string | null, value: string): LeftText | null;
}

/**
 * L'etichetta come la dice un campo di una riga: ogni a capo è uno spazio, come
 * sul filo. Il campo da solo li toglierebbe, attaccando le parole e facendo
 * passare per scritta a mano un'etichetta che nessuno ha toccato.
 */
export function onOneLine(text: string): string {
  return text.replace(/\r\n|[\r\n]/g, " ");
}

export function typedText(): TypedText {
  let owner: string | null = null;
  let base = "";
  let editable = false;
  const differs = (value: string): boolean => owner !== null && value !== base;
  return {
    owner: () => owner,
    differs,
    dirty: (value) => editable && differs(value),
    shows(id, canEdit, text) {
      owner = id;
      editable = canEdit;
      if (text !== undefined) base = text;
    },
    leave(next, value) {
      if (owner === null || owner === next) return null;
      const left = editable && value !== base ? { id: owner, text: value } : null;
      owner = null;
      return left;
    },
  };
}
