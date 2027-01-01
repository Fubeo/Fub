// Un file che mancava può essere arrivato: creato, rimesso a posto, rinominato
// com'era scritto. Chi mostra «File mancante» non ha un percorso da ascoltare
// (il nome non si risolve) e ascolta questo.

import { onEvent } from "../../state/kernel";

/// Quanto si raccolgono gli eventi prima di avvisare: un salvataggio o una
/// sincronizzazione ne portano molti insieme.
export const ARRIVALS_SETTLE_MS = 250;

/// Avvisa quando nel vault può essere comparso un file, una volta per gruppo
/// di eventi; restituisce come smettere. Un nome si risolve sull'indice: le
/// note e i fogli nuovi arrivano con `index_updated`, gli altri file con gli
/// `entry_*`, un lotto con `batch_ended`.
export function watchFileArrivals(arrived: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const soon = (): void => {
    if (timer !== undefined) return;
    timer = setTimeout(() => {
      timer = undefined;
      arrived();
    }, ARRIVALS_SETTLE_MS);
  };
  const stops = (["index_updated", "batch_ended", "entry_changed", "entry_renamed", "document_renamed", "overflow"] as const)
    .map((type) => onEvent(type, soon));
  return () => {
    clearTimeout(timer);
    timer = undefined;
    for (const stop of stops) stop();
  };
}
