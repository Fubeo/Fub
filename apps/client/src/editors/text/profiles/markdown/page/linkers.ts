// «Collegata da» per la testata: chi segue le note che legano questa con una
// Relazione (`state/relation-linkers.ts`) e tiene l'ultima risposta, come
// `noteTypeSource` tiene il tipo. Una risposta diversa rifà la testata; una
// uguale no.
import type { Lifetime } from "../../../../../ui/lifetime";
import { followRelationLinkers, sameLinkers, type RelationLinkers } from "../../../../../state/relation-linkers";
import type { PropertyTypes } from "./properties/kind";

export interface RelationLinkersSourceOptions {
  /// La nota di adesso (una rinomina la cambia).
  readonly doc: () => string;
  /// Il registro dei tipi di adesso: dice quali chiavi sono Relazioni.
  readonly types: () => PropertyTypes;
  /// La risposta è arrivata ed è diversa: la testata si rifà.
  readonly changed: () => void;
  /// Chiusa, smette di seguire: niente listener, timer né disegni dopo.
  readonly lifetime: Lifetime;
}

export interface RelationLinkersSource {
  /// L'ultima risposta; `null` finché non ne è arrivata una.
  current(): RelationLinkers | null;
  /// Rilegge subito: il registro dei tipi è cambiato.
  refresh(): void;
}

export function relationLinkersSource(options: RelationLinkersSourceOptions): RelationLinkersSource {
  let known: RelationLinkers | null = null;
  const follow = followRelationLinkers(options.doc, options.types, (next) => {
    if (options.lifetime.closed || sameLinkers(known, next)) return;
    // La prima risposta vuota non cambia ciò che la testata mostra.
    const shown = known ?? [];
    known = next;
    if (!sameLinkers(shown, next)) options.changed();
  });
  options.lifetime.add(() => follow.stop());
  return {
    current: () => known,
    refresh: () => follow.again(),
  };
}
