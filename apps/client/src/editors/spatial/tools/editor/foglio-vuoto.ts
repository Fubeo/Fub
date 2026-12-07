// La regola pura del foglio vuoto (Piano 8 T14, `SVZ_NOINK` / `svzInk` di
// `PLAN-ui/sorgenti/svg-v27.js` 833–844): vero appena il modello contiene un
// elemento grafico (anche nascosto), ignorando `defs`, metadati, contenitori
// vuoti e la carta/tavole di Fub (`fub:role="paper"` / `"board"`).

import { displayBinding } from "../../../../ui/commands";
import { elementChildren, type ContainerNode, type DocumentModel, type ElementPart } from "../../scene/model";
import { t } from "../../strings";
import { toolSpec, type Workspace } from "../registry";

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

const inkCache = new WeakMap<DocumentModel, boolean>();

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
/// non contano come inchiostro. Si ferma al primo elemento trovato ed è memorizzato
/// per revisione del `DocumentModel`.
export function haInchiostro(model: DocumentModel | null): boolean {
  if (model === null) return false;
  const cached = inkCache.get(model);
  if (cached !== undefined) return cached;
  const root: ContainerNode = model.root;
  let found = false;
  for (const child of elementChildren(root)) {
    if (hasInkIn(child)) {
      found = true;
      break;
    }
  }
  inkCache.set(model, found);
  return found;
}

export type LatoStrumenti = "basso" | "sinistra" | "destra";

let latoCorrente: LatoStrumenti = "sinistra";
const latoListeners = new Set<() => void>();

export function latoStrumenti(): LatoStrumenti {
  return latoCorrente;
}

/// Aggiorna il lato dell'astuccio annunciato dall'invito del foglio vuoto (T14, T9).
export function setLatoStrumenti(lato: LatoStrumenti): void {
  if (latoCorrente === lato) return;
  latoCorrente = lato;
  for (const listener of latoListeners) listener();
}

export function fraseLatoStrumenti(lato: LatoStrumenti): string {
  if (lato === "sinistra") return t("draw.cornice.empty.side.sinistra");
  if (lato === "destra") return t("draw.cornice.empty.side.destra");
  return t("draw.cornice.empty.side.basso");
}

export interface EmptySheetState {
  readonly model: DocumentModel | null;
  readonly editable: boolean;
  readonly healthy: boolean;
  readonly workspace: Workspace;
  readonly engineActive: boolean;
  readonly compact?: boolean;
}

export interface EmptySheetInviteHandle {
  readonly element: HTMLElement;
  sync(state: EmptySheetState): void;
  destroy(): void;
}

function exampleKeys(workspace: Workspace, engineActive: boolean): readonly (readonly [string, string])[] {
  if (workspace === "full" && engineActive) {
    return [
      ["M", t("draw.tool.rect").toLowerCase()],
      ["P", "penna"],
    ];
  }
  const rectKey = toolSpec("rect").shortcut;
  const penKey = toolSpec("pen").shortcut;
  const pairs: [string, string][] = [];
  if (rectKey) pairs.push([displayBinding(rectKey), t("draw.tool.rect").toLowerCase()]);
  if (penKey) pairs.push([displayBinding(penKey), t("draw.tool.pen").toLowerCase()]);
  return pairs;
}

/// Costruisce l'invito del foglio vuoto con nodi DOM (`b`, `span`, `kbd`),
/// mai con `innerHTML`, secondo `PLAN.md` Piano 8 T14.
export function createEmptySheetInvite(host: HTMLElement): EmptySheetInviteHandle {
  const doc = host.ownerDocument;
  const el = doc.createElement("div");
  el.className = "draw-foglio-vuoto";
  el.setAttribute("aria-hidden", "true");
  el.hidden = true;
  host.append(el);

  let lastState: EmptySheetState | null = null;

  const paint = (state: EmptySheetState): void => {
    lastState = state;
    const show =
      !state.compact &&
      state.editable &&
      state.healthy &&
      state.model !== null &&
      !haInchiostro(state.model);
    el.hidden = !show;
    if (!show) return;

    const title = doc.createElement("b");
    title.textContent = t("draw.cornice.empty.title");

    const line2 = doc.createElement("span");
    line2.append(doc.createTextNode(t("draw.cornice.empty.pick", { side: fraseLatoStrumenti(latoCorrente) })));
    const examples = exampleKeys(state.workspace, state.engineActive);
    if (examples.length > 0) {
      line2.append(doc.createTextNode(t("draw.cornice.empty.letter.prefix")));
      examples.forEach(([keyText, name], i) => {
        if (i > 0) line2.append(doc.createTextNode(", "));
        const kbd = doc.createElement("kbd");
        kbd.textContent = keyText;
        line2.append(kbd, doc.createTextNode(` ${name}`));
      });
      line2.append(doc.createTextNode(t("draw.cornice.empty.letter.suffix")));
    }

    const line3 = doc.createElement("span");
    if (state.workspace === "full" && state.engineActive) {
      line3.textContent = t("draw.cornice.empty.search.full");
    } else {
      line3.append(doc.createTextNode(t("draw.cornice.empty.search.lead")));
      const kbd = doc.createElement("kbd");
      kbd.textContent = displayBinding("Mod-/");
      line3.append(kbd, doc.createTextNode(t("draw.cornice.empty.search.tail")));
    }

    el.replaceChildren(title, line2, line3);
  };

  const onSide = () => {
    if (lastState !== null) paint(lastState);
  };
  latoListeners.add(onSide);

  return {
    element: el,
    sync: paint,
    destroy() {
      latoListeners.delete(onSide);
      el.remove();
    },
  };
}
