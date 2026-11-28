// Le pagine da esportare, come le scrive la persona nella sezione «Uscita»
// dello spazio «Esporta in PDF» (`sections/output.ts`; il prototipo
// `pxMarkRange`, riga 4734). Un modulo a sé: lo leggono il pannello e i fogli
// (`pages.ts`), senza che i fogli carichino le sezioni.

/// Le pagine di un intervallo come lo scrive la persona («1-3, 5»), contate da
/// 1 nell'ordine dei fogli. Le parti che non si leggono non contano, come nel
/// prototipo; `null` se non resta niente: allora valgono tutte le pagine. Un
/// intervallo scritto alla rovescia («5-3») vale da 3 a 5; uno smisurato si
/// ferma a `limit` pagine, perché il conto non cresca senza fine.
export function pageRangeOf(text: string, limit = 10_000): ReadonlySet<number> | null {
  const pages = new Set<number>();
  for (const part of text.split(",")) {
    const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(part.trim());
    if (!match) continue;
    const a = Number(match[1]);
    const b = Number(match[2] ?? match[1]);
    const from = Math.max(1, Math.min(a, b));
    const to = Math.min(Math.max(a, b), limit);
    for (let page = from; page <= to; page++) pages.add(page);
  }
  return pages.size > 0 ? pages : null;
}
