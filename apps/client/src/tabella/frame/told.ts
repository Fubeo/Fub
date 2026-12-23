// Gli avvisi della Tabella che bastano una volta: chi li ha letti non li
// ritrova a ogni cella.
import { t, type Key } from "../../i18n/strings";

/// Gli avvisi che la Tabella dà una volta sola in una sessione: il primo
/// completamento, la prima somma scritta come valore, il primo «=».
const told = new Set<Key>();

/// Dice `key` con `notice`, se in questa sessione non l'ha ancora detto.
export function tellOnce(notice: ((text: string) => void) | undefined, key: Key): void {
  if (!notice || told.has(key)) return;
  told.add(key);
  notice(t(key));
}

/// Dimentica gli avvisi già dati: per le prove, che cominciano da capo.
export function forgetToldNotices(): void {
  told.clear();
}
