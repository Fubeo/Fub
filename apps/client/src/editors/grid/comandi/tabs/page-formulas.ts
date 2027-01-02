// Le schede Layout di pagina e Formule della barra dei fogli (`../tabs.ts`).

import type { RibbonKey } from "../strings";
import {
  FUNCTION_CATEGORIES,
  functionEntries,
  functionMenu,
  FUNCTIONS,
  type MenuEntry,
  MORE_CATEGORIES,
  PAPERS,
  RECENT,
  recentEntries,
  type RibbonTab,
  THEMES,
  toggle,
} from "./base";
import { autoSumMenu } from "./home";

// ── Layout di pagina ────────────────────────────────────────────────────

export const PAGE_LAYOUT: RibbonTab = {
  id: "page",
  label: "ribbon.tab.page",
  groups: [
    {
      id: "themes",
      label: "ribbon.group.themes",
      icon: "gr-theme",
      columns: [
        {
          kind: "menu",
          label: "ribbon.page.themes",
          icon: "gr-theme",
          items: () => THEMES.map(({ name, accents }) => ({ label: { raw: name }, id: "pageLayout.theme", params: { name }, swatches: accents })),
        },
      ],
    },
    {
      id: "setup",
      label: "ribbon.group.page_setup",
      icon: "gr-page",
      columns: [
        {
          kind: "menu",
          label: "ribbon.page.margins",
          icon: "gr-margins",
          items: () => [
            { label: "ribbon.page.margins.normal", id: "pageLayout.margins", params: { preset: "normal" } },
            { label: "ribbon.page.margins.wide", id: "pageLayout.margins", params: { preset: "wide" } },
            { label: "ribbon.page.margins.narrow", id: "pageLayout.margins", params: { preset: "narrow" } },
          ],
        },
        {
          kind: "menu",
          label: "ribbon.page.orientation",
          icon: "gr-page-orientation",
          items: () => [
            { label: "ribbon.page.orientation.portrait", id: "pageLayout.orientation", params: { orientation: "portrait" }, icon: "gr-page" },
            { label: "ribbon.page.orientation.landscape", id: "pageLayout.orientation", params: { orientation: "landscape" }, icon: "gr-page-landscape" },
          ],
        },
        {
          kind: "menu",
          label: "ribbon.page.size",
          icon: "gr-paper",
          items: () => PAPERS.map((paper) => ({ label: { raw: paper }, id: "pageLayout.size", params: { paper } })),
        },
        {
          kind: "menu",
          label: "ribbon.page.print_area",
          icon: "gr-print-area",
          items: () => [
            { label: "ribbon.page.print_area.set", id: "pageLayout.printArea" },
            { label: "ribbon.page.print_area.clear", id: "pageLayout.printArea", params: { clear: true } },
          ],
        },
        {
          kind: "menu",
          label: "ribbon.page.breaks",
          icon: "gr-breaks",
          items: () => [
            { label: "ribbon.page.breaks.insert", id: "pageLayout.breaks", params: { insert: true } },
            { label: "ribbon.page.breaks.remove", id: "pageLayout.breaks", params: { remove: true } },
            { label: "ribbon.page.breaks.reset", id: "pageLayout.breaks", params: { reset: true } },
          ],
        },
        {
          kind: "button",
          id: "pageLayout.pageSetup",
          dialog: "pageSetup",
          params: { page: "sheet" },
          label: "ribbon.page.print_titles",
          icon: "gr-print-titles",
        },
      ],
    },
    {
      id: "print",
      label: "ribbon.group.print",
      icon: "gr-print-preview",
      columns: [
        { kind: "button", id: "file.printPreview", dialog: "printPreview", label: "ribbon.page.preview", icon: "gr-print-preview" },
        { kind: "button", id: "file.exportPdf", shell: "exportPdf", label: "ribbon.page.export_pdf", icon: "gr-pdf" },
        { kind: "button", id: "pageLayout.pageSetup", dialog: "pageSetup", label: "ribbon.page.setup", icon: "gr-page-setup" },
      ],
    },
    {
      id: "options",
      label: "ribbon.group.sheet_options",
      icon: "gr-gridlines",
      columns: [
        {
          rows: [
            [{ kind: "check", id: "view.gridlines", label: "ribbon.page.gridlines.view", checked: (v) => v.sheet.gridlines, params: toggle }],
            [{ kind: "check", id: "pageLayout.printGridlines", label: "ribbon.page.gridlines.print", checked: (v) => v.sheet.print_gridlines, params: toggle }],
          ],
        },
        {
          rows: [
            [{ kind: "check", id: "view.headings", label: "ribbon.page.headings.view", checked: (v) => v.sheet.headings, params: toggle }],
            [{ kind: "check", id: "pageLayout.printHeadings", label: "ribbon.page.headings.print", checked: (v) => v.sheet.print_headings, params: toggle }],
          ],
        },
      ],
    },
  ],
};

// ── Formule ─────────────────────────────────────────────────────────────

export const FORMULAS: RibbonTab = {
  id: "formulas",
  label: "ribbon.tab.formulas",
  groups: [
    {
      id: "library",
      label: "ribbon.group.function_library",
      icon: "gr-function",
      columns: [
        { kind: "button", id: "formulas.insertFunction", dialog: "insertFunction", label: "ribbon.formulas.insert_function", glyph: "fx" },
        { kind: "split", id: "formulas.autoSum", label: "ribbon.autosum", menuLabel: "ribbon.autosum.menu", glyph: "Σ", menu: () => autoSumMenu() },
        { kind: "menu", label: "ribbon.formulas.recent", icon: "gr-recent", requires: [RECENT], later: true, items: (view) => recentEntries(view) },
        functionMenu("ribbon.formulas.financial", "gr-financial", FUNCTION_CATEGORIES.financial),
        functionMenu("ribbon.formulas.logical", "gr-logical", FUNCTION_CATEGORIES.logical),
        functionMenu("ribbon.formulas.text", "gr-text", FUNCTION_CATEGORIES.text),
        functionMenu("ribbon.formulas.date_time", "gr-date", FUNCTION_CATEGORIES.dateTime),
        functionMenu("ribbon.formulas.lookup", "gr-lookup", FUNCTION_CATEGORIES.lookup),
        functionMenu("ribbon.formulas.math", "gr-math", FUNCTION_CATEGORIES.mathTrig),
        {
          kind: "menu",
          label: "ribbon.formulas.more",
          icon: "gr-more",
          requires: [FUNCTIONS],
          items: (view) =>
            MORE_CATEGORIES.map(({ category, key }) => ({ label: key, requires: [FUNCTIONS], submenu: () => functionEntries(view, category) })),
        },
      ],
    },
    {
      id: "names",
      label: "ribbon.group.defined_names",
      icon: "gr-name",
      columns: [
        { kind: "button", id: "formulas.nameManager", dialog: "nameManager", label: "ribbon.formulas.name_manager", icon: "gr-name" },
        {
          rows: [
            [{ kind: "button", id: "formulas.defineName", dialog: "defineName", label: "ribbon.formulas.define_name", icon: "gr-name" }],
            [
              {
                kind: "menu",
                label: "ribbon.formulas.use_in_formula",
                icon: "gr-function",
                requires: ["formulas.useInFormula"],
                items: (view) => (view.book?.names ?? []).map((name) => ({ label: { raw: name }, write: name })),
              },
            ],
            [{ kind: "button", id: "formulas.createFromSelection", label: "ribbon.formulas.create_from_selection", icon: "gr-name" }],
          ],
        },
      ],
    },
    {
      id: "auditing",
      label: "ribbon.group.auditing",
      icon: "gr-precedents",
      columns: [
        {
          rows: [
            [{ kind: "button", id: "formulas.selectPrecedents", label: "ribbon.formulas.precedents", icon: "gr-precedents" }],
            [{ kind: "button", id: "formulas.selectDependents", label: "ribbon.formulas.dependents", icon: "gr-dependents" }],
            [{ kind: "button", id: "formulas.showFormulas", label: "ribbon.formulas.show", icon: "gr-show-formulas", pressed: (v) => v.sheet.formulas }],
          ],
        },
      ],
    },
    {
      id: "calculation",
      label: "ribbon.group.calculation",
      icon: "gr-calc",
      columns: [
        {
          kind: "menu",
          label: "ribbon.formulas.calc_options",
          icon: "gr-calc",
          items: (view) => {
            const mode = view.book?.calculation ?? "automatic";
            const option = (label: RibbonKey, value: string, current: string): MenuEntry => ({
              label,
              id: "formulas.calculationOptions",
              params: { mode: value },
              choice: "radio",
              checked: mode === current,
            });
            return [
              option("ribbon.formulas.calc.automatic", "automatic", "automatic"),
              option("ribbon.formulas.calc.except_tables", "automaticExceptTables", "automatic_except_tables"),
              option("ribbon.formulas.calc.manual", "manual", "manual"),
            ];
          },
        },
        {
          rows: [
            [{ kind: "button", id: "formulas.calculateNow", label: "ribbon.formulas.calc_now", icon: "gr-calc-now" }],
            [{ kind: "button", id: "formulas.calculateSheet", label: "ribbon.formulas.calc_sheet", icon: "gr-sheet" }],
          ],
        },
      ],
    },
  ],
};
