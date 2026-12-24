// Le parti dell'ispettore che scrivono sulla lavagna («Scheda» e «Fili», T59)
// seguono la scelta con la stessa regola: ciò che è scritto e non confermato
// va agli elementi di prima, anche quando la linguetta si smonta.

/**
 * Come segue la scelta una parte che scrive: `build` rifà la parte solo quando
 * cambiano gli elementi scelti, così i campi col fuoco restano, e prima
 * `confirm` consegna a quelli di prima ciò che i campi tengono ancora. Quella
 * scrittura può richiamare l'ispettore: intanto la parte non si rilegge.
 */
export function editingPart<T extends { readonly id: string }>(
  chosen: () => T[],
  build: (items: T[]) => void,
  sync: (items: T[]) => void,
  confirm: () => void,
): { refresh(): void; leave(): void; forget(): void } {
  let built: string | null = null;
  let leaving = false;
  const signature = (items: readonly T[]): string => items.map((item) => item.id).join("\n");
  const leave = (): void => {
    if (leaving || built === null) return;
    leaving = true;
    try {
      confirm();
    } finally {
      leaving = false;
      built = null;
    }
  };
  return {
    refresh() {
      if (leaving) return;
      if (signature(chosen()) !== built) leave();
      const items = chosen();
      if (built === null) {
        build(items);
        built = signature(items);
      }
      sync(items);
    },
    leave,
    /** Il documento è un altro: la prossima lettura rifà la parte, e niente si conferma. */
    forget() {
      built = null;
    },
  };
}
