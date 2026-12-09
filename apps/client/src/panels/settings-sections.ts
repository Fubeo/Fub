// Le sezioni (`.settings-section`) del corpo delle impostazioni, nell'ordine in
// cui si leggono: le usa il filtro delle scorciatoie per nascondere quelle vuote.

/// Le sezioni del disegno corrente, nell'ordine in cui si leggono.
export function sectionsOf(bodyEl: HTMLElement): HTMLElement[] {
  return [...bodyEl.children].filter(
    (child): child is HTMLElement => child instanceof HTMLElement && child.classList.contains("settings-section"),
  );
}
