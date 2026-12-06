// La regola pura del foglio vuoto (Piano 8 T14, `SVZ_NOINK` / `svzInk` di
// `PLAN-ui/sorgenti/svg-v27.js` 833–844): vero appena il modello contiene un
// elemento grafico (anche nascosto), ignorando `defs`, metadati, contenitori
// vuoti e la carta/tavole di Fub (`fub:role="paper"` / `"board"`).

import { elementChildren, type ContainerNode, type DocumentModel, type ElementPart } from "../../scene/model";

const NO_INK_TAGS: ReadonlySet<string> = new Set([
  "defs",
  "title",
  "desc",
  "style",
  "metadata",
  "script",
  "g",
  "svg",
  "a",
  "switch",
]);

const FUB_CHROME_ROLES: ReadonlySet<string> = new Set(["paper", "board"]);

function nodeTag(node: ElementPart): string {
  return node.facts.local;
}

function hasInkIn(node: ElementPart): boolean {
  const role = node.details?.role;
  if (role && FUB_CHROME_ROLES.has(role)) return false;

  const tag = nodeTag(node).toLowerCase();
  if (tag === "defs" || tag === "title" || tag === "desc" || tag === "style" || tag === "metadata" || tag === "script") {
    return false;
  }
  if (!NO_INK_TAGS.has(tag)) return true;

  if (node.kind === "container") {
    for (const child of elementChildren(node)) {
      if (hasInkIn(child)) return true;
    }
  }
  return false;
}

/// Vero se il modello contiene almeno un elemento disegnato (anche nascosto).
/// I gruppi e i livelli vuoti, i `defs`, i metadati e la pagina/tavole di Fub
/// non contano come inchiostro. Si ferma al primo elemento trovato.
export function haInchiostro(model: DocumentModel | null): boolean {
  if (model === null) return false;
  const root: ContainerNode = model.root;
  for (const child of elementChildren(root)) {
    if (hasInkIn(child)) return true;
  }
  return false;
}

export type LatoStrumenti = "basso" | "sinistra" | "destra";

export function fraseLatoStrumenti(lato: LatoStrumenti): string {
  if (lato === "sinistra") return "qui a sinistra";
  if (lato === "destra") return "qui a destra";
  return "qui sotto";
}
