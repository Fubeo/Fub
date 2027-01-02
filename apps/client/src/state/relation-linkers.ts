// «Collegata da»: le note che legano questa con una Relazione, chiave per
// chiave, per la riga di sola lettura in fondo alle proprietà della testata.
//
// Il dato è dell'indice del kernel: la foglia `fub:property-link` di
// `query_index` (`host/query.ts`, `relationLinkers`) risponde «chi lega `doc`
// nella chiave `key`». Qui si fa una domanda per ogni chiave che il registro
// dichiara Relazione e si rilegge quando un'altra nota può aver cambiato le
// sue Relazioni. Niente si scrive, in nessuna nota.
//
// È la gemella di `fub_features::properties::linked_from`
// (`crates/fub-features/src/properties/relation.rs`): stessa regola (contano
// solo le chiavi dichiarate Relazione o Persone, una foglia per chiave), letta dal
// client perché i dati passano da `query_index` e non da un comando che li
// restituisce. Cambiare la regola di qua vuol dire cambiarla anche di là, e
// ognuna ha i suoi test (`relation-linkers.test.ts`, i test di `relation.rs`).
//
// La riga è un ornamento come la riga dei dati (`note-facts.ts`): una lettura
// che fallisce (anche `unserved`, l'indice che non c'è ancora) lascia vuoto
// il suo gruppo, e la riga torna al segnale `documents`.

import type { DocumentMatch, Page, Paged } from "../host/contract";
import { relationLinkers } from "../host/query";
import type { PropertyTypes } from "../editors/text/profiles/markdown/page/properties/kind";
import { Race } from "../ui/race";
import { onEvent } from "./kernel";
import { on } from "./store";

/// Quanti nomi mostra una riga; gli altri sono «e altre N».
export const LINKERS_SHOWN = 20;
/// Quante chiavi si chiedono in una lettura, al più: oltre, le altre non si
/// chiedono (il pannello Collegamenti le mostra comunque tutte).
export const MAX_RELATION_KEYS = 32;
/// Quanto si raccolgono le occasioni di rilettura prima di rileggere.
export const LINKERS_SETTLE_MS = 150;

/// Le note che legano la nota con una Relazione.
export interface LinkerGroup {
  /// La chiave della Relazione, esatta com'è nel registro.
  readonly key: string;
  /// Al più `LINKERS_SHOWN` note, nell'ordine dell'indice (per id).
  readonly docs: readonly string[];
  /// Quante altre ce ne sono oltre `docs`: `total - docs.length`, mai sotto 0.
  readonly more: number;
}

/// I gruppi, uno per chiave nell'ordine di `relationKeys`; solo quelli non
/// vuoti.
export type RelationLinkers = readonly LinkerGroup[];

/// La lettura di una chiave: sostituibile nei test.
export interface RelationLinkersPorts {
  linkers(doc: string, key: string, window: Page): Promise<Paged<DocumentMatch>>;
}

/// La porta vera: la foglia `fub:property-link` dell'indice del vault aperto.
export const INDEX_LINKER_PORTS: RelationLinkersPorts = {
  linkers: (doc, key, window) => relationLinkers(doc, key, window),
};

/// Il confronto delle chiavi di una `BTreeMap<String, _>` di Rust: byte per
/// byte in UTF-8, cioè per punto di codice (non per unità UTF-16, che mette
/// le coppie surrogate prima di U+E000…U+FFFF).
function byCodePoint(a: string, b: string): number {
  const left = [...a];
  const right = [...b];
  const length = Math.min(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const diff = left[index]!.codePointAt(0)! - right[index]!.codePointAt(0)!;
    if (diff !== 0) return diff;
  }
  return left.length - right.length;
}

/// Le chiavi che legano note, dichiarate Relazione o Persone, nell'ordine della `BTreeMap` del core
/// (`PropertyTypes::relations`, `crates/fub-abi/src/model/property.rs`).
export function relationKeys(types: PropertyTypes): string[] {
  const keys: string[] = [];
  for (const [key, type] of types) if (type === "relation" || type === "people") keys.push(key);
  return keys.sort(byCodePoint);
}

/// Gemella di `fub_features::properties::linked_from`: una foglia per chiave
/// dichiarata Relazione o Persone (al più `MAX_RELATION_KEYS`), tutte insieme. Una che
/// fallisce lascia vuoto il suo gruppo: non è un guasto, come in
/// `backlinks.rs`. L'ordine dei nomi è quello dell'indice; qui non si
/// riordina.
export async function readRelationLinkers(
  doc: string,
  types: PropertyTypes,
  ports: RelationLinkersPorts = INDEX_LINKER_PORTS,
): Promise<RelationLinkers> {
  const keys = relationKeys(types).slice(0, MAX_RELATION_KEYS);
  if (keys.length === 0) return [];
  const window: Page = { offset: 0, limit: LINKERS_SHOWN };
  const pages = await Promise.all(keys.map((key) => ports.linkers(doc, key, window).catch(() => null)));
  const groups: LinkerGroup[] = [];
  keys.forEach((key, index) => {
    const page = pages[index];
    if (!page || page.items.length === 0) return;
    const docs = page.items.slice(0, LINKERS_SHOWN).map((match) => match.doc);
    groups.push({ key, docs, more: Math.max(0, page.total - docs.length) });
  });
  return groups;
}

/// Lo stesso contenuto, per non ridisegnare una testata uguale.
export function sameLinkers(a: RelationLinkers | null, b: RelationLinkers | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.length === b.length && a.every((group, index) => {
    const other = b[index]!;
    return group.key === other.key && group.more === other.more
      && group.docs.length === other.docs.length && group.docs.every((doc, at) => doc === other.docs[at]);
  });
}

/// Quando rileggere: `again` a ogni occasione, `doc()` la nota, `keys()` le
/// chiavi Relazione di adesso. Torna lo smontaggio.
export type LinkersWatch = (doc: () => string, keys: () => readonly string[], again: () => void) => () => void;

/// Vero se il `document_changed` di **qualunque** nota può aver cambiato chi
/// lega questa: una nota che la lega cambia sé stessa, non questa. Senza
/// `changes` il kernel non sa cosa è cambiato, e si rilegge.
export function changeTouchesLinkers(changes: { aspects: readonly string[]; properties: readonly string[] } | null | undefined, keys: readonly string[]): boolean {
  if (!changes) return true;
  if (changes.aspects.includes("links")) return true;
  return changes.aspects.includes("frontmatter") && changes.properties.some((key) => keys.includes(key));
}

/// Le occasioni vere: il segnale `documents` (l'indice pronto o rifatto), un
/// `document_changed` che tocca link o chiavi Relazione, un lotto, una nota
/// tolta o rinominata. Si raccolgono per `LINKERS_SETTLE_MS`: un
/// `document_changed` segue un salvataggio, mai una battuta.
export const LINKERS_WATCH: LinkersWatch = (_doc, keys, again) => {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const soon = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      again();
    }, LINKERS_SETTLE_MS);
  };
  const stops = [
    on("documents", soon),
    onEvent("document_changed", (event) => {
      if (changeTouchesLinkers(event.changes, keys())) soon();
    }),
    onEvent("batch_ended", soon),
    onEvent("document_removed", soon),
    onEvent("document_renamed", soon),
  ];
  return () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    stops.forEach((stop) => stop());
  };
};

/// Segue «Collegata da» di `doc()` finché non si chiama lo smontaggio: un
/// primo giro subito, poi uno a ogni occasione di `watch`. `doc()` e
/// `types()` si rileggono a ogni giro (una rinomina, un registro nuovo). Un
/// giro nuovo supera il vecchio: una risposta vecchia non arriva mai dopo una
/// nuova. Torna lo smontaggio, che toglie listener e timer.
export function followRelationLinkers(
  doc: () => string,
  types: () => PropertyTypes,
  draw: (linkers: RelationLinkers) => void,
  ports: RelationLinkersPorts = INDEX_LINKER_PORTS,
  watch: LinkersWatch = LINKERS_WATCH,
): { stop(): void; again(): void } {
  const race = new Race();
  let stopped = false;
  const again = (): void => {
    if (stopped) return;
    void race.last(async (expected) => {
      const linkers = await expected(readRelationLinkers(doc(), types(), ports));
      if (!stopped) draw(linkers);
    });
  };
  const stopWatching = watch(doc, () => relationKeys(types()), again);
  again();
  return {
    stop() {
      if (stopped) return;
      stopped = true;
      race.cancel();
      stopWatching();
    },
    again,
  };
}
