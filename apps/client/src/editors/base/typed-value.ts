// Il testo scritto in una cella, nella specie che la proprietà ha già: un
// giorno tiene l'ora della data che cambia, un numero in una colonna di numeri
// è un numero. Ogni altro testo resta testo, e la specie la dà il comando.
import { declaredType, type PropertyTypes } from "../text/profiles/markdown/page/properties/kind";
import { dateShownOn } from "./calendar";
import { columnKind } from "./column-menu";
import type { BaseExpected, BaseRow } from "./data";
import { propertyName } from "./sort";

export function typedValue(text: string, expected: BaseExpected, column: string, rows: readonly BaseRow[], types: PropertyTypes): string | number {
  const read = expected.kind === "value" ? expected.value : undefined;
  const date = dateShownOn(read, text);
  if (date !== null) return date;
  // Una cella vuota non dice la sua specie: la dicono le altre, se nessuno
  // l'ha dichiarata. Solo un numero scritto com'è: «007» resta testo.
  const empty = read === undefined || read === null || (read as { kind?: unknown }).kind === "empty";
  if (empty && String(Number(text)) === text && Number.isFinite(Number(text))
    && declaredType(types, propertyName(column)) === null && columnKind(rows, column) === "number") return Number(text);
  return text;
}
