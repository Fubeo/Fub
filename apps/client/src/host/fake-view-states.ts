// Lo stato di vista dell'host finto. Come nell'host vero, ogni vault ha il suo;
// chi non lo nomina parla del vault aperto.

export interface FakeViewStates {
  /// La finestra è passata a `vault`.
  enter(vault: string): void;
  get(key: string, vault?: string | null): unknown;
  set(key: string, value: unknown, vault?: string | null): void;
}

/// `first` sono gli stati già salvati nel primo vault, `root`.
export function fakeViewStates(root: string | null, first: Readonly<Record<string, unknown>> = {}): FakeViewStates {
  const states = new Map<string, unknown>(Object.entries(first));
  let open = root;
  const at = (key: string, vault?: string | null): string => {
    const named = vault ?? open;
    return named === null || named === root ? key : `${named}\n${key}`;
  };
  return {
    enter: (vault) => {
      open = vault;
    },
    get: (key, vault) => states.get(at(key, vault)) ?? null,
    set: (key, value, vault) => {
      if (value === null || value === undefined) states.delete(at(key, vault));
      else states.set(at(key, vault), value);
    },
  };
}
