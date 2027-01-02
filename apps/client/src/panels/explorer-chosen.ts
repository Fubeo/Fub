// L'esploratore: la cartella scelta. Un clic su una cartella la sceglie, e un
// file nuovo senza una cartella detta nasce lì (`state/new-place.ts`), come in
// un file manager.
//
// La voce porta `data-chosen`, senza un segno dipinto (la tacca a sinistra è
// di ciò che è aperto), e la scelta dura finché quello che si guarda resta la cartella:
// - aprire una nota che non è la pagina della cartella la toglie (dall'albero,
//   dal selettore rapido, da un link);
// - un clic nel vuoto dell'albero la toglie;
// - una cartella che non si vede più (chiusa dentro un'altra, rinominata,
//   cestinata) non resta scelta: un file non nasce dove non si guarda;
// - cambiare vault la toglie.
import type { Lifetime } from "../ui/lifetime";
import { registerChosenFolder } from "../state/new-place";
import { on } from "../state/store";
import { fileListEl } from "./explorer";

interface Chosen {
  readonly path: string;
  /// La pagina della cartella, se c'è: aprirla è il clic stesso, e non toglie
  /// la scelta.
  readonly page: string | null;
}

let chosen: Chosen | null = null;

/// Sceglie la cartella `path`, con la sua pagina se ne ha una.
export function chooseFolder(path: string, page: string | null): void {
  chosen = { path, page };
  markChosen();
}

/// Toglie la scelta, se c'è.
export function clearChosenFolder(): void {
  if (chosen === null) return;
  chosen = null;
  markChosen();
}

/// Segna la voce della cartella scelta dopo ogni disegno dell'albero; se la
/// voce non c'è più, la scelta cade.
export function markChosen(): void {
  for (const li of fileListEl.querySelectorAll<HTMLElement>('li[role="treeitem"][data-chosen]')) {
    if (li.dataset.path !== chosen?.path) delete li.dataset.chosen;
  }
  if (chosen === null) return;
  const li = [...fileListEl.querySelectorAll<HTMLElement>('li[role="treeitem"]')].find(
    (candidate) => candidate.dataset.path === chosen!.path,
  );
  if (li === undefined) chosen = null;
  else li.dataset.chosen = "";
}

/// Monta la scelta: la porta di `new-place.ts` e ciò che la toglie.
export function mountChosenFolder(lifetime: Lifetime): void {
  lifetime.add(registerChosenFolder(() => chosen?.path ?? null));
  lifetime.add(on("active-doc", (doc) => {
    if (chosen !== null && doc !== null && doc !== chosen.page) clearChosenFolder();
  }));
  lifetime.add(on("vault", () => {
    chosen = null;
  }));
  lifetime.listen(fileListEl, "click", (e) => {
    const target = e.target;
    if (target instanceof Element && target.closest('li[role="treeitem"], input, button') === null) clearChosenFolder();
  });
  lifetime.add(() => {
    chosen = null;
  });
}
