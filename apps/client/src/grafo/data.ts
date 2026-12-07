// Domande del grafo all'indice tramite `host/query.ts` (T4).
import type { LinkDirection } from "../host/contract";
import { neighbors, vaultEntries, WITHOUT_PAGE } from "../host/query";

export interface ReachResult {
  d: Map<string, number>;
  via: Map<string, string>;
}

/** Visita in ampiezza da `seed`, nell'ordine di distanza e percorso del kernel. */
export async function reach(
  seed: string,
  direction: LinkDirection,
  depth: number,
): Promise<ReachResult> {
  const page = await neighbors([seed], direction, depth, WITHOUT_PAGE);
  const d = new Map<string, number>();
  const via = new Map<string, string>();
  d.set(seed, 0);
  for (const item of page.items) {
    if (!d.has(item.doc)) {
      d.set(item.doc, item.depth);
      via.set(item.doc, item.via);
    }
  }
  return { d, via };
}

/** Tutti gli archi uscenti di `docs`, come insieme di chiavi `via\0doc`. */
export async function linkPairs(docs: readonly string[]): Promise<Set<string>> {
  if (docs.length === 0) return new Set();
  const page = await neighbors(docs, "outbound", 1, WITHOUT_PAGE);
  const pairs = new Set<string>();
  for (const item of page.items) {
    pairs.add(`${item.via}\u0000${item.doc}`);
  }
  return pairs;
}

/** Percorsi di tutti gli allegati nel vault. */
export async function assetDocs(): Promise<Set<string>> {
  const page = await vaultEntries(WITHOUT_PAGE, "asset");
  return new Set(page.items.map((entry) => entry.id));
}
