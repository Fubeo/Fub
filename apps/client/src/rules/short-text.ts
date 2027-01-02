// Un testo accorciato senza spezzarne un carattere.
//
// Le misure sono unità UTF-16, come `length`. Un emoji ne occupa due: tagliato
// in mezzo lascia un segno illeggibile, che se il testo si salva resta lì.

/// I primi `max` di `text`; un carattere a cavallo del limite resta fuori.
export function cutText(text: string, max: number): string {
  if (text.length <= max) return text;
  const code = text.charCodeAt(max - 1);
  return text.slice(0, code >= 0xd800 && code <= 0xdbff ? max - 1 : max);
}

/// `text` in al più `max`, coi puntini se è stato accorciato.
export function shortText(text: string, max: number): string {
  return text.length > max ? `${cutText(text, max - 1)}…` : text;
}
