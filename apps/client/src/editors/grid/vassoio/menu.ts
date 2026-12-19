// Il menu del tasto destro del foglio col vassoio: le voci del simulatore
// (`xlCtx`, `PLAN-ui/src/xlsx-ops.js` 467-481) per una cella, una riga e una
// colonna; per l'angolo, la linguetta e un oggetto, che il simulatore non ha,
// le voci di sempre (`contextEntries` di `ribbon/context.ts`).
//
// Le figure sono quelle del simulatore, che il vassoio registra
// (`kit/office-bar/icons.ts`). Gli appunti (Taglia, Copia, Incolla) li mette
// già il menu dell'editor (`editors/grid/menu.ts`), come in ogni editor;
// «Cita nella nota» del simulatore resta fuori. Ogni voce è un comando del
// catalogo: una che la cartella non serve non c'è, una spenta si vede e dice
// perché (`commandUnavailable`), in sola lettura restano accese solo quelle
// che leggono.
import { MENU_RULE, type SurfaceMenuEntry, type SurfaceMenuItem } from "../../core/editor-menu";
import type { GridCommandState } from "../../../host/contract";
import { commandUnavailable, OWN_DIALOGS } from "../palette/commands";
import type { GridMenuTarget } from "../ribbon/context";
import { contextEntries } from "../ribbon/context";
import { t as ribbonT, type RibbonKey } from "../ribbon/strings";
import type { MenuEntry } from "../ribbon/tabs/base";
import type { TrayContext } from "./sezioni";
import { plural, t } from "./strings-menu";

/** Una voce del simulatore: il comando, il testo, la figura, l'accordo. */
interface Spec {
  readonly id: string;
  readonly label: string;
  readonly icon?: string;
  readonly chord?: string;
  readonly checked?: boolean;
  /** Il gesto, quando non è dare il comando: aprire il commento. */
  readonly run?: () => void;
}

const bare = (reason: string): string => reason.replace(/[.。]\s*$/, "");

/** Quante righe e colonne tocca la selezione del motore. */
function spans(ctx: TrayContext): { readonly rows: number; readonly columns: number } {
  const { anchor, focus } = ctx.engine.selection();
  const from = anchor ?? focus;
  return { rows: Math.abs(focus.row - from.row) + 1, columns: Math.abs(focus.column - from.column) + 1 };
}

/** Le voci del menu del tasto destro su `target`, vuote se la cartella non dà comandi. */
export function trayContextMenu(ctx: TrayContext, target: GridMenuTarget): SurfaceMenuEntry[] {
  const { engine } = ctx;
  if (ctx.life.closed || !engine.commandable()) return [];
  const states = new Map<string, GridCommandState>(engine.commands().map((state) => [state.id, state]));
  const writable = engine.writable?.() ?? true;
  const why = (id: string): string | null => {
    const state = states.get(id);
    if (!state) return null;
    const reason = commandUnavailable(id, state, writable);
    return reason === null ? null : bare(reason);
  };
  const give = (id: string, params: Readonly<Record<string, unknown>> = {}): void => {
    if (!ctx.life.closed) ctx.give(id, JSON.stringify(params));
  };

  /** Le voci a gruppi, coi separatori fra i gruppi che restano. */
  const groups = (...parts: readonly (readonly Spec[])[]): SurfaceMenuEntry[] => {
    const out: SurfaceMenuEntry[] = [];
    for (const part of parts) {
      const items = part.filter((spec) => states.has(spec.id)).map((spec): SurfaceMenuItem => {
        const reason = why(spec.id);
        return {
          id: spec.id,
          label: spec.label,
          icon: spec.icon,
          chord: spec.chord,
          checked: spec.checked,
          enabled: reason === null,
          description: reason ?? undefined,
          run: spec.run ?? (() => give(spec.id)),
        };
      });
      if (items.length === 0) continue;
      if (out.length > 0) out.push(MENU_RULE);
      out.push(...items);
    }
    return out;
  };

  const clear: Spec = { id: "edit.clearContents", label: t("clear"), icon: "eraser", chord: "Delete" };

  switch (target) {
    case "column": {
      const { columns } = spans(ctx);
      return groups(
        [
          { id: "home.insertColumns", label: plural(columns, "col.insert.one", "col.insert.many"), icon: "row-add" },
          { id: "home.deleteColumns", label: plural(columns, "col.delete.one", "col.delete.many"), icon: "trash" },
          clear,
        ],
        [
          { id: "home.autofitColumnWidth", label: t("col.fit") },
          { id: "home.hideColumns", label: t("hide"), chord: "Mod-0" },
          { id: "home.unhideColumns", label: t("unhide"), chord: "Mod-Shift-0" },
        ],
      );
    }
    case "row": {
      const { rows } = spans(ctx);
      return groups(
        [
          { id: "home.insertRows", label: plural(rows, "row.insert.one", "row.insert.many"), icon: "row-add" },
          { id: "home.deleteRows", label: plural(rows, "row.delete.one", "row.delete.many"), icon: "trash" },
          clear,
        ],
        [
          { id: "home.autofitRowHeight", label: t("row.fit") },
          { id: "home.hideRows", label: t("hide"), chord: "Mod-9" },
          { id: "home.unhideRows", label: t("unhide"), chord: "Mod-Shift-9" },
        ],
      );
    }
    case "cell": {
      const view = ctx.view();
      const commented = engine.activeComment?.() === true;
      return groups(
        [
          { id: "home.insertRows", label: t("cell.row.insert"), icon: "row-add" },
          { id: "home.insertColumns", label: t("cell.col.insert") },
          { id: "home.deleteRows", label: t("cell.row.delete") },
          { id: "home.deleteColumns", label: t("cell.col.delete") },
          clear,
        ],
        [
          {
            id: "review.newComment",
            label: t(commented ? "comment.open" : "comment.new"),
            icon: "comment",
            chord: "Shift-F2",
            run: () => openComment(ctx),
          },
        ],
        [
          { id: "data.sortAscending", label: t("sort.az"), icon: "sort-az" },
          { id: "data.sortDescending", label: t("sort.za"), icon: "sort-za" },
          { id: "data.filter", label: t("filter"), icon: "filter", chord: "Mod-Shift-l", checked: view.table?.filter_button === true },
        ],
      );
    }
    default:
      return ribbonItems(contextEntries(target, ctx.view()), states, why, ctx);
  }
}

/** Il commento della cella attiva: la sua finestra, come il vassoio. */
function openComment(ctx: TrayContext): void {
  if (ctx.life.closed) return;
  const own = OWN_DIALOGS["review.newComment"];
  if (typeof own === "string") ctx.engine.openDialog(own, "{}");
  else ctx.give("review.newComment", "{}");
}

/**
 * Le voci di `contextEntries` come le vuole il menu dell'editor, con le
 * regole del nastro del kit (`surfaceItems` di `kit/ribbon/ribbon.ts`): un
 * sottomenu senza voci servite sparisce, il separatore di una voce che non
 * c'è passa alla prossima.
 */
function ribbonItems(
  entries: readonly MenuEntry[],
  states: ReadonlyMap<string, GridCommandState>,
  why: (id: string) => string | null,
  ctx: TrayContext,
): SurfaceMenuEntry[] {
  const served = (id: string): boolean => states.has(id);
  const text = (label: MenuEntry["label"]): string => (typeof label === "string" ? ribbonT(label as RibbonKey) : label.raw);
  const out: SurfaceMenuEntry[] = [];
  let separate = false;
  for (const entry of entries) {
    separate ||= entry.separator === true;
    if (!(entry.requires ?? []).every(served)) continue;
    let item: SurfaceMenuItem | null = null;
    if (entry.submenu) {
      const children = entry.submenu();
      if (children instanceof Promise) continue;
      const inner = ribbonItems(children, states, why, ctx);
      if (inner.length > 0) item = { id: `grid.menu.${text(entry.label)}`, label: text(entry.label), icon: entry.icon, items: inner };
    } else if (entry.id && served(entry.id)) {
      const id = entry.id;
      const reason = why(id);
      item = {
        id,
        label: text(entry.label),
        icon: entry.icon,
        enabled: reason === null,
        description: reason ?? entry.description,
        checked: entry.checked,
        run: () => {
          if (ctx.life.closed) return;
          const params = JSON.stringify(entry.params ?? {});
          if (entry.dialog) ctx.engine.openDialog(entry.dialog, params);
          else ctx.give(id, params);
        },
      };
    }
    if (!item) continue;
    if (separate && out.length > 0) out.push(MENU_RULE);
    out.push(item);
    separate = false;
  }
  return out;
}
