// Le schede Dati, Revisione e Visualizza della barra dei fogli
// (`../tabs.ts`).

import { type MenuEntry, type RibbonTab, toggle } from "./base";

// ── Dati ────────────────────────────────────────────────────────────────

export const DATA: RibbonTab = {
  id: "data",
  label: "ribbon.tab.data",
  groups: [
    {
      id: "sort",
      label: "ribbon.group.sort_filter",
      icon: "gr-sort-filter",
      columns: [
        {
          rows: [
            [{ kind: "button", id: "data.sortAscending", label: "ribbon.sort.ascending", icon: "gr-sort-asc" }],
            [{ kind: "button", id: "data.sortDescending", label: "ribbon.sort.descending", icon: "gr-sort-desc" }],
          ],
        },
        { kind: "button", id: "data.sort", dialog: "sort", label: "ribbon.data.sort", icon: "gr-sort" },
        { kind: "button", id: "data.filter", label: "ribbon.filter", icon: "gr-filter" },
        {
          rows: [
            [{ kind: "button", id: "data.clearFilter", label: "ribbon.filter.clear", icon: "gr-filter-clear" }],
            [{ kind: "button", id: "data.reapply", label: "ribbon.filter.reapply", icon: "gr-reapply" }],
            [{ kind: "button", id: "data.advancedFilter", dialog: "advancedFilter", label: "ribbon.data.advanced", icon: "gr-filter-advanced" }],
          ],
        },
      ],
    },
    {
      id: "tools",
      label: "ribbon.group.data_tools",
      icon: "gr-flash",
      columns: [
        { kind: "button", id: "data.textToColumns", dialog: "textToColumns", label: "ribbon.data.text_to_columns", icon: "gr-text-columns" },
        { kind: "button", id: "data.flashFill", label: "ribbon.fill_menu.flash", icon: "gr-flash" },
        { kind: "button", id: "data.removeDuplicates", dialog: "removeDuplicates", label: "ribbon.data.remove_duplicates", icon: "gr-duplicates" },
        { kind: "button", id: "data.validation", dialog: "dataValidation", label: "ribbon.data.validation", icon: "gr-validation" },
      ],
    },
    {
      id: "forecast",
      label: "ribbon.group.forecast",
      icon: "gr-what-if",
      columns: [
        {
          kind: "menu",
          label: "ribbon.data.what_if",
          icon: "gr-what-if",
          items: () => [{ label: "ribbon.data.goal_seek", id: "data.goalSeek", dialog: "goalSeek" }],
        },
      ],
    },
    {
      id: "outline",
      label: "ribbon.group.outline",
      icon: "gr-group",
      columns: [
        {
          kind: "split",
          id: "data.group",
          label: "ribbon.outline.group",
          menuLabel: "ribbon.outline.group.menu",
          icon: "gr-group",
          menu: () => [
            { label: "ribbon.outline.rows", id: "data.group", params: { by: "rows" } },
            { label: "ribbon.outline.columns", id: "data.group", params: { by: "cols" } },
          ],
        },
        {
          kind: "split",
          id: "data.ungroup",
          label: "ribbon.outline.ungroup",
          menuLabel: "ribbon.outline.ungroup.menu",
          icon: "gr-ungroup",
          menu: () => [
            { label: "ribbon.outline.rows", id: "data.ungroup", params: { by: "rows" } },
            { label: "ribbon.outline.columns", id: "data.ungroup", params: { by: "cols" } },
          ],
        },
        {
          rows: [
            [{ kind: "button", id: "data.showDetail", label: "ribbon.outline.show", icon: "gr-plus" }],
            [{ kind: "button", id: "data.hideDetail", label: "ribbon.outline.hide", icon: "gr-minus" }],
          ],
        },
        { kind: "button", id: "data.subtotal", dialog: "subtotal", label: "ribbon.data.subtotal", icon: "gr-subtotal" },
      ],
    },
  ],
};

// ── Revisione ───────────────────────────────────────────────────────────

export const REVIEW: RibbonTab = {
  id: "review",
  label: "ribbon.tab.review",
  groups: [
    {
      id: "comments",
      label: "ribbon.group.comments",
      icon: "gr-comment",
      columns: [
        { kind: "button", id: "review.newComment", dialog: "comment", label: "ribbon.review.new_comment", icon: "gr-comment-new" },
        { kind: "button", id: "review.deleteComment", label: "ribbon.review.delete", icon: "gr-comment-delete" },
        {
          rows: [
            [{ kind: "button", id: "review.previousComment", label: "ribbon.review.previous", icon: "gr-arrow-left" }],
            [{ kind: "button", id: "review.nextComment", label: "ribbon.review.next", icon: "gr-arrow-right" }],
          ],
        },
      ],
    },
    {
      id: "notes",
      label: "ribbon.group.notes",
      icon: "gr-note",
      columns: [
        {
          kind: "menu",
          label: "ribbon.review.notes",
          icon: "gr-note",
          items: () => [
            { label: "ribbon.review.notes.new", id: "review.newNote", dialog: "note" },
            { label: "ribbon.review.notes.show", id: "review.showNote", separator: true },
            { label: "ribbon.review.notes.convert", id: "review.convertToComments", separator: true },
          ],
        },
      ],
    },
    {
      id: "protect",
      label: "ribbon.group.protect",
      icon: "gr-lock",
      columns: [
        { kind: "button", id: "review.protectSheet", dialog: "protectSheet", label: "ribbon.review.protect_sheet", icon: "gr-lock" },
        { kind: "button", id: "review.unprotectSheet", dialog: "unprotectSheet", label: "ribbon.review.unprotect_sheet", icon: "gr-unlock" },
        {
          kind: "button",
          id: "review.protectWorkbook",
          label: "ribbon.review.protect_workbook",
          icon: "gr-lock",
          // Protetta, la stessa finestra la toglie, e chiede la password
          // soltanto se ce n'è una.
          dialog: (view) => (view.book?.protected === true ? "unprotectWorkbook" : "protectWorkbook"),
          pressed: (view) => view.book?.protected === true,
        },
      ],
    },
  ],
};

// ── Visualizza ──────────────────────────────────────────────────────────

/// Gli ingrandimenti del menu Zoom.
export const ZOOMS: readonly number[] = [200, 150, 125, 100, 90, 75, 50, 25];

export const VIEW: RibbonTab = {
  id: "view",
  label: "ribbon.tab.view",
  groups: [
    {
      id: "views",
      label: "ribbon.group.workbook_views",
      icon: "gr-view-normal",
      columns: [
        { kind: "button", id: "view.normal", label: "ribbon.view.normal", icon: "gr-view-normal", pressed: (v) => v.sheet.mode === "normal" },
        { kind: "button", id: "view.pageBreakPreview", label: "ribbon.view.break_preview", icon: "gr-breaks", pressed: (v) => v.sheet.mode === "page_break_preview" },
        { kind: "button", id: "view.pageLayout", label: "ribbon.view.page_layout", icon: "gr-page", pressed: (v) => v.sheet.mode === "page_layout" },
      ],
    },
    {
      id: "show",
      label: "ribbon.group.show",
      icon: "gr-gridlines",
      columns: [
        {
          rows: [
            [{ kind: "check", id: "view.gridlines", label: "ribbon.view.gridlines", checked: (v) => v.sheet.gridlines, params: toggle }],
            [{ kind: "check", id: "view.headings", label: "ribbon.view.headings", checked: (v) => v.sheet.headings, params: toggle }],
          ],
        },
      ],
    },
    {
      id: "zoom",
      label: "ribbon.group.zoom",
      icon: "gr-zoom",
      columns: [
        {
          kind: "menu",
          label: "ribbon.view.zoom",
          icon: "gr-zoom",
          items: (view) => [
            ...ZOOMS.map((percent): MenuEntry => ({
              label: { raw: `${percent}%` },
              id: "view.zoom",
              params: { percent },
              choice: "radio",
              checked: view.sheet.zoom === percent,
            })),
            { label: "ribbon.view.zoom_dialog", id: "view.zoom", dialog: "zoom", separator: true },
          ],
        },
        { kind: "button", id: "view.zoom100", label: "ribbon.view.zoom100", icon: "gr-zoom-100" },
        {
          kind: "button",
          id: "view.zoomToSelection",
          label: "ribbon.view.zoom_selection",
          icon: "gr-zoom-selection",
          params: (view) => ({ viewWidth: view.viewport.width, viewHeight: view.viewport.height }),
        },
      ],
    },
    {
      id: "window",
      label: "ribbon.group.window",
      icon: "gr-freeze",
      columns: [
        {
          kind: "menu",
          label: "ribbon.view.freeze",
          icon: "gr-freeze",
          items: (view) => {
            const frozen = view.sheet.frozen_rows > 0 || view.sheet.frozen_columns > 0;
            return [
              frozen
                ? { label: "ribbon.view.unfreeze", id: "view.unfreezePanes" }
                : { label: "ribbon.view.freeze_panes", id: "view.freezePanes" },
              { label: "ribbon.view.freeze_row", id: "view.freezeTopRow" },
              { label: "ribbon.view.freeze_column", id: "view.freezeFirstColumn" },
            ];
          },
        },
      ],
    },
  ],
};
