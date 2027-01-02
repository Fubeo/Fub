// Una scelta di chi disegna che resta su questa macchina, nello stato di vista:
// l'ultima letta o fatta, le scritture in fila, e una lettura che non copre una
// scelta più recente.
//
// Una scelta può arrivare prima che ciò che è salvato sia stato letto (l'editor
// si è appena aperto, o la lettura non è riuscita). Scriverla insieme ai valori
// di serie cancellerebbe il resto: prima si legge, poi le scelte fatte intanto si
// rimettono sopra. Se non si legge, non si scrive.

import { viewStateHere, type VaultViewState } from "../../state/here";
import { openVaultRoot } from "../../state/store";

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
  let home: string | undefined;

  /// Il vault aperto adesso. In un altro vault si ricomincia: ciò che era
  /// scelto di là non si scrive qui.
  const enter = (): VaultViewState => {
    const root = openVaultRoot();
    if (root !== home) {
      if (home !== undefined) {
        last = parts.start;
        known = false;
        early = [];
      }
      home = root;
    }
    return viewStateHere();
  };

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
      const here = enter();
      const at = home;
      await saving;
      if (at !== home) return last;
      const ticket = saves;
      try {
        const value = await here.read<unknown>(key);
        if (at !== home) return last;
        // Una scelta fatta mentre si leggeva è più recente di ciò che si è letto.
        if (ticket !== saves) await saving;
        else if (settle(value)) {
          // La scrittura di quelle scelte non era riuscita: si rifà adesso.
          const mine = last;
          saving = saving.then(() => here.write(key, mine)).catch(() => undefined);
          await saving;
        }
      } catch {
        // Lo stato di vista che non si legge lascia l'ultimo valore.
      }
      return last;
    },
    save(change) {
      const here = enter();
      const at = home;
      last = parts.apply(last, change);
      if (!known) early.push(change);
      saves += 1;
      const sure = known;
      const mine = last;
      saving = saving
        .then(async () => {
          if (at === home && !known) {
            const value = await here.read<unknown>(key);
            if (at === home) settle(value);
          }
          // Passati a un altro vault, `last` è il suo: qui va ciò che si era
          // scelto di qua, sopra ciò che c'era se non si era ancora letto.
          if (at === home) await here.write(key, last);
          else if (sure) await here.write(key, mine);
          else if (parts.whole !== true) await here.write(key, parts.apply(parts.clean(await here.read<unknown>(key)), change));
        })
        .catch(() => undefined);
      return last;
    },
  };
}
