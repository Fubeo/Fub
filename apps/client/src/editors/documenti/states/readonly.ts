// Perché un documento si legge soltanto: la fascia sopra la pagina e la scheda della shell dicono lo stesso.
import type { PackageMeta } from "../../../host/contract-documents";

/**
 * Il testo per un documento che non si scrive. Prima chi lo ha protetto; che Fub non saprebbe riscriverlo
 * si dice solo se è vero anche quello.
 */
export function readonlyText(meta: Pick<PackageMeta, "readonly" | "missing">): "readonlyImport" | "readonlyProtected" | "readonlyProtectedLossy" | "readonlyLossy" {
  if (meta.readonly === "import") return "readonlyImport";
  if (meta.readonly !== "protected") return "readonlyLossy";
  return meta.missing.length > 0 ? "readonlyProtectedLossy" : "readonlyProtected";
}
