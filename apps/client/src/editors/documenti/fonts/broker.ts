// Il mediatore dei caratteri del nuovo editor dei documenti (piano
// dell'editor Word, T19). Uno per worker, per tutti i documenti.
//
// - **Le facce delle liste.** Ogni voce `g` nomina la sua faccia (`fi`). La
//   prima volta che il pittore la incontra (`faceName`), il mediatore ne
//   chiede i byte al worker e li registra in `faces.ts`; intanto il pittore
//   scrive col nome della famiglia e il ripiego del sistema. Quando arrivano,
//   `onFaces` gli dice di ridipingere. I numeri sono del worker che li ha
//   dati: quando ne parte uno nuovo (`generation`) si dimenticano.
// - **I caratteri che mancano.** Dopo l'apertura, `fill(docId)` chiede al
//   worker le famiglie che il documento usa e che il motore non ha
//   (`fontsNeeded`). I caratteri incorporati nel documento il motore li
//   carica da sé all'apertura, quindi non ci sono: per ognuna si cerca il
//   gemello metrico (`twins.ts`), poi il sistema (`system.ts`). I byte trovati
//   vanno al worker (`addFont`), poi si chiede una sola nuova impaginazione.
//   Ogni ricerca ha un tempo massimo: un carattere che non arriva lascia il
//   ripiego del motore, senza attese infinite.

import type { DocRelayout, DocWorkerClient } from "../engine/client";
import type { DisplayGlyphs } from "../engine/display";
import { createDocFontRegistry, type DocFontRegistry } from "./faces";
import { systemFonts, type SystemFonts } from "./system";
import { loadTwin, normalizeFontFamily, resolveTwin } from "./twins";

/** Una faccia più grande non si dà alla finestra: si scrive col ripiego. */
export const MAX_FACE_BYTES = 64 * 1024 * 1024;

/** Quanto si aspetta una fonte di caratteri prima di passare alla prossima. */
export const FONT_SOURCE_TIMEOUT_MS = 10_000;

/** I file di una famiglia (i suoi stili) da una fonte, o nessuno. */
export type FontSource = (family: string) => Promise<readonly Uint8Array[]>;

/** I quattro stili del gemello metrico, senza ripetere lo stesso file. */
export const twinFonts: FontSource = async (family) => {
  const styles = await Promise.all([
    loadTwin(family, false, false),
    loadTwin(family, true, false),
    loadTwin(family, false, true),
    loadTwin(family, true, true),
  ]);
  return [...new Set(styles.filter((bytes): bytes is Uint8Array => bytes !== null))];
};

export interface FontBrokerDeps {
  readonly client: Pick<DocWorkerClient, "fontsNeeded" | "addFont" | "relayout" | "face" | "generation">;
  /** Le facce pronte: il pittore ridipinge. Una volta per gruppo arrivato insieme. */
  readonly onFaces?: () => void;
  readonly registry?: DocFontRegistry;
  readonly twins?: FontSource;
  readonly system?: SystemFonts;
  readonly timeoutMs?: number;
}

export interface FontBroker {
  /**
   * Il nome del `FontFace` della faccia di una voce, o `null` finché non è
   * pronta (il pittore usa il ripiego). La prima volta ne chiede i byte.
   */
  faceName(item: DisplayGlyphs): string | null;
  /**
   * Cerca i caratteri che mancano al documento e, se ne ha aggiunto almeno
   * uno, rifà una volta la sua impaginazione: le pagine da ridipingere.
   * `null` quando non è cambiato niente.
   */
  fill(docId: number): Promise<DocRelayout | null>;
  dispose(): void;
}

export function createFontBroker(deps: FontBrokerDeps): FontBroker {
  const { client } = deps;
  const registry = deps.registry ?? createDocFontRegistry();
  const sources: readonly FontSource[] = [deps.twins ?? twinFonts, deps.system ?? systemFonts];
  const timeoutMs = deps.timeoutMs ?? FONT_SOURCE_TIMEOUT_MS;
  const timers = new Set<ReturnType<typeof setTimeout>>();
  let disposed = false;
  /** Il worker a cui appartengono i numeri e le famiglie qui sotto. */
  let generation = -1;
  /** Le facce già chieste a questo worker (anche quelle che non sono arrivate: non si richiedono). */
  const asked = new Set<number>();
  /** Le famiglie cercate per questo worker: se hanno aggiunto qualcosa. */
  const families = new Map<string, Promise<boolean>>();
  let repaint = false;

  const sameWorker = (): void => {
    const now = client.generation();
    if (now === generation) return;
    generation = now;
    asked.clear();
    families.clear();
    registry.forgetIds();
  };

  const within = <T>(work: Promise<T>, fallback: T): Promise<T> =>
    new Promise<T>((resolve) => {
      const timer = setTimeout(() => {
        timers.delete(timer);
        resolve(fallback);
      }, timeoutMs);
      timers.add(timer);
      work.then(resolve, () => resolve(fallback)).finally(() => {
        clearTimeout(timer);
        timers.delete(timer);
      });
    });

  const facesReady = (): void => {
    if (repaint) return;
    repaint = true;
    queueMicrotask(() => {
      repaint = false;
      if (!disposed) deps.onFaces?.();
    });
  };

  const load = async (item: DisplayGlyphs, gen: number): Promise<void> => {
    try {
      const bytes = await client.face(item.fi, gen);
      if (disposed || gen !== generation || bytes.byteLength > MAX_FACE_BYTES) return;
      await registry.register(item.fi, bytes, { weight: item.w, italic: item.i });
      if (!disposed && gen === generation) facesReady();
    } catch {
      // Una faccia che non arriva resta al ripiego; `asked` la tiene ferma.
    }
  };

  const addFamily = (family: string, gen: number): Promise<boolean> => {
    const key = normalizeFontFamily(family);
    let found = families.get(key);
    if (!found) {
      found = (async () => {
        for (const source of sources) {
          const files = await within(source(family), []);
          if (files.length === 0) continue;
          let added = false;
          for (const bytes of files) {
            if (disposed || gen !== client.generation()) return false;
            try {
              if ((await client.addFont(bytes)) > 0) added = true;
            } catch {
              // Un file che il motore non legge: si va avanti con gli altri.
            }
          }
          return added;
        }
        return false;
      })();
      families.set(key, found);
    }
    return found;
  };

  return {
    faceName(item) {
      if (disposed) return null;
      sameWorker();
      const name = registry.resolve(item.fi);
      if (name !== null || asked.has(item.fi)) return name;
      asked.add(item.fi);
      void load(item, generation);
      return null;
    },
    async fill(docId) {
      if (disposed) return null;
      const needs = await client.fontsNeeded(docId);
      if (disposed || needs.length === 0) return null;
      sameWorker();
      const gen = generation;
      // Il motore elenca ancora un carattere mostrato dal suo gemello (Calibri
      // con Carlito): se l'impaginazione lo usa già, non c'è niente da fare.
      const open = needs.filter((need) => {
        const twin = resolveTwin(need.font)?.twinFamily;
        return twin === undefined || !need.shownAs.includes(twin);
      });
      const added = await Promise.all(open.map((need) => addFamily(need.font, gen)));
      if (disposed || gen !== client.generation() || !added.includes(true)) return null;
      return client.relayout(docId);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
      asked.clear();
      families.clear();
      registry.dispose();
    },
  };
}
