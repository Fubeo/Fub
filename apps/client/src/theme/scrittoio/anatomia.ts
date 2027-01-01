/**
 * L'inventario chiuso della shell Scrittoio: i pezzi, i loro componenti e gli
 * hook che una pelle `theme-2` può nominare.
 *
 * Qui non si elenca nessun hook: ogni pezzo dichiara i suoi nel modulo che gli
 * sta accanto (`anatomia/<pezzo>.ts`), e questo file li somma nell'ordine della
 * pelle. Un hook nominato da due pezzi (lo stato `selected`, il testo `muted`)
 * compare in tutti e due i moduli e una volta sola nell'unione.
 */
import { ORDER } from "./skin/order";
import { BASE_BAR } from "./anatomia/base-bar";
import { BASE_VIEWS } from "./anatomia/base-views";
import { CANVAS } from "./anatomia/canvas";
import { CANVAS_CARDS } from "./anatomia/canvas-cards";
import { CENTRES } from "./anatomia/centres";
import { CONTROLS } from "./anatomia/controls";
import { CORNICE } from "./anatomia/cornice";
import { DIAGRAMS } from "./anatomia/diagrams";
import { DOCUMENT } from "./anatomia/document";
import { DOCUMENT_BLOCKS } from "./anatomia/document-blocks";
import { DOCUMENT_META } from "./anatomia/document-meta";
import { DOCUMENT_PAGE } from "./anatomia/document-page";
import { DOCUMENT_ICON } from "./anatomia/document-icon";
import { DRAW } from "./anatomia/draw";
import { DRAW_ASTUCCIO } from "./anatomia/draw-astuccio";
import { DRAW_BANDA } from "./anatomia/draw-banda";
import { DRAW_BARRETTA } from "./anatomia/draw-barretta";
import { DRAW_DESIGN } from "./anatomia/draw-design";
import { DRAW_COLORE } from "./anatomia/draw-colore";
import { DRAW_DIALOGS } from "./anatomia/draw-dialogs";
import { DRAW_FOGLI } from "./anatomia/draw-fogli";
import { DRAW_GRIGLIA } from "./anatomia/draw-griglia";
import { DRAW_CRONOLOGIA_ACCESSO } from "./anatomia/draw-cronologia-accesso";
import { DRAW_INVITI } from "./anatomia/draw-inviti";
import { DRAW_MENU } from "./anatomia/draw-menu";
import { DRAW_OPZIONI } from "./anatomia/draw-opzioni";
import { DRAW_RADIALE } from "./anatomia/draw-radiale";
import { DRAW_VASSOIO } from "./anatomia/draw-vassoio";
import { EXV } from "./anatomia/exv";
import { DRAWERS } from "./anatomia/drawers";
import { EDITORS } from "./anatomia/editors";
import { UFFICIO } from "./anatomia/ufficio";
import { DOCX } from "./anatomia/docx";
import { FLOATING_BAR } from "./anatomia/floating-bar";
import { FLOATING_BAR_CUST } from "./anatomia/floating-bar-cust";
import { FLOATING_BAR_BOXES } from "./anatomia/floating-bar-boxes";
import { FLOATING_BAR_V71 } from "./anatomia/floating-bar-v71";
import { FLOATING_BAR_DECK } from "./anatomia/floating-bar-deck";
import { FLOATING_BAR_LIBRARY } from "./anatomia/floating-bar-library";
import { XLSX } from "./anatomia/xlsx";
import { FOGLI_STRETTI } from "./anatomia/fogli-stretti";
import { FOUNDATION } from "./anatomia/foundation";
import { FRAME } from "./anatomia/frame";
import { GRAPH } from "./anatomia/graph";
import { GRAPH_BENCH } from "./anatomia/graph-bench";
import { GRAPH_VICINI } from "./anatomia/graph-vicini";
import { GRID } from "./anatomia/grid";
import { HISTORY } from "./anatomia/history";
import { KIT } from "./anatomia/kit";
import { KIT_COLORE } from "./anatomia/kit-colore";
import { LAUNCHER } from "./anatomia/launcher";
import { LINK_CARD } from "./anatomia/link-card";
import { EXPORT } from "./anatomia/export";
import { EXPORT_PAGINA } from "./anatomia/export-pagina";
import { EXPORT_MOTO } from "./anatomia/export-moto";
import { LIVE_CARDS } from "./anatomia/live-cards";
import { MEDIA } from "./anatomia/media";
import { VASSOIO } from "./anatomia/vassoio";
import { PDF } from "./anatomia/pdf";
import { ASTUCCIO } from "./anatomia/astuccio";
import { MATH } from "./anatomia/math";
import { MENUS } from "./anatomia/menus";
import { MENUS_SLASH } from "./anatomia/menus-slash";
import { MOTION } from "./anatomia/motion";
import { NODES } from "./anatomia/nodes";
import { NOTICES } from "./anatomia/notices";
import { PANE_HEAD } from "./anatomia/pane-head";
import { RICH } from "./anatomia/rich";
import { SEARCH } from "./anatomia/search";
import { SETTINGS } from "./anatomia/settings";
import { SETTINGS_CAMPI } from "./anatomia/settings-campi";
import { SETTINGS_PAGINE } from "./anatomia/settings-pagine";
import { SETTINGS_ANTEPRIMA } from "./anatomia/settings-anteprima";
import { SETTINGS_ANTEPRIMA_SCENE } from "./anatomia/settings-anteprima-scene";
import { SETTINGS_FIGURE } from "./anatomia/settings-figure";
import { SETTINGS_TEMI } from "./anatomia/settings-temi";
import { SETTINGS_GRUPPI } from "./anatomia/settings-gruppi";
import { SHEETS } from "./anatomia/sheets";
import { SOLLEVAMENTO } from "./anatomia/sollevamento";
import { TAB_SWITCHER } from "./anatomia/tab-switcher";
import { TABELLA } from "./anatomia/tabella";
import { TREE } from "./anatomia/tree";
import { TRANSCLUSION } from "./anatomia/transclusion";
import { WELCOME } from "./anatomia/welcome";
import { CALENDARIO } from "./anatomia/calendario";
import { MARGINE } from "./anatomia/margine";
import { SCRIVANIA } from "./anatomia/scrivania";
import { LEGATO } from "./anatomia/legato";
import { JUMP } from "./anatomia/jump";
import type { Layer, PartAnatomy, ShellComponent } from "./anatomia/types";
import type { ContentGate } from "../../ui/sanitize-css";

export { LAYERS, STATE_NAMES } from "./anatomia/types";
export type { ComponentState, Layer, PartAnatomy, ShellComponent, StateName } from "./anatomia/types";

const DECLARED: readonly PartAnatomy[] = [
  FOUNDATION,
  CONTROLS,
  KIT,
  KIT_COLORE,
  LINK_CARD,
  CORNICE,
  FRAME,
  DRAWERS,
  TREE,
  SEARCH,
  SHEETS,
  PANE_HEAD,
  DOCUMENT,
  DOCUMENT_PAGE,
  DOCUMENT_ICON,
  DOCUMENT_BLOCKS,
  DOCUMENT_META,
  TABELLA,
  MATH,
  EDITORS,
  DOCX,
  XLSX,
  GRID,
  CANVAS,
  CANVAS_CARDS,
  BASE_BAR,
  BASE_VIEWS,
  RICH,
  TRANSCLUSION,
  LIVE_CARDS,
  DRAW,
  DRAW_CRONOLOGIA_ACCESSO,
  DRAW_VASSOIO,
  EXV,
  DRAW_BANDA,
  DRAW_ASTUCCIO,
  DRAW_OPZIONI,
  DRAW_FOGLI,
  DRAW_MENU,
  DRAW_GRIGLIA,
  DRAW_BARRETTA,
  DRAW_DESIGN,
  DRAW_INVITI,
  DRAW_COLORE,
  DRAW_RADIALE,
  MEDIA,
  VASSOIO,
  PDF,
  ASTUCCIO,
  NODES,
  GRAPH,
  GRAPH_BENCH,
  GRAPH_VICINI,
  MENUS,
  MENUS_SLASH,
  DIAGRAMS,
  LAUNCHER,
  TAB_SWITCHER,
  CENTRES,
  NOTICES,
  EXPORT,
  EXPORT_PAGINA,
  EXPORT_MOTO,
  DRAW_DIALOGS,
  SETTINGS,
  SETTINGS_CAMPI,
  SETTINGS_PAGINE,
  SETTINGS_ANTEPRIMA,
  SETTINGS_ANTEPRIMA_SCENE,
  SETTINGS_FIGURE,
  SETTINGS_TEMI,
  SETTINGS_GRUPPI,
  WELCOME,
  HISTORY,
  FOGLI_STRETTI,
  SOLLEVAMENTO,
  CALENDARIO,
  MARGINE,
  SCRIVANIA,
  LEGATO,
  JUMP,
  MOTION,
  FLOATING_BAR,
  FLOATING_BAR_CUST,
  FLOATING_BAR_BOXES,
  FLOATING_BAR_V71,
  FLOATING_BAR_DECK,
  FLOATING_BAR_LIBRARY,
  UFFICIO,
];

/** I pezzi, nell'ordine in cui la pelle si monta. */
export const PARTS: readonly PartAnatomy[] = ORDER.map((name) => {
  const part = DECLARED.find((candidate) => candidate.part === name);
  if (!part) throw new Error(`anatomia: il pezzo «${name}» non ha un modulo`);
  return part;
});

/** Ogni componente, con il pezzo che lo veste. */
export const COMPONENTS: readonly (ShellComponent & { readonly part: string })[] = PARTS.flatMap((part) =>
  part.components.map((component) => ({ ...component, part: part.part })),
);

/** I componenti che Fub costruisce, cioè senza quelli ritirati: ciò che un
 * catalogo mostra. */
export const LIVE_COMPONENTS = COMPONENTS.filter((component) => !component.retired);

/**
 * Le classi dell'aspetto del contenuto (`theme/content-look.ts`), che la shell
 * mette sulla radice della regione del contenuto. Sono hook anche quando la
 * pelle della casa non le nomina: un frammento scrive `.look-tema
 * .grid-cell`, e la meccanica di `look-file` e `look-adattato` sta in
 * `structure.css`, che non si tematizza.
 */
export const LOOK_HOOKS: readonly string[] = ["look-tema", "look-file", "look-adattato"];

/** Le classi che una pelle `theme-2` può nominare. */
export const HOOKS: readonly string[] = [
  ...new Set([...PARTS.flatMap((part) => part.components.flatMap((component) => component.hooks)), ...LOOK_HOOKS]),
];

/** Gli hook di un pezzo: ciò che il suo CSS deve nominare, né più né meno. */
export function hooksOf(part: string): readonly string[] {
  const found = PARTS.find((candidate) => candidate.part === part);
  return found ? [...new Set(found.components.flatMap((component) => component.hooks))] : [];
}

/** Gli hook che la pelle della casa non veste (`ShellComponent.unstyled`). */
export const UNSTYLED: ReadonlySet<string> = new Set(PARTS.flatMap((part) => part.components.flatMap((component) => component.unstyled ?? [])));

/** Gli hook che restano nel contratto senza più un componente
 * (`ShellComponent.retired`). */
export const RETIRED: ReadonlySet<string> = new Set(COMPONENTS.flatMap((component) => (component.retired ? component.hooks : [])));

/** Lo strato di un hook in un componente: il suo, quello del componente o
 * quello del pezzo. */
function layerIn(part: PartAnatomy, component: ShellComponent, hook: string): Layer {
  return component.layers?.[hook] ?? component.layer ?? part.layer;
}

/**
 * Gli hook che due componenti dichiarano di due strati diversi, come
 * `hook: strato, strato`. Il presidio lo vuole vuoto: un hook ha uno strato
 * solo, e chi lo condivide lo dichiara uguale.
 */
export const LAYER_CONFLICTS: readonly string[] = (() => {
  const seen = new Map<string, Set<Layer>>();
  for (const part of PARTS) {
    for (const component of part.components) {
      for (const hook of component.hooks) {
        const layers = seen.get(hook) ?? new Set<Layer>();
        layers.add(layerIn(part, component, hook));
        seen.set(hook, layers);
      }
    }
  }
  return [...seen].filter(([, layers]) => layers.size > 1).map(([hook, layers]) => `${hook}: ${[...layers].join(", ")}`);
})();

/** Lo strato di ogni hook; per uno conteso vale il primo che lo dichiara. */
export const HOOK_LAYERS: Readonly<Record<string, Layer>> = (() => {
  const layers: Record<string, Layer> = {};
  for (const part of PARTS) {
    for (const component of part.components) {
      for (const hook of component.hooks) layers[hook] ??= layerIn(part, component, hook);
    }
  }
  for (const hook of LOOK_HOOKS) layers[hook] ??= "contenuto";
  return layers;
})();

/**
 * Il gate del contenuto: le classi di contenuto dei componenti che offrono
 * `file` o `adattato`, e le cornici che lo contengono. In quegli aspetti il
 * contenuto lo disegna la meccanica di `structure.css`, e una pelle lo veste
 * soltanto sotto `.look-tema`.
 */
export const CONTENT_GATE: ContentGate = (() => {
  const hooks = new Set<string>();
  const scopes = new Set<string>();
  for (const part of PARTS) {
    for (const component of part.components) {
      if (!component.gate) continue;
      for (const hook of component.hooks) if (layerIn(part, component, hook) === "contenuto") hooks.add(hook);
      for (const hook of component.gate.scope) scopes.add(hook);
    }
  }
  return { hooks: [...hooks], scopes: [...scopes] };
})();
