// Le voci del tasto destro su una tabella in Sorgente: le stesse parole della
// griglia della Live.
import { MENU_RULE, type SurfaceMenuEntry, type SurfaceMenuItem } from "../../../core/editor-menu";
import { t } from "../../../../i18n/strings";

/// `actionItem` è la voce di un'azione dell'editor, come la fa la superficie.
export function sourceTableEntries(actionItem: (action: string, label: string, extra?: Partial<SurfaceMenuItem>) => SurfaceMenuItem): SurfaceMenuEntry[] {
  return [
    { id: "markdown.table.insert", label: t("table.menu.insert"), items: [
      actionItem("markdown.table.row.before", t("table.menu.sub.row_above")),
      actionItem("markdown.table.row.after", t("table.menu.sub.row_below")),
      MENU_RULE,
      actionItem("markdown.table.column.before", t("table.menu.sub.column_left")),
      actionItem("markdown.table.column.after", t("table.menu.sub.column_right")),
    ] },
    { id: "markdown.table.move", label: t("table.menu.move"), items: [
      actionItem("markdown.table.row.up", t("table.menu.sub.row_up")),
      actionItem("markdown.table.row.down", t("table.menu.sub.row_down")),
      actionItem("markdown.table.column.left", t("table.menu.sub.column_left")),
      actionItem("markdown.table.column.right", t("table.menu.sub.column_right")),
    ] },
    MENU_RULE,
    { id: "markdown.table.sort", label: t("table.menu.sort"), items: [
      actionItem("markdown.table.sort.ascending", t("table.menu.sub.sort_ascending")),
      actionItem("markdown.table.sort.descending", t("table.menu.sub.sort_descending")),
    ] },
    MENU_RULE,
    actionItem("markdown.table.row.delete", t("table.menu.delete_row"), { danger: true }),
    actionItem("markdown.table.column.delete", t("table.menu.delete_column"), { danger: true }),
  ];
}
