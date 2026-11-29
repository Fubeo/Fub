// I modelli di «Nuova da un modello»: le note della cartella dei modelli,
// lette dall'indice.
import type { BaseSurfaceDeps } from "./data";

/// La cartella dei modelli, per «Nuova da un modello»: la convenzione di
/// `note.from_template` (`fub-features/src/template.rs`).
const TEMPLATES_FOLDER = "Templates";
/// Quanti modelli offre il menu di «Nuova».
const TEMPLATE_LIMIT = 100;

export async function listTemplates(deps: Pick<BaseSurfaceDeps, "queryIndex">): Promise<{ path: string; label: string }[]> {
  const response = await deps.queryIndex({
    kind: "documents",
    matching: { any: [{ all: [{ negated: false, predicate: { kind: "folder", path: TEMPLATES_FOLDER, descendants: true } }] }] },
    sort: null, select: { kind: "keys", keys: [] }, page: { offset: 0, limit: TEMPLATE_LIMIT }, excerpts: "omit",
  });
  if (response.kind !== "documents") throw new Error("base: risposta modelli fuori tema");
  return response.value.items
    .filter((item) => typeof item.doc === "string" && /\.md$/i.test(item.doc))
    .map((item) => ({ path: item.doc, label: item.doc.slice(item.doc.lastIndexOf("/") + 1).replace(/\.md$/i, "") }))
    .sort((a, b) => a.label.localeCompare(b.label));
}
