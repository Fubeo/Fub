// Le regole dei gruppi della barra che leggono solo il DOM: chi resta solo
// nella sua colonna e quali controlli sono nascosti.

/// Un gruppo della barra, per ciò che serve qui.
export interface FoldedGroup {
  readonly element: HTMLElement;
  readonly collapsed: boolean;
}

/// L'ultimo raccolto di una fila dispari di raccolti, nell'ordine della
/// scheda, prende `data-alone`: resta solo nella sua colonna. Un gruppo
/// aperto spezza la fila; i nascosti non contano.
export function markAlone(groups: readonly FoldedGroup[]): void {
  let run: FoldedGroup[] = [];
  const close = () => {
    run.forEach((group, at) => {
      if (run.length % 2 === 1 && at === run.length - 1) group.element.dataset.alone = "true";
      else delete group.element.dataset.alone;
    });
    run = [];
  };
  for (const group of groups) {
    if (group.element.hidden) {
      delete group.element.dataset.alone;
      continue;
    }
    if (group.collapsed) run.push(group);
    else {
      delete group.element.dataset.alone;
      close();
    }
  }
  close();
}

/// Nascosto da qualcosa dentro `container`: il pannello di una scheda non
/// scelta è nascosto, ma i suoi controlli restano in ordine.
export function hiddenWithin(control: HTMLElement, container: HTMLElement): boolean {
  for (let at: HTMLElement | null = control; at && at !== container; at = at.parentElement) if (at.hidden) return true;
  return false;
}
