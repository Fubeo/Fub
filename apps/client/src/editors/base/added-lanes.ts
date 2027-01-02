// Le corsie aggiunte a mano a una Bacheca: non stanno nel file `.base`, le
// ricorda lo stato della vista, e valgono per la proprietà delle corsie con cui
// sono nate. Ogni scrittura va fino in fondo anche a Base chiusa: il gesto che
// l'ha chiesta il file l'ha già preso.

import type { BaseSurfaceDeps } from "./data";
import { MAX_ADDED_LANES } from "./kanban-lanes";
import { sameKey } from "./sort";

export interface AddedLanes {
  of(view: string): ReadonlySet<string>;
  /// Rilegge le corsie salvate di `view`, le cui corsie sono i valori di
  /// `property`. Non tocca niente se intanto `current` dice falso.
  load(view: string, property: string | null, current: () => boolean): Promise<void>;
  set(view: string, lanes: Set<string>): void;
  /// Vero se le corsie di `view` sono ancora i valori di `property`.
  follows(view: string, property: string): boolean;
  /// Cambia la proprietà delle corsie con `write`: solo se il file la prende
  /// le corsie aggiunte, che erano dell'altra, se ne vanno.
  follow(view: string, property: string, write: () => Promise<boolean>): Promise<boolean>;
  /// Quando le scritture chieste fin qui sono finite.
  saved(): Promise<void>;
}

export function createAddedLanes(deps: Pick<BaseSurfaceDeps, "viewState" | "setViewState">, doc: string, failed: (failure: unknown) => void): AddedLanes {
  const lanes = new Map<string, Set<string>>();
  const properties = new Map<string, string | null>();
  const following = new Map<string, string>();
  const stateKey = (view: string) => `base.kanban-lanes:${doc}:${view}`;
  let queue = Promise.resolve();
  const same = (a: string | null | undefined, b: string | undefined) => a != null && b !== undefined && sameKey(a, b);
  const set = (view: string, next: Set<string>): void => {
    lanes.set(view, next);
    queue = queue.then(() => deps.setViewState(stateKey(view), [...next])).catch(failed);
  };
  return {
    of: (view) => lanes.get(view) ?? new Set<string>(),
    set,
    async load(view, property, current) {
      let asked: Promise<void>;
      let saved: unknown;
      // Una scrittura chiesta mentre si legge renderebbe vecchio ciò che è letto.
      do {
        asked = queue;
        await asked;
        saved = await deps.viewState<unknown>(stateKey(view));
        if (!current()) return;
      } while (asked !== queue);
      if (saved !== null && !(Array.isArray(saved) && saved.length <= MAX_ADDED_LANES && saved.every((lane) => typeof lane === "string" && lane.length <= 256))) {
        throw new Error("base: corsie salvate malformate");
      }
      properties.set(view, property);
      // Il file ha già la proprietà nuova e il gesto non l'ha ancora saputo.
      lanes.set(view, new Set(same(property, following.get(view)) ? [] : saved as string[] | null ?? []));
    },
    follows: (view, property) => same(properties.get(view), property),
    async follow(view, property, write) {
      following.set(view, property);
      const written = await write().finally(() => following.delete(view));
      if (written) {
        properties.set(view, property);
        set(view, new Set());
      }
      return written;
    },
    saved: () => queue,
  };
}
