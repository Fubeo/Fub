// I rifiuti dei comandi dei fogli che il provider dice con un codice chiuso
// (`crates/fub-format-xlsx/src/rifiuti.rs`): «Vai a» (e la casella del nome),
// Trova, «Vai a formato speciale» e il nome dato a un foglio. Il motore della
// cartella li dice in inglese, per chi usa GridCraft; il provider li porta qui
// come codice, in un `bad_args`, e la shell li dice nella lingua di chi guarda.
//
// Si confronta il codice intero con un elenco chiuso, mai un pezzo di prosa:
// un messaggio che non è nell'elenco resta quello che era.
import { asPluginError } from "../../host/errors";
import { t } from "../../i18n/strings";

/// I codici che il provider dà, e che la shell sa dire.
export const GRID_REFUSALS = [
  "grid.reference.unreadable",
  "grid.reference.unknown_sheet",
  "grid.reference.unknown_name",
  "grid.reference.out_of_bounds",
  "grid.reference.not_cells",
  "grid.reference.protected",
  "grid.find.nothing_found",
  "grid.special.no_cells",
  "grid.shape.too_long",
  "grid.sheet.name_blank",
  "grid.sheet.name_too_long",
  "grid.sheet.name_characters",
  "grid.sheet.name_apostrophe",
  "grid.sheet.name_reserved",
  "grid.sheet.name_taken",
  // Lo dice la griglia, prima di dare il comando (`_giveNow`).
  "grid.sheet.moved",
] as const;

export type GridRefusal = (typeof GRID_REFUSALS)[number];

const KNOWN: ReadonlySet<string> = new Set(GRID_REFUSALS);

/// Il codice di un rifiuto del provider, o `null` se l'errore non ne porta
/// uno che la shell conosce.
export function gridRefusalOf(error: unknown): GridRefusal | null {
  const plugin = asPluginError(error);
  if (!plugin || plugin.kind !== "bad_args" || !KNOWN.has(plugin.message)) return null;
  return plugin.message as GridRefusal;
}

/// I parametri JSON del comando, per nominare ciò che si era scritto.
function paramsOf(params: string): Record<string, unknown> {
  try {
    const value = JSON.parse(params) as unknown;
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/// Il foglio davanti all'ultimo «!», senza apici (`'Il foglio'!A1`).
export function sheetOf(reference: string): string {
  const bang = reference.lastIndexOf("!");
  const sheet = (bang < 0 ? reference : reference.slice(0, bang)).trim();
  const quoted = /^'(.*)'$/s.exec(sheet);
  return quoted ? quoted[1]!.replaceAll("''", "'") : sheet;
}

/// La frase del rifiuto `code` del comando coi parametri `params` (JSON).
export function gridRefusalText(code: GridRefusal, params: string): string {
  const given = paramsOf(params);
  const text = (key: string): string => (typeof given[key] === "string" ? (given[key] as string).trim() : "");
  const reference = text("reference") || text("range");
  switch (code) {
    case "grid.reference.unreadable":
      return t("grid.refusal.unreadable", { reference });
    case "grid.reference.unknown_sheet":
      return t("grid.refusal.unknown_sheet", { sheet: sheetOf(reference) });
    case "grid.reference.unknown_name":
      return t("grid.refusal.unknown_name", { reference });
    case "grid.reference.out_of_bounds":
      return t("grid.refusal.out_of_bounds", { reference });
    case "grid.reference.not_cells":
      return t("grid.refusal.not_cells", { reference });
    case "grid.reference.protected":
      return t("grid.refusal.protected", { reference });
    case "grid.find.nothing_found":
      return t("grid.refusal.nothing_found", { what: typeof given.what === "string" ? given.what : "" });
    case "grid.special.no_cells":
      return t("grid.refusal.no_cells");
    case "grid.shape.too_long":
      return t("grid.box.too_long");
    case "grid.sheet.name_blank":
      return t("grid.refusal.name_blank");
    case "grid.sheet.name_too_long":
      return t("grid.refusal.name_too_long");
    case "grid.sheet.name_characters":
      return t("grid.refusal.name_characters");
    case "grid.sheet.name_apostrophe":
      return t("grid.refusal.name_apostrophe");
    case "grid.sheet.name_reserved":
      return t("grid.refusal.name_reserved");
    case "grid.sheet.name_taken":
      return t("grid.refusal.name_taken", { name: text("name") });
    case "grid.sheet.moved":
      return t("grid.draft.moved");
  }
}
