// Ciò che il comando Commento mette fra due `%%`. Dentro non può restare un
// altro segno: il primo `%%` del testo chiuderebbe il commento, e ciò che lo
// segue tornerebbe a vista. Nemmeno una barra in fondo (`C:\foto\`): farebbe
// del segno di chiusura un carattere.
import { bareMarkers } from "../table-model";

/// `text` senza i segni dei commenti che contiene già; un `%%` senza compagno
/// («100%%») resta un carattere, scritto `%\%`.
export function hideable(text: string): string {
  const signs = [...bareMarkers(text).matchAll(/%%/g)].map((match) => match.index);
  let out = "";
  let at = 0;
  signs.forEach((sign, index) => {
    const paired = signs.length % 2 === 0 || index < signs.length - 1;
    out += text.slice(at, sign) + (paired ? "" : "%\\%");
    at = sign + 2;
  });
  out += text.slice(at);
  // Un `%` al bordo si unirebbe al segno accanto.
  if (out.startsWith("%")) out = ` ${out}`;
  return /%$/.test(out) || /(?<!\\)(?:\\\\)*\\$/.test(out) ? `${out} ` : out;
}

/// `text` è un commento solo, dal primo segno all'ultimo.
export function isOneComment(text: string): boolean {
  return /^%%(?:(?!%%)[^])+%%$/.test(bareMarkers(text));
}
