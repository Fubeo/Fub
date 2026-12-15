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
    return false;
  }
  // Un `svg` annidato, uno `switch` o un gruppo estraneo restano foglie
  // del modello (`scene/model.ts`): si guarda il loro testo, senza i rami
  // che non si vedono, come fa `svzInk` sui figli.
  return node.elements > 0 && foglieConInchiostro(node.raw);
}

/// Il testo di una foglia del modello letto tag per tag: salta commenti,
/// CDATA, istruzioni e dichiarazioni, legge gli attributi tra virgolette
/// (un `>` lì dentro non chiude il tag), toglie il prefisso del nome e salta
/// interi i rami che non si vedono, contando gli annidamenti. Il testo viene
/// da un documento già letto bene: un pezzo che non torna vale inchiostro,
/// così l'invito non copre mai un disegno.
function foglieConInchiostro(raw: string): boolean {
  let i = 0;
  let prima = true;
  /// Dentro un ramo invisibile: quanti suoi tag aperti restano da chiudere.
  let salta = 0;
  const n = raw.length;
  while (i < n) {
    const lt = raw.indexOf("<", i);
    if (lt < 0) return false;
    if (raw.startsWith("<!--", lt)) {
      const end = raw.indexOf("-->", lt + 4);
      if (end < 0) return true;
      i = end + 3;
      continue;
    }
    if (raw.startsWith("<![CDATA[", lt)) {
      const end = raw.indexOf("]]>", lt + 9);
      if (end < 0) return true;
      i = end + 3;
      continue;
    }
    if (raw[lt + 1] === "?" || raw[lt + 1] === "!") {
      const end = raw.indexOf(">", lt + 2);
      if (end < 0) return true;
      i = end + 1;
      continue;
    }
    const chiude = raw[lt + 1] === "/";
    let j = lt + (chiude ? 2 : 1);
    const nameStart = j;
    while (j < n && !/[\s/>]/.test(raw[j]!)) j++;
    const qname = raw.slice(nameStart, j);
    if (qname === "") return true;
    // Fino al `>` del tag, saltando i valori tra virgolette.
    while (j < n && raw[j] !== ">") {
      const c = raw[j]!;
      if (c === '"' || c === "'") {
        const end = raw.indexOf(c, j + 1);
        if (end < 0) return true;
        j = end + 1;
        continue;
      }
      j++;
    }
    if (j >= n) return true;
    const autochiuso = raw[j - 1] === "/";
    i = j + 1;
    const local = qname.slice(qname.indexOf(":") + 1).toLowerCase();
    if (chiude) {
      if (salta > 0) salta--;
      continue;
    }
    if (salta > 0) {
      if (!autochiuso) salta++;
      continue;
    }
    // Il primo è l'elemento stesso (un contenitore).
    if (prima) {
      prima = false;
      continue;
    }
    if (SKIP_SUBTREE_TAGS.has(local)) {
      if (!autochiuso) salta = 1;
      continue;
    }
    if (!NO_INK_TAGS.has(local)) return true;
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
  /// Il lato dell'astuccio di questo riquadro; se omesso vale `setLatoStrumenti`.
  readonly lato?: LatoStrumenti;
  /// Si vede il pulsante «Tutti gli strumenti» in fondo alla colonna del
  /// Completo. Con la barra fluttuante, o con una colonna scelta da chi usa,
  /// non c'è: l'invito manda alla ricerca dei comandi.
  readonly allTools?: boolean;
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
    // Stretto, la colonna va sotto il foglio (`chrome/workspace.ts`).
    lato: ctx.root.dataset.narrow !== undefined ? "basso" : undefined,
    allTools: colonnaDiSerieVisibile(ctx),
  };
}

/// La colonna del Completo di serie, che finisce con «Tutti gli strumenti»,
/// si vede (`chrome/rail.ts`): la barra fluttuante la nasconde, e una colonna
/// scelta da chi usa non ha quel pulsante.
function colonnaDiSerieVisibile(ctx: EditorContext): boolean {
  if ((ctx.completo?.() ?? null) === null || ctx.column.length > 0) return false;
  return ctx.railColumn.isConnected && ctx.railColumn.closest("[hidden]") === null;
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
  // L'invito si ridisegna a ogni stato (anche a ogni fotogramma del
  // puntatore): i nodi si rifanno solo se il testo cambia.
  let dipinto = "";

  const paint = (state: EmptySheetState): void => {
    if (destroyed) return;
    lastState = state;
    const show =
      !state.compact &&
      state.editable &&
      state.healthy &&
      state.model !== null &&
      !haInchiostro(state.model);
    if (!show) {
      el.hidden = true;
      dipinto = "";
      return;
    }

    if (state.workspace === "full" && state.engineActive && state.engineTools === undefined && loadedEngineTools === null) {
      ensureEngineTools();
    }

    const title = ownerDoc.createElement("b");
    title.textContent = t("draw.cornice.empty.title");

    const line2 = ownerDoc.createElement("span");
    line2.append(ownerDoc.createTextNode(t("draw.cornice.empty.pick", { side: fraseLatoStrumenti(state.lato ?? latoCorrente) })));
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
    if (state.workspace === "full" && state.engineActive && state.allTools === true) {
      line3.textContent = t("draw.cornice.empty.search.full", { all: t("draw.chrome.column.all") });
    } else {
      line3.append(ownerDoc.createTextNode(t("draw.cornice.empty.search.lead")));
      const kbd = ownerDoc.createElement("kbd");
      kbd.textContent = displayBinding(state.searchBinding ?? "Mod-/");
      line3.append(kbd, ownerDoc.createTextNode(t("draw.cornice.empty.search.tail")));
    }

    const chiave = [title, line2, line3].map((n) => n.innerHTML).join("\n");
    el.hidden = false;
    if (chiave === dipinto) return;
    dipinto = chiave;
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
