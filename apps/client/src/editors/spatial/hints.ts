// Che cosa dice la riga dei suggerimenti sotto un disegno (E6): i tasti della
// modalità di adesso, come `svgHints` e `svxHints` del simulatore
// (`svg-view.js`). La superficie apre la fonte (`editors/core/hints.ts`) e passa lo stato; qui si sceglie soltanto il
// testo, così il test lo legge senza montare un disegno.
//
// Differenze dal simulatore, con il motivo:
// - in Visualizzazione la rotella ingrandisce da sola e «0» adatta
//   (`media/zoom-view.ts`): la riga dice questi, non «Ctrl + rotella» e
//   «Maiusc 1», che lì non fanno niente;
// - «Ctrl U sorgente accanto» c'è soltanto quando la persona ha dato un tasto
//   al comando (`shell.doc.source.side` non ne ha di serie): la riga non
//   promette un tasto che non c'è.
//
// Per un disegno di Excalidraw la riga è quella di `exHints` (`obs-exv.js`),
// con due differenze: in Sorgente dice soltanto che il testo cambia il disegno
// (la scena compressa l'app non la legge ancora, quindi non promette che i
// testi in chiaro vincano su di lei), e senza l'astuccio la Modifica non c'è,
// così `Ctrl E` porta alla Sorgente e da lì torna a guardare.

import { t } from "../../i18n/strings";
import type { HintContext, HintItem } from "../core/hints";
import { toolSpec, type Workspace } from "./tools/registry";
import { A_PIU_CLIC } from "./motore/tracciati";

/// Gli strumenti del motore che tengono un tracciato aperto fra un clic e
/// l'altro (la Penna del Completo e le sue sorelle).
const PATH_TOOLS = A_PIU_CLIC;

/// Lo strumento del motore che ritocca i punti (la Selezione diretta, «A»).
const NODES_TOOL = "directSelection";

export interface DrawingHintState {
  /// `read` Visualizzazione, `draw` Modifica, `source` il testo del file.
  readonly mode: "read" | "draw" | "source";
  readonly workspace: Workspace;
  /// Lo strumento del motore scelto, o `null`.
  readonly engineTool: string | null;
  /// Lo strumento del motore ha un'interazione in corso (un tracciato aperto).
  readonly busy: boolean;
  /// Ci sono oggetti scelti.
  readonly selected: boolean;
  /// I tasti che lo strumento del motore prende adesso (`claims_keys`):
  /// Invio e ⌫ del tracciato ci sono solo se li prende. Assente: non lo dice.
  readonly claims?: readonly string[];
  /// Le lettere che scelgono davvero uno strumento (dell'editor, o pronte nel
  /// motore): la riga non promette le altre. Assente: tutte.
  readonly letters?: ReadonlySet<string>;
  /// La griglia c'è in questo spazio. Assente: c'è.
  readonly grid?: boolean;
}

/// Un campo dove si scrive: lì i tasti del disegno non partono, e la riga
/// lascia la parola a chi li prende.
export function typesHere(el: Element | null): boolean {
  if (el === null) return false;
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return true;
  if (el instanceof HTMLInputElement) return !["button", "checkbox", "radio", "range", "color"].includes(el.type);
  return el instanceof HTMLElement && el.isContentEditable;
}

/// Il tasto con cui la superficie passa alla modalità compagna (`Mod-e`).
const toggle = (say: string): HintItem => ({ command: "shell.mode.reading", say });
const keys = (list: readonly string[], say: string): HintItem => ({ keys: list, say });
const words = (say: string): HintItem => ({ keys: [], say });
/// La lettera di uno strumento dell'editor, come la barra la scrive.
const tool = (id: Parameters<typeof toolSpec>[0], say: string): HintItem => keys([toolSpec(id).shortcut], say);

export function drawingHints(state: DrawingHintState): HintContext {
  /// Una voce che vale solo se il suo tasto fa davvero quella cosa.
  const letter = (key: string, item: HintItem): HintItem[] => state.letters === undefined || state.letters.has(key) ? [item] : [];
  const claimed = (key: string, item: HintItem): HintItem[] => state.claims === undefined || state.claims.includes(key) ? [item] : [];
  const simple = (id: Parameters<typeof toolSpec>[0], say: string): HintItem[] => letter(toolSpec(id).shortcut, tool(id, say));
  if (state.mode === "source") {
    return { id: "disegno-sorgente", items: [words(t("draw.hints.source")), toggle(t("draw.hints.edit"))] };
  }
  if (state.mode === "read") {
    return { id: "disegno-vista", items: [
      words(t("draw.hints.view.wheel")),
      keys(["0"], t("draw.hints.view.fit")),
      { command: "shell.doc.source.side", say: t("draw.hints.view.source_side") },
      toggle(t("draw.hints.edit")),
    ] };
  }
  const full = state.workspace === "full";
  if (state.engineTool !== null && PATH_TOOLS.has(state.engineTool) && state.busy) {
    return { id: "disegno-tracciato", items: [
      ...claimed("Enter", keys(["Enter"], t("draw.hints.path.finish"))),
      ...claimed("Backspace", keys(["Backspace"], t("draw.hints.path.back"))),
      words(t("draw.hints.path.close")),
    ] };
  }
  if (state.engineTool === NODES_TOOL && state.selected) {
    return { id: "disegno-punti", items: full
      ? [
        keys(["Enter"], t("draw.hints.nodes.done")),
        keys(["Delete"], t("draw.hints.nodes.delete")),
        keys(["Alt"], t("draw.hints.nodes.break")),
        words(t("draw.hints.nodes.double")),
      ]
      : [
        keys(["Enter"], t("draw.hints.nodes.done")),
        keys(["Delete"], t("draw.hints.nodes.delete")),
        words(t("draw.hints.nodes.drag")),
      ] };
  }
  if (full) {
    return { id: "disegno-completo", items: [
      ...letter("v", keys(["v"], t("draw.hints.full.select"))),
      ...letter("a", keys(["a"], t("draw.hints.full.nodes"))),
      ...letter("p", keys(["p"], t("draw.hints.full.pen"))),
      keys(["Mod"], t("draw.hints.full.free")),
      keys(["Mod-y"], t("draw.hints.full.outlines")),
    ] };
  }
  return { id: "disegno-semplice", items: [
    ...simple("select", t("draw.hints.simple.select")),
    ...simple("rect", t("draw.hints.simple.rect")),
    ...simple("eraser", t("draw.hints.simple.eraser")),
    ...(state.grid === false ? [] : [keys(["#"], t("draw.hints.simple.grid"))]),
    toggle(t("draw.hints.simple.view")),
  ] };
}

/// La riga di un disegno di Excalidraw (`exHints` del simulatore). `canEdit`:
/// la superficie offre la Modifica (c'è l'astuccio degli strumenti).
export function exvHints(mode: "read" | "draw" | "source", canEdit: boolean): HintContext {
  if (mode === "source") {
    return { id: "exv-sorgente", items: [words(t("draw.hints.source")), toggle(canEdit ? t("draw.hints.edit") : t("draw.hints.simple.view"))] };
  }
  if (mode === "draw") {
    return { id: "exv-modifica", items: [
      keys(["v"], t("draw.hints.simple.select")),
      keys(["r"], t("draw.hints.simple.rect")),
      keys(["a"], t("exv.hints.arrow")),
      keys(["t"], t("exv.hints.text")),
      keys(["q"], t("exv.hints.lock")),
      toggle(t("draw.hints.simple.view")),
    ] };
  }
  return { id: "exv-vista", items: [
    keys(["Mod"], t("exv.hints.wheel")),
    keys(["Shift-1"], t("draw.hints.view.fit")),
    words(t("exv.hints.links")),
    toggle(canEdit ? t("draw.hints.edit") : t("exv.hints.source")),
  ] };
}
