// Il testo scritto in una cella, nella specie che la proprietà ha già: un
// giorno tiene l'ora della data che cambia, un numero in una colonna di numeri
// è un numero. Ogni altro testo resta testo, e la specie la dà il comando;
// solo su una data che c'è un testo che non è una data si rifiuta, perché la
// cambierebbe in testo senza dirlo.
import { t } from "../../i18n/strings";
import { declaredType, type PropertyTypes } from "../text/profiles/markdown/page/properties/kind";
import { dateShownOn } from "./calendar";
import { columnKind } from "./column-menu";
import type { BaseExpected, BaseRow } from "./data";
import { readDate } from "./filter";
import { propertyName } from "./sort";

/// Un giorno ISO che esiste, da solo o con l'ora: le forme che il core legge
/// come data (`parse_iso_date`).
const datedText = (text: string): boolean => {
  const day = /^(\d{4}-\d{2}-\d{2})(?:[Tt ](?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:[Zz]|[+-]\d{2}(?::[0-5]\d)?)?)?$/.exec(text.trim())?.[1];
  return day !== undefined && readDate(day) === day;
};

export function typedValue(text: string, expected: BaseExpected, column: string, rows: readonly BaseRow[], types: PropertyTypes): string | number {
  const read = expected.kind === "value" ? expected.value : undefined;
  const date = dateShownOn(read, text);
  if (date !== null) return date;
  if ((read as { kind?: unknown } | null | undefined)?.kind === "date" && !datedText(text)) throw new Error(t("base.cell.not_a_date"));
  // Una cella vuota non dice la sua specie: la dicono le altre, se nessuno
  // l'ha dichiarata. Solo un numero scritto com'è: «007» resta testo.
  const empty = read === undefined || read === null || (read as { kind?: unknown }).kind === "empty";
  if (empty && String(Number(text)) === text && Number.isFinite(Number(text))
    && declaredType(types, propertyName(column)) === null && columnKind(rows, column) === "number") return Number(text);
  return text;
}
