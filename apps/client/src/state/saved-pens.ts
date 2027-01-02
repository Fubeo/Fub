// Penne salvate condivise fra disegno, PDF e documenti (spostate da `editors/spatial/preferences.ts`, T19).
// La chiave resta `draw.pens`, così chi ha già penne salvate le ritrova invariate.
import { errorText } from "../host/errors";
import { t } from "../i18n/strings";
import { MAX_SAVED_PENS, savedPensOf, type SavedPen } from "../ink/pens";
import { notify } from "../ui/notify";
import { openVaultRoot, VaultMemory } from "./store";

/// La chiave dello stato di vista che ricorda le penne salvate.
export const PENS_KEY = "draw.pens";

/// Le ultime penne lette o salvate, e di quale vault sono.
let last: { vault: string | undefined; pens: readonly SavedPen[] } = { vault: undefined, pens: [] };
const watchers = new Set<(pens: readonly SavedPen[]) => void>();

const memory = new VaultMemory<readonly SavedPen[]>({
  key: PENS_KEY,
  parse: savedPensOf,
  toDisk: (pens) => ({ pens }),
  /// Quelle salvate prima di leggere vanno in fondo; con lo stesso nome vale l'ultima.
  join: (saved, early) => {
    const joined = [
      ...saved.map((pen) => early.find((mine) => mine.name === pen.name) ?? pen),
      ...early.filter((mine) => !saved.some((pen) => pen.name === mine.name)),
    ];
    if (joined.length > MAX_SAVED_PENS) notify(t("pen_case.saved.limit", { max: String(MAX_SAVED_PENS) }));
    return joined.slice(0, MAX_SAVED_PENS);
  },
  apply: (pens) => {
    const same = JSON.stringify(pens) === JSON.stringify(currentSavedPens());
    last = { vault: openVaultRoot(), pens };
    if (!same) for (const watcher of [...watchers]) watcher(pens);
  },
  failed: (error) => notify(t("vector.pens.save_failed", { reason: errorText(error) }), "guasto"),
});

/// Le penne salvate del vault aperto, dell'ultima lettura o dell'ultimo
/// salvataggio: nessuna finché non si è letto niente di suo.
export function currentSavedPens(): readonly SavedPen[] {
  return last.vault === openVaultRoot() ? last.pens : [];
}

/// Dice a `watcher` le penne che una lettura ha cambiato. Torna chi lo toglie.
export function watchSavedPens(watcher: (pens: readonly SavedPen[]) => void): () => void {
  watchers.add(watcher);
  return () => void watchers.delete(watcher);
}

/// Legge le penne salvate: nessuna se non ce ne sono. Legge dopo le
/// scritture in corso, e se la lettura non riesce restano quelle di prima.
export async function readSavedPens(): Promise<readonly SavedPen[]> {
  await memory.read();
  return currentSavedPens();
}

/// Ricorda `pens` per le superfici che si aprono dopo. Le scritture vanno in
/// fila, così resta l'ultima; una che non riesce lo dice. Prima di aver letto
/// quelle del vault si uniscono alle sue.
export function saveSavedPens(pens: readonly SavedPen[]): void {
  last = { vault: openVaultRoot(), pens };
  memory.save(pens);
}
