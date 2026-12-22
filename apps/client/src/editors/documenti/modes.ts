// Le modalità dei documenti, senza il codice dell'editor: le leggono la
// superficie e la prova del menu delle modalità.
import { t } from "../../i18n/strings";
import type { SurfaceMode } from "../core/registry";

/// Le modalità del documento, come in Word: Pagina (il foglio del file),
/// Scrittura (la colonna della nota, vestita dal tema) e Lettura (la carta,
/// senza barra e senza cursore). Pagina conserva l'id di quando era l'unica.
export const RICH_PAGE_MODE = "document";
export const RICH_WRITING_MODE = "writing";
export const RICH_READING_MODE = "reading";
/// Pagina e Lettura mostrano il file sulla sua carta, o adattato a quella del
/// tema; Scrittura è del tema, e del file tiene struttura ed enfasi. Figure
/// e frasi sono quelle del simulatore (`sheet.js` 199).
export const RICH_MODES: readonly SurfaceMode[] = [
  { id: "document", label: () => t("mode.page"), description: () => t("rich.mode.page.desc"), presentation: "surface", contextMode: "live_preview", looks: ["file", "adattato"], icon: "page" },
  { id: "writing", label: () => t("mode.writing"), description: () => t("rich.mode.writing.desc"), presentation: "surface", contextMode: "live_preview", looks: ["tema"], icon: "pencil" },
  { id: "reading", label: () => t("mode.reading"), description: () => t("rich.mode.reading.desc"), presentation: "surface", contextMode: "reading", looks: ["file", "adattato"], icon: "owl", toggle: false },
];
