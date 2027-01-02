// Quale segno scrive un tasto, per chi lo riconosce su ogni tastiera: la
// Tabella, i fogli, il disegno. Le scorciatoie dichiarate come testo hanno la
// loro regola in `ui/key-place.ts`.

/// Ciò che serve di un tasto per sapere quale segno è.
interface SignKey {
  readonly key: string;
  readonly code?: string;
}

/// Il tasto scrive `sign`, oppure non dice che cosa scrive e sta al posto `code`
/// della tastiera americana. Il posto da solo non basta: dove l'americana ha «-»
/// l'italiana ha «'», e dove ha «=» l'italiana ha «ì».
export function writesSign(e: SignKey, sign: string, code: string): boolean {
  return e.key === sign || ((e.key === "" || e.key === "Unidentified") && e.code === code);
}

/// Tab, con Maiusc o senza: Maiusc+Tab su WebKitGTK arriva senza nome, e lo dice
/// il tasto fisico.
export function isTab(e: SignKey): boolean {
  return writesSign(e, "Tab", "Tab");
}

/// Il tasto dell'apostrofo, con Maiusc o senza: per segno, per il posto che ha
/// sull'americana, o per quello dell'italiana, dove con Maiusc scrive «?».
export function apostropheKey(e: SignKey): boolean {
  return e.key === "'" || e.code === "Quote" || (e.code === "Minus" && e.key === "?");
}
