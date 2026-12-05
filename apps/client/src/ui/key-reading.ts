// Come si **legge** una scorciatoia nei posti compatti (menu, palette,
// lanciatore, pillola dei suggerimenti, UX-023): «Ctrl O», «Ctrl Maiusc ↑»,
// «Canc», «↵». La regola sta in `spoken-keys.ts` (`enter = "symbol"`), così
// tutta la shell usa lo stesso catalogo.
import { spokenKeys } from "./spoken-keys";

/// Una scorciatoia nella forma di `displayBinding` («Ctrl+Shift+↑», «Del»)
/// come la legge chi usa Fub («Ctrl Maiusc ↑», «Canc», «↵»). Ciò che non è un
/// accordo («Alt clic», «SVG o PNG») e la forma del Mac («⌘⇧K») restano come
/// sono.
export function readKeys(shown: string): string {
  return spokenKeys(shown, "symbol");
}
