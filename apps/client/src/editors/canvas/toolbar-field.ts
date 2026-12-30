// Il campo della colonna della lavagna nelle Impostazioni (`canvas.toolbar`).
//
// L'impostazione è un elenco di nomi di strumenti, e il pannello sa soltanto
// mostrarlo: quali strumenti ci sono e come si chiamano lo dice la lavagna. Il
// pannello carica questo modulo con un `import()` quando la riga c'è, come per
// `draw.toolbar`, e scrive ciò che il campo sceglie.

import type { SettingEntry } from "../../host/contract";
import { catalog, t } from "../../i18n/strings";
import { CANVAS_RAIL_TOOLS, isCanvasTool, type CanvasToolId } from "./chrome/rail";

/// La stringa che il catalogo della shell non ha: i nomi degli strumenti sono
/// quelli della colonna (`canvas.tool.*`).
const IT = {
  "canvas.toolbar.default": "Quelli di serie",
} as const;

const EN = {
  "canvas.toolbar.default": "The default ones",
} as const;

const strings = catalog(IT, { en: EN });

/// Gli strumenti della colonna, nell'ordine della colonna di serie (T49).
export const CANVAS_TOOLS: readonly CanvasToolId[] = CANVAS_RAIL_TOOLS;

const label = (tool: CanvasToolId): string => t(`canvas.tool.${tool}`);

/// Chi riceve una scelta: l'elenco intero da scrivere, lo strumento cambiato col
/// suo nome, e se ora è scelto.
export type ToolbarWrite = (value: string[], part: string, checked: boolean) => void;

/// Il campo: una casella per strumento. Un valore senza strumenti vuol dire la
/// colonna di serie, e le caselle mostrano quella, tutte accese, così si vede
/// che cosa c'è. La Selezione sta sempre nella colonna: la sua casella è ferma.
/// Cambiata una casella, la lista si scrive nel suo ordine, e un nome che la
/// lavagna non conosce resta in fondo.
export function canvasToolbarField(entry: SettingEntry, id: string, write: ToolbarWrite): HTMLElement {
  const value = Array.isArray(entry.value) ? entry.value : [];
  const chosen = value.filter(isCanvasTool);
  const shown: readonly string[] = chosen.length === 0 ? CANVAS_TOOLS : chosen;
  const unknown = value.filter((name) => !isCanvasTool(name));
  const root = document.createElement("div");
  root.className = "setting-features";
  root.id = id;
  root.setAttribute("role", "group");
  root.setAttribute("aria-labelledby", `${id}-label`);
  const group = document.createElement("fieldset");
  group.className = "setting-features-group";
  for (const tool of CANVAS_TOOLS) {
    const name = label(tool);
    const item = document.createElement("label");
    item.className = "setting-feature";
    const box = document.createElement("input");
    box.type = "checkbox";
    box.id = `${id}-${tool}`;
    box.checked = tool === "select" || shown.includes(tool);
    box.disabled = tool === "select";
    box.addEventListener("change", () => {
      const kept = shown.filter((each) => each !== tool);
      const next = box.checked ? [...kept, tool] : kept;
      // Un elenco vuoto vorrebbe dire la colonna di serie.
      write([...(next.length === 0 ? ["select"] : next), ...unknown], name, box.checked);
    });
    item.append(box, document.createTextNode(name));
    group.append(item);
  }
  root.append(group);
  return root;
}

/// Gli strumenti di `value` nel loro ordine; vuoto, «quelli di serie». Un nome
/// che la lavagna non conosce si dice com'è.
export function describeCanvasToolbar(value: readonly string[]): string {
  if (value.length === 0) return strings.t("canvas.toolbar.default");
  return value.map((name) => (isCanvasTool(name) ? label(name) : name)).join(", ");
}
