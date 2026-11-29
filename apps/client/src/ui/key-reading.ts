// Come si **legge** una scorciatoia, uguale in ogni posto che la mostra: menu,
// riga dei suggerimenti, palette, pillola dei suggerimenti (UX-023). Il
// prototipo dell'editor la scrive sempre allo stesso modo, «Ctrl O»,
// «Ctrl Maiusc ↑», «Canc»: i tasti di un accordo separati da uno spazio, coi
// nomi della lingua. La forma col «+» di `displayBinding` («Ctrl+Shift+↑»)
// resta a chi confronta ciò che si scrive (impostazioni, `aria-keyshortcuts`).
//
// Sta in un modulo suo, che sa solo della lingua, perché lo usano anche i menu,
// che non devono tirarsi dietro il registro dei comandi.
import { t } from "../i18n/strings";

/// I nomi dei tasti come si leggono, nella lingua dell'interfaccia: in
/// italiano come sono stampati sulla tastiera italiana («Maiusc», «Canc»), e
/// Invio col suo segno, che non ha lingua.
function readKeyName(part: string): string {
  switch (part) {
    case "Shift":
    case "Maiusc":
      return t("context.key.shift");
    case "Del":
    case "Delete":
      return t("context.key.delete");
    case "Space":
      return t("context.key.space");
    case "Enter":
      return "↵";
    default:
      return part;
  }
}

/// Una scorciatoia nella forma di `displayBinding` («Ctrl+Shift+↑», «Del»)
/// come la legge chi usa Fub («Ctrl Maiusc ↑», «Canc»). Ciò che non è un
/// accordo («Alt clic», «SVG o PNG») e la forma del Mac («⌘⇧K») restano come
/// sono.
export function readKeys(shown: string): string {
  return shown
    .split(" ")
    .map((token) => {
      const chord = /^((?:(?:Ctrl|Alt|Shift|Maiusc)\+)+)(.+)$/.exec(token);
      const parts = chord ? [...chord[1]!.split("+").filter(Boolean), chord[2]!] : [token];
      return parts.map(readKeyName).join(" ");
    })
    .join(" ");
}
