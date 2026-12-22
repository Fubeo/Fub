// Le voci del testo nel menu del tasto destro (T27): ciò che sta al cursore
// (una revisione, una tabella), gli appunti, il formato del carattere, lo
// stile e il paragrafo, cosa inserire, trova. Il menu lo disegna la shell
// (`editor-menu.ts`); le parti sopra il testo (il correttore, l'oggetto)
// mettono le loro voci prima di queste. Il simulatore apre qui solo la
// citazione nella nota, che Fub non ha (domanda 7): le voci sono quelle
// dell'editor ricco di oggi, coi comandi del motore del vassoio.
import { t } from "../../../i18n/strings";
import { MENU_RULE, menuBelow, type SurfaceClipboardOp, type SurfaceMenu, type SurfaceMenuEntry, type SurfaceMenuItem } from "../../core/editor-menu";
import type { SurfacePoint } from "../../core/registry";
import type { Disposer, DxPartContext } from "../context";
import type { DocCommandState } from "../engine/protocol";
import { CELL_MOVES, CELL_SPLITS, splitParams, styleLabel, type DocStyleEntry } from "./spec";
import { barText } from "./strings";

/** Come `POINTER_PRIORITY.text`: sotto il correttore (20) e l'oggetto (30). */
export const TEXT_MENU_PRIORITY = 10;

type Params = Readonly<Record<string, unknown>>;

export interface TextMenuDeps {
  /** Lo stato dei comandi alla selezione; `null` finché il documento si apre. */
  cmd(): DocCommandState | null;
  /** Si scrive adesso: non in sola lettura, non in Lettura, e il file si è aperto. */
  editable(): boolean;
  send(command: string, params?: Params): void;
  styles(): Promise<readonly DocStyleEntry[]>;
  find(): void;
  /** `false` dove i commenti non hanno un pannello: la voce non si offre. */
  readonly comments?: boolean;
}

export function mountTextMenu(ctx: DxPartContext, deps: TextMenuDeps): Disposer {
  /** Il riquadro dove il menu si apre da tastiera: la scelta, o il cursore. */
  const anchor = (): DOMRect | null => {
    const over = ctx.layers.root;
    const box = over.querySelector<HTMLElement>(".dx-sels")?.firstElementChild ?? over.querySelector<HTMLElement>(".dx-caret");
    const rect = box?.getBoundingClientRect();
    return rect && (rect.width > 0 || rect.height > 0) ? rect : null;
  };

  const menu = (at: SurfacePoint | null): SurfaceMenu | null => {
    const cmd = deps.cmd();
    const s = ctx.state.get();
    if (!cmd || s.broken) return null;
    const writable = deps.editable();
    const can = (command: string): boolean => writable && !cmd.disabled.includes(command);
    const run = (id: string, label: string, command: string, params?: Params, more: Partial<SurfaceMenuItem> = {}): SurfaceMenuItem => ({
      id: `documenti.${id}`,
      label,
      enabled: can(command),
      run: () => deps.send(command, params),
      ...more,
    });

    const context: SurfaceMenuEntry[] = [];
    if (cmd.change) {
      context.push(
        run("review.accept", barText("rv.accept"), "review.accept", undefined, { icon: "check" }),
        run("review.reject", barText("rv.reject"), "review.reject", undefined, { icon: "close" }),
      );
    }
    if (cmd.table) {
      if (context.length > 0) context.push(MENU_RULE);
      context.push({
        id: "documenti.table",
        label: t("editor_menu.table"),
        icon: "table",
        enabled: writable,
        items: [
          run("table.row.above", barText("row.above"), "table.insertRowAbove"),
          run("table.row.below", barText("row.below"), "table.insertRowBelow"),
          run("table.column.left", barText("col.left"), "table.insertColumnLeft"),
          run("table.column.right", barText("col.right"), "table.insertColumnRight"),
          MENU_RULE,
          ...CELL_MOVES.map((m) =>
            run(`table.move.${m.way}`, barText(m.name), m.command, { by: m.by }, { chord: m.chord, enabled: can(m.command) && cmd.cells?.[m.way] === true }),
          ),
          MENU_RULE,
          run("table.merge", barText("cells.merge"), "table.merge", undefined, { enabled: can("table.merge") && cmd.cells?.merge === true }),
          run("table.split", barText("cells.split"), "table.split", splitParams(CELL_SPLITS[0]!), { enabled: can("table.split") && cmd.cells?.split === true }),
          MENU_RULE,
          run("table.row.delete", barText("del.row"), "table.deleteRow"),
          run("table.column.delete", barText("del.col"), "table.deleteColumn"),
          run("table.delete", barText("del.table"), "table.deleteTable", undefined, { icon: "trash", danger: true }),
        ],
      });
    }

    const style = cmd.format["style"];
    const current = typeof style === "string" ? style : null;
    const styles: SurfaceMenuItem = {
      id: "documenti.style",
      label: barText("style"),
      enabled: can("para.style"),
      load: async () =>
        (await deps.styles())
          .filter((entry) => entry.kind === "paragraph" && entry.quick === true)
          .map((entry): SurfaceMenuItem => ({
            id: `documenti.style.${entry.id}`,
            label: styleLabel(entry.name),
            radio: true,
            checked: entry.id === current,
            run: () => deps.send("para.style", { style: entry.id }),
          })),
    };
    const box = at ? null : anchor();
    return {
      target: { kind: cmd.table ? "table" : cmd.selection ? "selection" : "text" },
      ...(box ? { at: menuBelow(box) } : {}),
      ...(context.length > 0 ? { context } : {}),
      clipboard: {
        offers: { cut: writable && cmd.selection, copy: cmd.selection, paste: writable, "paste-plain": writable, "select-all": true },
        run: (op: SurfaceClipboardOp) => ctx.bus.emit("clipboard:run", { op }),
      },
      format: writable
        ? ["markdown.bold", "markdown.italic", "rich.underline", "markdown.strikethrough", "rich.superscript", "rich.subscript", "markdown.clear"]
        : [],
      edit: writable
        ? [
            styles,
            {
              id: "rich.align.menu",
              label: t("editor_menu.rich.align"),
              items: ["rich.align.left", "rich.align.center", "rich.align.right", "rich.align.justify"],
            },
            { id: "rich.indent.menu", label: t("editor_menu.rich.indent"), items: ["rich.indent.increase", "rich.indent.decrease"] },
          ]
        : [],
      insert: writable ? ["rich.break.page", run("footnote", barText("fn"), "references.footnote", {}, { icon: "footnote" }), ...(deps.comments === false ? [] : ["rich.comment"])] : [],
      tail: [{ id: "documenti.find", label: barText("find"), icon: "search", chord: "Mod-f", run: deps.find }],
    };
  };
  return ctx.offer.menu({ priority: TEXT_MENU_PRIORITY, menu });
}
