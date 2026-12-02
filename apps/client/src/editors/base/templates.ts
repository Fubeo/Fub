// I modelli di «Nuova da un modello»: le note della cartella dei modelli,
// lette dall'indice dall'impostazione `template.folder`.
import type { BaseSurfaceDeps } from "./data";
import { TEMPLATE_PLUGIN, templatesFolderOf } from "../../ui/template-fields";

/// Quanti modelli offre il menu di «Nuova».
const TEMPLATE_LIMIT = 100;

export async function listTemplates(deps: Pick<BaseSurfaceDeps, "queryIndex">): Promise<{ path: string; label: string }[]> {
  const folder = templatesFolderOf(await deps.queryIndex({ kind: "settings", plugin: TEMPLATE_PLUGIN }).then((set) => set.kind === "settings" ? set.value : [], () => []));
  const response = await deps.queryIndex({
    kind: "documents",
    matching: { any: [{ all: [{ negated: false, predicate: { kind: "folder", path: folder, descendants: true } }] }] },
    sort: null, select: { kind: "keys", keys: [] }, page: { offset: 0, limit: TEMPLATE_LIMIT }, excerpts: "omit",
  });
  if (response.kind !== "documents") throw new Error("base: risposta modelli fuori tema");
  return response.value.items
    .filter((item) => typeof item.doc === "string" && /\.md$/i.test(item.doc))
    .map((item) => ({ path: item.doc, label: item.doc.slice(item.doc.lastIndexOf("/") + 1).replace(/\.md$/i, "") }))
    .sort((a, b) => a.label.localeCompare(b.label));
}
