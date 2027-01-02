// I comandi lanciati di recente e quelli preferiti, ricordati per vault su
// questo computer: il lanciatore li propone per primi, il «/» ne fa le tessere.
//
// Due elenchi e non uno: i preferiti li sceglie la persona, i recenti l'uso.
import { openVaultRoot, VaultMemory } from "./store";

/// Quanti comandi si ricordano, per elenco. Dieci come le note e le ricerche recenti.
export const PALETTE_HISTORY_LIMIT = 10;

/// La chiave dello stato di vista. Il vault non entra nella chiave: lo mette lo
/// store da sé.
export const PALETTE_KEY = "palette";

/// La forma persistita: due elenchi di id di comando, i recenti dal più recente.
export interface PaletteHistory {
  recent: string[];
  favorites: string[];
}

/// Da JSON alle due liste, scartando ciò che non regge la forma. Severa come
/// `parseLayout` e `readLists`: il file lo si apre con un editor di testo, e
/// una voce non-stringa non deve arrivare fino al registro come se fosse un id.
export function parsePaletteHistory(v: unknown): PaletteHistory {
  const empty: PaletteHistory = { recent: [], favorites: [] };
  if (!v || typeof v !== "object") return empty;
  const o = v as Record<string, unknown>;
  const list = (x: unknown): string[] =>
    Array.isArray(x)
      ? x.filter((e): e is string => typeof e === "string" && e !== "").slice(0, PALETTE_HISTORY_LIMIT)
      : [];
  return { recent: list(o.recent), favorites: list(o.favorites) };
}

/// Le liste in memoria, e di quale vault sono.
let last: { vault: string | undefined; lists: PaletteHistory } = { vault: undefined, lists: parsePaletteHistory(null) };

const memory = new VaultMemory<PaletteHistory>({
  key: PALETTE_KEY,
  parse: parsePaletteHistory,
  toDisk: (lists) => (lists.recent.length === 0 && lists.favorites.length === 0 ? null : lists),
  // Ciò che si è lanciato prima di leggere sta in cima; i preferiti nuovi in fondo.
  join: (saved, early) => ({
    recent: [...new Set([...early.recent, ...saved.recent])].slice(0, PALETTE_HISTORY_LIMIT),
    favorites: [...new Set([...saved.favorites, ...early.favorites])].slice(-PALETTE_HISTORY_LIMIT),
  }),
  apply: (lists) => { last = { vault: openVaultRoot(), lists }; },
});

/// Legge le due liste del vault che si apre, da zero.
export async function loadCommandMemory(): Promise<void> {
  last = { vault: openVaultRoot(), lists: parsePaletteHistory(null) };
  await memory.open();
}

/// Le due liste del vault aperto: vuote finché non si è letto niente di suo.
export function commandMemory(): PaletteHistory {
  return last.vault === openVaultRoot() ? last.lists : parsePaletteHistory(null);
}

/// I comandi lanciati di recente, dal più recente.
export function recentCommands(): readonly string[] {
  return commandMemory().recent;
}

/// I comandi preferiti, nell'ordine scelto.
export function favoriteCommands(): readonly string[] {
  return commandMemory().favorites;
}

function save(lists: PaletteHistory): void {
  last = { vault: openVaultRoot(), lists };
  memory.save(lists);
}

/// Ricorda un lancio riuscito: il comando in cima, senza doppioni, al tetto.
export function rememberCommand(id: string): void {
  const { recent, favorites } = commandMemory();
  save({ recent: [id, ...recent.filter((c) => c !== id)].slice(0, PALETTE_HISTORY_LIMIT), favorites });
}

/// Preferito o non più: la scelta della persona, non dell'uso. Torna il nuovo stato.
export function toggleFavorite(id: string): boolean {
  const { recent, favorites } = commandMemory();
  const favored = !favorites.includes(id);
  save({
    recent,
    favorites: favored ? [...favorites, id].slice(-PALETTE_HISTORY_LIMIT) : favorites.filter((c) => c !== id),
  });
  return favored;
}
