// Come Vitest divide i file fra le parti della CI (`--shard=1/3`).
//
// Di suo li divide per l'hash del percorso: lo stesso numero di file per parte,
// ma i pesanti dove capita. Dicembre 2026: 15, 23 e 35 minuti di prove nelle
// tre parti, e la PR aspetta la più lunga. Qui i file si mettono in fila dal
// più pesante e si danno a turno, avanti e indietro (1 2 3 3 2 1): le stesse
// prove fanno 24, 25 e 24. Il peso si stima senza un elenco di tempi, che
// resterebbe indietro: prima le prove che montano l'app intera (`.e2e.`), poi
// le altre, dentro ogni gruppo le più grandi. Ogni file sta in una parte sola.

import { statSync } from "node:fs";
import { BaseSequencer } from "vitest/node";

/**
 * Gli elementi della parte `index` (da 1) su `count`.
 *
 * @template T
 * @param {readonly T[]} items
 * @param {{ index: number, count: number }} shard
 * @param {(item: T) => { path: string, size: number }} describe
 * @returns {T[]}
 */
export function partOf(items, { index, count }, describe) {
  const heavy = (path) => (path.includes(".e2e.") ? 0 : 1);
  return items
    .map((item) => ({ item, ...describe(item) }))
    .sort((a, b) => heavy(a.path) - heavy(b.path) || b.size - a.size || (a.path < b.path ? -1 : 1))
    .filter((_, place) => {
      const step = place % (2 * count);
      return (step < count ? step : 2 * count - 1 - step) === index - 1;
    })
    .map(({ item }) => item);
}

export class WeightedSequencer extends BaseSequencer {
  async shard(files) {
    return partOf(files, this.ctx.config.shard, (file) => ({ path: file.moduleId, size: statSync(file.moduleId).size }));
  }
}
