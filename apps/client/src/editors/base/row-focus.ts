// Il fuoco di Bacheca, Schede, Elenco e Mappa fra un disegno e l'altro: la
// vista si rifà a ogni nota salvata nel vault, e senza questo la tastiera
// ricomincerebbe da capo.

/// Ciò che apre una nota: il titolo di una scheda o un segnaposto.
const OPENERS = "article[data-doc] > button:first-child, .base-map-marker[data-doc]";

const docOf = (opener: Element): string | null => opener.closest("[data-doc]")!.getAttribute("data-doc");
const groupOf = (opener: Element): string | null => opener.closest("[data-group]")?.getAttribute("data-group") ?? null;

/// Prima di un ridisegno di `body`; ciò che torna, chiamato dopo, rimette il
/// fuoco sulla stessa nota (o sul titolo dello stesso gruppo, o sullo stesso
/// comando, se è rimasto), se intanto non l'ha preso altro. La vista scorre fin
/// lì solo se la nota ha cambiato corsia.
export function keepRowFocus(body: HTMLElement): () => void {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement || active instanceof SVGElement) || !body.contains(active)) return () => {};
  const doc = active.matches(OPENERS) ? docOf(active) : null;
  const group = groupOf(active);
  const toggle = active.matches(".base-group-toggle");
  return () => {
    if (document.activeElement !== null && document.activeElement !== document.body) return;
    if (body.contains(active)) { active.focus({ preventScroll: true }); return; }
    if (toggle && group !== null) { body.querySelector<HTMLElement>(`[data-group="${CSS.escape(group)}"] .base-group-toggle`)?.focus({ preventScroll: true }); return; }
    if (doc === null) return;
    const same = [...body.querySelectorAll<HTMLElement | SVGElement>(OPENERS)].filter((each) => docOf(each) === doc);
    const next = same.find((each) => groupOf(each) === group) ?? same[0];
    next?.focus({ preventScroll: groupOf(next) === group });
  };
}
