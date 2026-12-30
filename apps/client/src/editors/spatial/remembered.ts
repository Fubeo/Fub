// Una scelta di chi disegna che resta su questa macchina, nello stato di vista:
// l'ultima letta o fatta, le scritture in fila, e una lettura che non copre una
// scelta più recente.
//
// Una scelta può arrivare prima che ciò che è salvato sia stato letto (l'editor
// si è appena aperto, o la lettura non è riuscita). Scriverla insieme ai valori
// di serie cancellerebbe il resto: prima si legge, poi le scelte fatte intanto si
// rimettono sopra. Se non si legge, non si scrive.

import { api } from "../../host/ipc";

export interface Remembered<T, C> {
  /// L'ultimo valore letto o scelto.
  current(): T;
  /// Legge ciò che è salvato, dopo le scritture in corso.
  read(): Promise<T>;
  /// Mette `change` sul valore di adesso, lo rende e lo scrive in fila. Una
  /// scrittura che non riesce non dice niente: è una comodità.
  save(change: C): T;
}

export function remembered<T, C>(
  key: string,
  parts: {
    readonly start: T;
    /// Il valore salvato, ripulito; ciò che non si legge vale quello di serie.
    readonly clean: (value: unknown) => T;
    readonly apply: (base: T, change: C) => T;
    /// `change` è un valore intero, non un pezzo: fatto prima della lettura
    /// partiva da quelli di serie, e cede a ciò che è salvato.
    readonly whole?: boolean;
  },
): Remembered<T, C> {
  let last = parts.start;
  let saving: Promise<void> = Promise.resolve();
  let saves = 0;
  let known = false;
  let early: C[] = [];

  /// Porta ciò che è salvato in `last`. Vero se sopra ci sono scelte fatte prima
  /// della lettura, che nel file non sono ancora.
  const settle = (value: unknown): boolean => {
    const base = parts.clean(value);
    const yields = parts.whole === true && value !== null && value !== undefined;
    last = yields ? base : early.reduce(parts.apply, base);
    const unsaved = !yields && early.length > 0;
    early = [];
    known = true;
    return unsaved;
  };

  return {
    current: () => last,
    async read() {
      await saving;
      const ticket = saves;
      try {
        const value = await api.viewState<unknown>(key);
        // Una scelta fatta mentre si leggeva è più recente di ciò che si è letto.
        if (ticket !== saves) await saving;
        else if (settle(value)) {
          // La scrittura di quelle scelte non era riuscita: si rifà adesso.
          saving = saving.then(() => api.setViewState(key, last)).catch(() => undefined);
          await saving;
        }
      } catch {
        // Lo stato di vista che non si legge lascia l'ultimo valore.
      }
      return last;
    },
    save(change) {
      last = parts.apply(last, change);
      if (!known) early.push(change);
      saves += 1;
      saving = saving
        .then(async () => {
          if (!known) settle(await api.viewState<unknown>(key));
          await api.setViewState(key, last);
        })
        .catch(() => undefined);
      return last;
    },
  };
}
