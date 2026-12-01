// I tasti come li legge una persona, nella lingua dell'interfaccia.
//
// `displayBinding` scrive un accordo nella forma col «+» e coi nomi inglesi
// («Ctrl+Shift+Enter», «Del»): è la forma delle Preferenze e dei campi dove si
// scrive una scorciatoia. Dove i tasti si leggono e basta, i menu e la riga dei
// suggerimenti, il prototipo li scrive separati da uno spazio e coi nomi
// stampati sulla tastiera italiana: «Ctrl Maiusc ↑», «Canc», «Invio» (UX-005).
// I nomi vengono dal catalogo, così in inglese si legge «Shift», «Del»,
// «Enter».
import { t } from "../i18n/strings";

/// Come si scrive Invio: col suo segno, che non ha lingua (i menu, accanto a
/// una voce), o con la parola (la riga dei suggerimenti, dove sta in una frase).
export type EnterName = "symbol" | "word";

/// Il nome di un tasto da solo.
function keyWord(part: string, enter: EnterName): string {
  switch (part) {
    case "Shift":
    case "Maiusc":
      return t("context.key.shift");
    case "Del":
    case "Delete":
      return t("context.key.delete");
    case "Space":
      return t("context.key.space");
    case "PgDn":
      return t("context.key.pagedown");
    case "PgUp":
      return t("context.key.pageup");
    case "Enter":
      return enter === "symbol" ? "↵" : t("context.key.enter");
    default:
      return part;
  }
}

/// Un accordo già letto (`displayBinding`, `keyName`) riscritto per essere
/// letto: i tasti separati da uno spazio, coi nomi della lingua. Ciò che non è
/// un accordo («Alt clic», «SVG o PNG») e la forma del Mac («⌘⇧K») restano come
/// sono; un «+» da solo, o come ultimo tasto («Ctrl++»), resta un tasto.
export function spokenKeys(label: string, enter: EnterName): string {
  return label
    .split(" ")
    .map((token) => {
      const chord = /^((?:(?:Ctrl|Alt|Shift|Maiusc)\+)+)(.+)$/.exec(token);
      const parts = chord ? [...chord[1]!.split("+").filter(Boolean), chord[2]!] : [token];
      return parts.map((part) => keyWord(part, enter)).join(" ");
    })
    .join(" ");
}
