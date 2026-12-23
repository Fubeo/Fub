// L'esploratore: il calendario davanti alle note del giorno, come nella
// Scrivania (`ui/note-figure.ts`), e quando le figure dell'albero si rifanno.
// Che cos'è una nota del giorno lo dice `state/dates.ts`.
import { dailyDatesIn } from "../state/dates";
import { on } from "../state/store";
import { onLanguage } from "../i18n/strings";
import { parentOf } from "../rules/organizer";
import type { Lifetime } from "../ui/lifetime";

/// Se una nota di `folder` è del giorno, o `null` quando lì non ce ne possono
/// stare: `renderChildren` lo chiede una volta per cartella.
export function dailyLevel(folder: string): ((id: string) => boolean) | null {
  const date = dailyDatesIn(folder);
  return date && ((id) => date(id) !== null);
}

/// Ridisegna l'albero quando cambia l'icona di una pagina, e quando cambia che
/// cos'è una nota del giorno (le impostazioni, il diario trovato, la lingua)
/// soltanto se una riga disegnata ha la figura sbagliata: il primo giorno della
/// settimana, per dire, non la tocca.
export function followNoteIcons(tree: ParentNode, lifetime: Lifetime, redraw: () => void): void {
  const wrong = (row: HTMLElement): boolean => {
    const id = row.dataset.path ?? "";
    return (dailyLevel(parentOf(id))?.(id) ?? false) !== (row.dataset.daily !== undefined);
  };
  const check = (): void => {
    const rows = tree.querySelectorAll<HTMLElement>(".tree-row.note.no-icon, .tree-row.note[data-daily]");
    if ([...rows].some(wrong)) redraw();
  };
  lifetime.add(on("page-icons", redraw));
  lifetime.add(on("dates", check));
  lifetime.add(onLanguage(check));
}
