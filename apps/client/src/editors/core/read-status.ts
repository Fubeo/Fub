// Lo stato di una superficie che non ha voci sue nella banda e dice soltanto
// se ha potuto leggere il documento: la superficie d'errore, una Base.

import type { SurfaceStatus } from "./registry";

export interface ReadStatus {
  readonly status: SurfaceStatus;
  /// Il documento di adesso non si legge (`true`) o si è letto.
  set(unreadable: boolean): void;
}

export function readStatus(unreadable = false): ReadStatus {
  const listeners = new Set<() => void>();
  return {
    status: {
      counts: false,
      items: () => [],
      unreadable: () => unreadable,
      subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    set(next) {
      if (next === unreadable) return;
      unreadable = next;
      for (const listener of [...listeners]) listener();
    },
  };
}
