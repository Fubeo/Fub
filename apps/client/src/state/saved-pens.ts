// Penne salvate condivise fra disegno, PDF e documenti (spostate da `editors/spatial/preferences.ts`, T19).
// La chiave resta `draw.pens`, così chi ha già penne salvate le ritrova invariate.
import { errorText } from "../host/errors";
import { api } from "../host/ipc";
import { t } from "../i18n/strings";
import { savedPensOf, type SavedPen } from "../ink/pens";
import { notify } from "../ui/notify";

/// La chiave dello stato di vista che ricorda le penne salvate.
export const PENS_KEY = "draw.pens";

let lastPens: readonly SavedPen[] = [];
let penning: Promise<unknown> = Promise.resolve();
let penSaves = 0;

/// Le penne salvate dell'ultima lettura o dell'ultimo salvataggio.
export function currentSavedPens(): readonly SavedPen[] {
  return lastPens;
}

/// Legge le penne salvate: nessuna se non ce ne sono. Legge dopo le
/// scritture in corso, e se la lettura non riesce restano quelle di prima.
export async function readSavedPens(): Promise<readonly SavedPen[]> {
  await penning;
  const ticket = penSaves;
  try {
    const read = savedPensOf(await api.viewState<unknown>(PENS_KEY));
    if (ticket === penSaves) lastPens = read;
  } catch {
    // Lo stato di vista che non si legge lascia le ultime penne.
  }
  return lastPens;
}

/// Ricorda `pens` per le superfici che si aprono dopo. Le scritture vanno in
/// fila, così resta l'ultima; una che non riesce lo dice.
export function saveSavedPens(pens: readonly SavedPen[]): void {
  lastPens = pens;
  penSaves += 1;
  penning = penning
    .then(() => api.setViewState(PENS_KEY, { pens }))
    .catch((error: unknown) => notify(t("vector.pens.save_failed", { reason: errorText(error) }), "guasto"));
}
