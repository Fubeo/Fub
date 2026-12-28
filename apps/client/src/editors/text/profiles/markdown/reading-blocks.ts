// I blocchi della Lettura, per chi cerca un punto della nota nella resa: la
// tutela dell'arrivo degli incorporati e i commenti. Un modulo senza import,
// perché il chunk dei commenti non si porti dietro altro.

/// I blocchi della resa nello spazio del documento, in ordine.
export function readingBlocks(reading: HTMLElement): HTMLElement[] {
  return [...reading.querySelectorAll<HTMLElement>("[data-md-from]")].filter((element) =>
    /^\d+$/.test(element.dataset.mdFrom ?? "")
    && !element.parentElement?.closest(".embed, .embed-loaded")
    && !element.closest("[data-ui-slot]"));
}
