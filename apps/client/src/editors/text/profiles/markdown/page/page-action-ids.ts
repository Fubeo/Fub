// Gli id delle azioni della pagina e i caratteri che una nota sceglie, senza
// CodeMirror: il menu ⋯ del riquadro (`panels/pane-menu.ts`) li nomina senza
// tirare dentro il profilo Markdown, che si carica quando serve.

/// Le classi della pagina che il menu «…» scrive in `cssclasses`; il tema le
/// applica al riquadro (`fub-note--*`). Le altre classi della nota restano.
export const PAGE_FONTS = ["serif", "sans", "mono"] as const;
export type PageFont = (typeof PAGE_FONTS)[number];

/// «Larghezza piena» (P6): accende e spegne `wide`.
export const PAGE_WIDE_ACTION = "markdown.page.wide";

/// «Carattere» (P7): `markdown.page.font.<carattere>`, e `.default` per
/// quello del tema.
export function pageFontAction(font: PageFont | null): string {
  return `markdown.page.font.${font ?? "default"}`;
}
