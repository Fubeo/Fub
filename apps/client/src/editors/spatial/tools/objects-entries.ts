// Le voci dell'albero degli oggetti (`objects.ts`), cercate per chiave.
import type { TreeEntry } from "./objects";

/// Dove sta una voce: chi la contiene, `null` in cima, e i suoi fratelli in
/// ordine di documento.
export interface Spot {
  readonly entry: TreeEntry;
  readonly parent: TreeEntry | null;
  readonly list: readonly TreeEntry[];
}

/// Dove sta la voce `key` in `list`, anche senza riga; `null` se non c'è.
export function spotIn(list: readonly TreeEntry[], key: string, parent: TreeEntry | null = null): Spot | null {
  for (const entry of list) {
    if (entry.key === key) return { entry, parent, list };
    const inner = spotIn(entry.children, key, entry);
    if (inner !== null) return inner;
  }
  return null;
}

/// Il segno di dove andrebbe ciò che si trascina: una linea sopra o sotto la
/// riga `index`, rientrata di `depth` passi, o la riga che lo accoglie.
export interface DropMark {
  readonly index: number;
  readonly place: "before" | "after" | "inside";
  readonly depth: number;
}
