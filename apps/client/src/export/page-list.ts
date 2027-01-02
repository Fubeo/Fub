// L'elenco delle pagine che `pdf.write_pages` scrive (`ElencoPagine`,
// versione 1), dai fogli impaginati: lo usano l'esportazione chiesta da fuori
// (`headless-run.ts`, T79) e «Esporta» dello spazio (`space.ts`), che
// misurano gli stessi fogli allo stesso modo.

import type { TocHeading } from "./paginate/toc";
import type { PrintLayout, SlicedResult } from "./paginate/slices";
import { measureSheets, type ProbeFace, type ProbeItem, type ProbeOptions } from "./probe";

/// Il livello più profondo di un segnalibro (`MAX_LIVELLO_SEGNALIBRO`).
const MAX_BOOKMARK_LEVEL = 6;

/// Un segnalibro del PDF: un titolo, il suo livello, la sua pagina e dove
/// comincia sulla pagina (`Segnalibro`).
export interface Bookmark {
  readonly titolo: string;
  readonly livello: number;
  readonly pagina: number;
  readonly y: number;
}

/// I segnalibri dai titoli della nota: la pagina del PDF (frontespizio e
/// indice compresi) e dove comincia il titolo sulla pagina. `sheets` sono i
/// fogli che escono: con un intervallo di pagine non sono tutti, un segnalibro
/// punterebbe alla pagina sbagliata, e si lasciano fuori.
export function bookmarksOf(result: SlicedResult, headings: readonly TocHeading[], front: number, top: number, sheets: number): Bookmark[] {
  if (sheets !== front + result.pagination.pages.length) return [];
  const out: Bookmark[] = [];
  for (const heading of headings) {
    const text = heading.text.trim();
    if (!text) continue;
    const page = result.pagination.pages.findIndex((candidate) => candidate.placements.some((placement) => placement.box === heading.box && placement.part === "corpo" && !placement.continued));
    if (page < 0) continue;
    const placement = result.pagination.pages[page]?.placements.find((candidate) => candidate.box === heading.box);
    const titolo = heading.number ? `${heading.number} ${text}` : text;
    out.push({ titolo, livello: Math.min(Math.max(1, heading.level), MAX_BOOKMARK_LEVEL), pagina: front + page, y: Math.round((placement?.y ?? 0) + top) });
  }
  return out;
}

/// L'elenco delle pagine del core (`ElencoPagine`, versione 1).
export interface PageListOut {
  readonly versione: 1;
  readonly larghezza: number;
  readonly altezza: number;
  readonly titolo: string;
  readonly autore: string;
  readonly lingua: string;
  readonly facce: ProbeFace[];
  readonly pagine: { pezzi: ProbeItem[] }[];
  readonly segnalibri: readonly Bookmark[];
}

/// Dai fogli impaginati (uno per pagina, montati e disposti) all'elenco che
/// `pdf.write_pages` scrive. Autore e lingua li legge il core dalla nota.
export function pageListOf(
  sheets: readonly HTMLElement[],
  page: PrintLayout["page"],
  meta: { readonly title: string; readonly bookmarks?: readonly Bookmark[] },
  options: ProbeOptions = {},
  measure: typeof measureSheets = measureSheets,
): PageListOut {
  const measured = measure(sheets, options);
  const count = measured.pagine.length;
  return {
    versione: 1,
    larghezza: page.width,
    altezza: page.height,
    titolo: meta.title,
    autore: "",
    lingua: "",
    facce: measured.facce,
    pagine: measured.pagine,
    segnalibri: (meta.bookmarks ?? []).filter((bookmark) => bookmark.pagina < count),
  };
}
