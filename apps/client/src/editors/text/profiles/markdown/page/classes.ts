// Le classi della pagina in `cssclasses` e i gesti che le cambiano: la
// regola pura, senza DOM, che usano il menu «…» della testata e le azioni
// «Larghezza piena» e «Carattere» del menu del riquadro (`actions.ts`).
import { isolateHistory } from "@codemirror/commands";
import type { EditorState, StateCommand } from "@codemirror/state";
import { lastEntry, listItems, propertyBlock, setProperty } from "../properties";
import { PAGE_FONTS, type PageFont } from "./page-action-ids";

export { PAGE_FONTS, type PageFont };

/// Un gesto sulle classi: `wide` e `small` si accendono e si spengono, il
/// carattere è uno solo (o quello del tema, `null`).
export type PageClassChange = { readonly toggle: "wide" | "small" } | { readonly font: PageFont | null };

/// Le classi dopo un gesto del menu.
export function pageClassesWith(classes: readonly string[], change: PageClassChange): string[] {
  if ("toggle" in change) {
    return classes.includes(change.toggle) ? classes.filter((name) => name !== change.toggle) : [...classes, change.toggle];
  }
  const rest = classes.filter((name) => !(PAGE_FONTS as readonly string[]).includes(name));
  return change.font ? [...rest, change.font] : rest;
}

/// Le classi della pagina, se si possono riscrivere: `null` con un
/// frontmatter che YAML non legge, o con un `cssclasses` scritto in una
/// forma che la riscrittura perderebbe (un commento, un'ancora). Come la
/// testata, che lì non scrive niente.
export function writablePageClasses(state: EditorState): string[] | null {
  const block = propertyBlock(state);
  if (block?.unreadable) return null;
  const entry = block ? lastEntry(block.entries, "cssclasses") : undefined;
  if (entry && !entry.simple) return null;
  return listItems(entry?.value ?? null);
}

/// Il gesto come comando dell'editor, con un passo d'annullamento suo. Un
/// gesto che lascia le classi come sono non scrive niente.
export function changePageClasses(change: PageClassChange): StateCommand {
  return ({ state, dispatch }) => {
    if (state.readOnly) return false;
    const classes = writablePageClasses(state);
    if (classes === null) return false;
    const next = pageClassesWith(classes, change);
    if (next.length === classes.length && next.every((name, i) => name === classes[i])) return true;
    const edit = setProperty(state, "cssclasses", next.length > 0 ? next : null);
    if (!edit) return false;
    dispatch(state.update({ changes: edit, annotations: isolateHistory.of("full"), userEvent: "input" }));
    return true;
  };
}
