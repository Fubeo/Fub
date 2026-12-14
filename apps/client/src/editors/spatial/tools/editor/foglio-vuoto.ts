// La regola pura del foglio vuoto (Piano 8 T14, `SVZ_NOINK` / `svzInk` di
// `PLAN-ui/sorgenti/svg-v27.js` 833–844): vero appena il modello contiene un
// elemento grafico (anche nascosto), ignorando `defs`, metadati, contenitori
// vuoti e la carta/tavole di Fub (`fub:role="paper"` / `"board"`).

import { displayBinding, keyName } from "../../../../ui/commands";
import { elementChildren, type ContainerNode, type DocumentModel, type ElementPart } from "../../scene/model";
import { t } from "../../strings";
import { TOOLS, type ToolSpec, type Workspace } from "../registry";
import type { EditorContext } from "./context";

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

const SKIP_SUBTREE_TAGS: ReadonlySet<string> = new Set([
  "defs",
  "title",
  "desc",
  "style",
  "metadata",
  "script",
]);

const FUB_CHROME_ROLES: ReadonlySet<string> = new Set(["paper", "board"]);

function hasInkIn(node: ElementPart): boolean {
  const role = node.details?.role;
  if (role && FUB_CHROME_ROLES.has(role)) return false;

  const tag = node.facts.local.toLowerCase();
  if (SKIP_SUBTREE_TAGS.has(tag)) return false;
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
/// non contano come inchiostro. Si ferma al primo elemento trovato. Niente
/// memoria per modello: il motore modifica lo stesso `DocumentModel` sul
/// posto (`scene/tree.ts`), e una memoria lo darebbe vuoto anche dopo il
/// primo tratto. Il giro intero costa solo su un foglio vuoto o quasi.
export function haInchiostro(model: DocumentModel | null): boolean {
  if (model === null) return false;
  const root: ContainerNode = model.root;
  for (const child of elementChildren(root)) {
    if (hasInkIn(child)) return true;
  }
  return false;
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

/// Una voce di strumento dell'indice del motore: id dello strumento e tasto.
export interface EngineToolKeyEntry {
  readonly strumento: string;
  readonly tasto: string | null;
}

export interface EmptySheetState {
  readonly model: DocumentModel | null;
  readonly editable: boolean;
  readonly healthy: boolean;
  readonly workspace: Workspace;
  readonly engineActive: boolean;
  readonly compact?: boolean;
  /// Voci dell'indice del motore (Completo); se omesso si legge dall'indice caricato.
  readonly engineTools?: readonly EngineToolKeyEntry[];
  /// Registro strumenti (Semplice); di serie `TOOLS` di `../registry`.
  readonly tools?: readonly Pick<ToolSpec, "id" | "shortcut">[];
  /// Tasto della ricerca comandi; di serie `Mod-/`.
  readonly searchBinding?: string;
}

/// Lo stato dell'invito letto dall'editor: un posto solo, per chi lo
/// ridisegna a ogni scena (`controls.ts`) e per chi lo ridisegna quando
/// cambiano spazio, motore o lingua (`stage.ts`).
export function statoFoglioVuoto(ctx: EditorContext, editable: boolean): EmptySheetState {
  return {
    model: ctx.engine.model,
    editable,
    healthy: ctx.engine.status === "fubdraw" && ctx.engine.model !== null,
    workspace: ctx.workspace,
    engineActive: ctx.completoMotore?.()?.conMotore?.() === true,
    // `ctx.compact` non è mai impostato: la scheda passa `options.compact`.
    compact: ctx.options.compact === true,
  };
}

export interface EmptySheetInviteHandle {
  readonly element: HTMLElement;
  sync(state: EmptySheetState): void;
  destroy(): void;
}

/// Formatta il tasto di uno strumento con `displayBinding` della shell:
/// una lettera singola senza modificatori viene resa maiuscola (`keyName`),
/// i tasti del motore con `+` vengono portati nella forma della shell (`Cmd+` → `Mod-`).
function formatToolKey(raw: string | null | undefined): string {
  const trimmed = (raw ?? "").trim();
  if (trimmed === "") return "";
  if (trimmed.includes("+") || trimmed.includes("-")) {
    const normalized = trimmed
      .replace(/\bCmd\+/g, "Mod-")
      .replace(/\b(Ctrl|Alt|Shift)\+/g, "$1-");
    return displayBinding(normalized);
  }
  return keyName(displayBinding(trimmed));
}

/// Cache delle voci strumento dell'indice del motore, caricate pigramente solo nel Completo.
let loadedEngineTools: readonly EngineToolKeyEntry[] | null = null;
let loadingEngineTools: Promise<void> | null = null;
const indexListeners = new Set<() => void>();

function ensureEngineTools(): void {
  if (loadedEngineTools !== null || loadingEngineTools !== null) return;
  // Dal Completo si entra solo da `completo/index.ts` (il confine che
  // `vite build` controlla, plugin `completo-confini`).
  loadingEngineTools = import("../../completo/index")
    .then(({ indiceDeiComandi }) => indiceDeiComandi())
    .then((idx) => {
      const entries: EngineToolKeyEntry[] = [];
      for (const voce of idx.voci) {
        if ("strumento" in voce.chiamata) {
          entries.push({ strumento: voce.chiamata.strumento, tasto: voce.tasto });
        }
      }
      loadedEngineTools = entries;
      for (const listener of [...indexListeners]) listener();
    })
    .catch(() => {
      // Se l'indice non arriva si potrà riprovare alla prossima sincronia.
    })
    .finally(() => {
      loadingEngineTools = null;
    });
}

/// Coppie `[tasto, nome]` per la parentesi dell'invito: prese dal registro
/// (`registry.ts`) nel Semplice e dall'indice del motore nel Completo col motore.
/// Uno strumento senza lettera esce dalla parentesi.
export function tastiEsempio(
  workspace: Workspace,
  engineActive: boolean,
  opzioni?: {
    readonly tools?: readonly Pick<ToolSpec, "id" | "shortcut">[];
    readonly engineTools?: readonly EngineToolKeyEntry[];
  },
): readonly (readonly [string, string])[] {
  const pairs: [string, string][] = [];
  if (workspace === "full" && engineActive) {
    const entries = opzioni?.engineTools ?? loadedEngineTools ?? [];
    const keyOf = (strumento: string): string => formatToolKey(entries.find((e) => e.strumento === strumento)?.tasto);
    const rectKey = keyOf("rectangle");
    const penKey = keyOf("pen");
    if (rectKey !== "") pairs.push([rectKey, t("draw.cornice.empty.tool.rect")]);
    if (penKey !== "") pairs.push([penKey, t("draw.cornice.empty.tool.pen")]);
    return pairs;
  }
  const list = opzioni?.tools ?? TOOLS;
  const rectKey = formatToolKey(list.find((spec) => spec.id === "rect")?.shortcut);
  const penKey = formatToolKey(list.find((spec) => spec.id === "pen")?.shortcut);
  if (rectKey !== "") pairs.push([rectKey, t("draw.cornice.empty.tool.rect")]);
  if (penKey !== "") pairs.push([penKey, t("draw.cornice.empty.tool.ink")]);
  return pairs;
}

/// Costruisce l'invito del foglio vuoto con nodi DOM (`b`, `span`, `kbd`),
/// mai con `innerHTML`, secondo `PLAN.md` Piano 8 T14.
/// Se `host` è passato, appende l'invito in `host`; se è `null`, il chiamante
/// lo monta dove serve (per esempio nella `tail` di `chrome.place`).
export function createEmptySheetInvite(host: HTMLElement | null = null, ownerDoc: Document = host?.ownerDocument ?? document): EmptySheetInviteHandle {
  const el = ownerDoc.createElement("div");
  el.className = "draw-foglio-vuoto";
  el.setAttribute("aria-hidden", "true");
  el.hidden = true;
  if (host !== null) host.append(el);

  let lastState: EmptySheetState | null = null;
  let destroyed = false;

  const paint = (state: EmptySheetState): void => {
    if (destroyed) return;
    lastState = state;
    const show =
      !state.compact &&
      state.editable &&
      state.healthy &&
      state.model !== null &&
      !haInchiostro(state.model);
    el.hidden = !show;
    if (!show) return;

    if (state.workspace === "full" && state.engineActive && state.engineTools === undefined && loadedEngineTools === null) {
      ensureEngineTools();
    }

    const title = ownerDoc.createElement("b");
    title.textContent = t("draw.cornice.empty.title");

    const line2 = ownerDoc.createElement("span");
    line2.append(ownerDoc.createTextNode(t("draw.cornice.empty.pick", { side: fraseLatoStrumenti(latoCorrente) })));
    const examples = tastiEsempio(state.workspace, state.engineActive, {
      tools: state.tools,
      engineTools: state.engineTools,
    });
    if (examples.length > 0) {
      line2.append(ownerDoc.createTextNode(t("draw.cornice.empty.letter.prefix")));
      examples.forEach(([keyText, name], i) => {
        if (i > 0) line2.append(ownerDoc.createTextNode(", "));
        const kbd = ownerDoc.createElement("kbd");
        kbd.textContent = keyText;
        line2.append(kbd, ownerDoc.createTextNode(` ${name}`));
      });
      line2.append(ownerDoc.createTextNode(t("draw.cornice.empty.letter.suffix")));
    }

    const line3 = ownerDoc.createElement("span");
    if (state.workspace === "full" && state.engineActive) {
      line3.textContent = t("draw.cornice.empty.search.full");
    } else {
      line3.append(ownerDoc.createTextNode(t("draw.cornice.empty.search.lead")));
      const kbd = ownerDoc.createElement("kbd");
      kbd.textContent = displayBinding(state.searchBinding ?? "Mod-/");
      line3.append(kbd, ownerDoc.createTextNode(t("draw.cornice.empty.search.tail")));
    }

    el.replaceChildren(title, line2, line3);
  };

  const repaint = () => {
    if (!destroyed && lastState !== null) paint(lastState);
  };
  latoListeners.add(repaint);
  indexListeners.add(repaint);

  return {
    element: el,
    sync: paint,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      latoListeners.delete(repaint);
      indexListeners.delete(repaint);
      el.remove();
    },
  };
}
