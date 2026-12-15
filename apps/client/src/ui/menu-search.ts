// Chi cerca fra tutti i comandi o nel vault partendo da un menu (`menu.ts`):
// la shell lo registra, il menu lo chiama. Sta qui perché non dipende dal
// disegno del menu.

/// Chi cerca fra tutti i comandi quando le voci del menu non bastano, e il
/// tasto che lo fa da fuori.
export interface MenuSearch {
  run(query: string): void;
  hint(): string;
  /// Cerca `query` nel vault o fra i tag: «Cerca nel vault», «Cerca le note
  /// con questo tag», «Mostra nel pannello dei tag».
  find?(where: MenuFind, query: string): void;
}

/// Dove cerca una voce del menu che porta fuori di lui.
export type MenuFind = "vault" | "tags";

let menuSearch: MenuSearch | null = null;

/// Registra chi cerca fra tutti i comandi; torna come ritirarlo.
export function registerMenuSearch(search: MenuSearch): () => void {
  menuSearch = search;
  return () => {
    if (menuSearch === search) menuSearch = null;
  };
}

/// Si può cercare nel vault o fra i tag da un menu, adesso.
export function canMenuFind(): boolean {
  return menuSearch?.find !== undefined;
}

/// Cerca `query` dove dice `where`; `false` se nessuno sa cercare.
export function menuFind(where: MenuFind, query: string): boolean {
  if (menuSearch?.find === undefined) return false;
  menuSearch.find(where, query);
  return true;
}

/// Chi cerca adesso, per il menu che offre la ricerca fra tutti i comandi.
export function registeredMenuSearch(): MenuSearch | null {
  return menuSearch;
}
