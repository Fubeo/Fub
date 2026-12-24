// La parte di una cartella che una scheda mostra (`![[f.xlsx#Budget!A1:E7]]`):
// il testo nel percorso, la risposta del provider che dice dove sta, e il nome
// di un foglio come lo scrive una formula.

import { parseRangeA1, type GridRange } from "./merges";

/// Il comando del provider che dice dove sta una parte (`fub.part`).
export const PART_COMMAND = "fub.part";

/// La parte che la scheda mostra (T43): il foglio, per id e per nome, e il
/// rettangolo, come lo dice il provider; per un grafico (T54) anche il suo id
/// nel file.
export interface SheetPart {
  readonly sheet: string;
  readonly name: string;
  readonly range: GridRange;
  readonly chart: number | null;
}

/// Dove sta una parte trovata, come la dice `fub.part`.
export interface FoundPart {
  readonly sheet: string;
  readonly range: GridRange;
  /// L'id del grafico che la parte nomina (T54); `null` per celle.
  readonly chart: number | null;
}

/// Una parte che il provider non trova: il testo cercato e le parti che ci
/// sono (`kind` `sheet`, `name`, `table`).
export interface LostPart {
  readonly text: string;
  readonly parts: readonly { readonly kind: string; readonly name: string }[];
}

/// La risposta di `fub.part`: dove sta, le parti che ci sono, o `null` se non
/// si legge (un provider diverso): allora la scheda mostra il foglio attivo.
export function sheetPartAnswer(
  result: string | null | undefined,
): FoundPart | { readonly parts: LostPart["parts"] } | null {
  if (typeof result !== "string") return null;
  let json: unknown;
  try {
    json = JSON.parse(result);
  } catch {
    return null;
  }
  if (typeof json !== "object" || json === null) return null;
  const answer = json as { found?: unknown; kind?: unknown; sheet?: unknown; range?: unknown; chart?: unknown; parts?: unknown };
  if (answer.found === true) {
    const range = typeof answer.range === "string" ? parseRangeA1(answer.range) : null;
    if (typeof answer.sheet !== "string" || !range) return null;
    if (answer.kind !== "chart") return { sheet: answer.sheet, range, chart: null };
    // Un grafico senza un id che si legge non si sa trovare nella finestra.
    const chart = answer.chart;
    return typeof chart === "number" && Number.isSafeInteger(chart) && chart >= 0 ? { sheet: answer.sheet, range, chart } : null;
  }
  if (answer.found !== false || !Array.isArray(answer.parts)) return null;
  const parts = answer.parts.flatMap((part: unknown) => {
    if (typeof part !== "object" || part === null) return [];
    const { kind, name } = part as { kind?: unknown; name?: unknown };
    return typeof kind === "string" && typeof name === "string" && name !== "" ? [{ kind, name }] : [];
  });
  return { parts };
}

/// Il testo della parte nel `subpath` (`#Budget!A1:E7` → `Budget!A1:E7`);
/// vuoto senza parte.
export function partText(subpath: string | null): string {
  return subpath === null ? "" : subpath.replace(/^#/, "").trim();
}

/// Il nome di un foglio come lo scrive una formula: fra apici se serve.
export function sheetRef(name: string): string {
  return /^[A-Za-z_][A-Za-z0-9_.]*$/.test(name) && !/^[A-Za-z]{1,3}[0-9]+$/.test(name) ? name : `'${name.replaceAll("'", "''")}'`;
}
