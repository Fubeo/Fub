// Gli avvisi dopo un commento o una risposta scritti: dicono che cosa è
// entrato nel file, col sorgente accorciato come codice, come il prototipo
// (`toast("Commento scritto nel testo: <code>{==…==}{>>@… …<<}</code>")`).
// Il commento è testo della nota: l'avviso lo fa vedere, perché in Scrittura
// i segni CriticMarkup non si vedono.

import { withCode, type NoticePart } from "../../../../../ui/notify";
import { liveStrings } from "../strings";
import { messageSource } from "./model";

/// Quanti caratteri del passo e del messaggio l'avviso mostra, come il
/// prototipo (`slice(0, 24)`).
const SHOWN = 24;

/// Il testo accorciato a `SHOWN` caratteri, con «…» solo se è stato tagliato.
export function shortened(text: string): string {
  const chars = [...text];
  return chars.length > SHOWN ? `${chars.slice(0, SHOWN).join("")}…` : text;
}

/// Il sorgente di un messaggio, accorciato: la firma e la data intere, il
/// testo tagliato.
function shortMessage(author: string | null, date: string, text: string, inCell: boolean): string {
  return messageSource(author, date, shortened(text), inCell);
}

/// «Commento scritto nel testo: `{==passo==}{>>@Nome data: testo<<}`»; su un
/// punto (nessun passo) solo il messaggio.
export function commentWrittenNotice(
  quote: string | null,
  author: string | null,
  date: string,
  text: string,
  inCell: boolean,
): NoticePart[] {
  const message = shortMessage(author, date, text, inCell);
  const source = quote === null ? message : `{==${shortened(quote)}==}${message}`;
  return withCode((m) => liveStrings.t("comments.written", m), { source });
}

/// «Risposta aggiunta in coda: `{>>@Nome data: testo<<}`».
export function replyWrittenNotice(author: string | null, date: string, text: string, inCell: boolean): NoticePart[] {
  const source = shortMessage(author, date, text, inCell);
  return withCode((m) => liveStrings.t("comments.replied", m), { source });
}
