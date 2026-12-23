// I campioni che le scene e le figure delle card scrivono: un link, una data,
// un'ora, la settimana (simulatore, `settings-preview.js`: `pvLink`, `pvDate`,
// `pvHour`, `PV_DAYS`, `pvFirst`).
//
// Differenze dal simulatore, ognuna col suo perché:
// - i valori sono quelli dell'host (`monday`, `h12`…), e il valore vuoto è
//   «come il sistema»: si legge dal sistema vero, non è sempre il lunedì e le
//   24 ore;
// - il link Markdown dalla radice porta la «/» davanti, come lo scrive Fub
//   (`markdownDestination`): senza, sarebbe relativo alla nota;
// - le iniziali dei giorni sono quelle della lingua di Fub, non sempre le
//   italiane: con un'altra lingua «D L M M G V S» non direbbe il primo giorno.
import { resolvedLanguage } from "../../../../i18n/strings";
import { systemFirstDayFor, systemHourCycleFor } from "../../../../state/locale";

/// Come si scrive un link nuovo: la nota aperta è Progetti/Concerto/Scaletta,
/// il bersaglio Persone/Anna.
export function previewLink(style: string, format: string): string {
  if (style === "wiki") return format === "shortest" ? "[[Anna]]" : "[[Persone/Anna]]";
  return format === "absolute" ? "[Anna](/Persone/Anna.md)" : "[Anna](../../Persone/Anna.md)";
}

/// La data di prova (26 novembre 2026) nel formato scelto.
export function previewDate(format: string): string {
  const known: Record<string, string> = { iso: "2026-11-26", dmy: "26/11/2026", mdy: "11/26/2026", ymd: "2026/11/26" };
  if (known[format]) return known[format]!;
  if (/[YMD]/.test(format)) {
    return format.replace(/YYYY/g, "2026").replace(/YY/g, "26").replace(/MM/g, "11").replace(/DD/g, "26").replace(/M/g, "11").replace(/D/g, "26");
  }
  return known["iso"]!;
}

/// Le sei e mezza di sera nell'orologio scelto.
export const previewHour = (cycle: string): string =>
  /12/.test(cycle || systemHourCycleFor(resolvedLanguage())) ? "6:30 PM" : "18:30";

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

/// Il primo giorno della settimana come indice (0 = domenica).
export function firstDay(value: string): number {
  const at = WEEKDAYS.indexOf(value || systemFirstDayFor(resolvedLanguage()));
  return at < 0 ? 1 : at;
}

/// Le iniziali dei giorni, dalla domenica, nella lingua di Fub.
export function weekdayLetters(): string[] {
  const narrow = new Intl.DateTimeFormat(resolvedLanguage(), { weekday: "narrow", timeZone: "UTC" });
  // Il primo novembre 2026 è domenica.
  return WEEKDAYS.map((_, i) => narrow.format(new Date(Date.UTC(2026, 10, 1 + i))));
}
