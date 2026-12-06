// Adattatore Fogli di calcolo (`xlsx`/`ods`) per la barra fluttuante `v71` (`PLAN.md` T16).
// Porting tipato di `fbAttachOffice('xlsx', ...)` (`PLAN-ui/src/fub-barre.js` 2169–2205, 4645–4714)
// con i due regimi pinned/unpinned rispetto alla barra della formula `.xl-fx` e riserva 38 px per `.xl-tabs`.

import { t } from "../../i18n/strings";
import type { Lifetime } from "../../ui/lifetime";
import { mountFloatingBar } from "../../kit/floating-bar/mount";
import {
  createOfficeDock,
  indexOfficeSpec,
  resolveOfficeControl,
  type OfficeBarControllerLike,
  type OfficeBarSpecLike,
  type OfficeSectionLike,
} from "../../kit/floating-bar/office-bridge";
import type {
  FloatingBarAdapter,
  FloatingBarController,
  FloatingBarDockStyleSpec,
  FloatingBarInsets,
  FloatingBarItem,
  FloatingBarModule,
  FloatingBarTabConfig,
} from "../../kit/floating-bar/types";

export interface XlsxTrayEngineLike {
  readonly servesCommands?: () => boolean;
  readonly readOnlyReason?: () => string | null;
}

export interface XlsxFloatingBarHost<S = Record<string, unknown>> {
  readonly el: HTMLElement;
  readonly body: HTMLElement;
  readonly formulaBarEl: HTMLElement | null;
  readonly sheetTabsEl: HTMLElement | null;
  readonly barObj: OfficeBarControllerLike;
  readonly spec: OfficeBarSpecLike<S>;
  readonly engine?: XlsxTrayEngineLike;
  readonly onLayoutRelayout: (insets: FloatingBarInsets) => void;
  readonly onAfterCommand?: () => void;
}

const XLSX_DEFAULTS: readonly string[] = [
  "undo",
  "redo",
  "sep",
  "b",
  "i",
  "ink",
  "fill",
  "bord",
  "sep",
  "cur",
  "pct",
  "sum",
  "sortf",
];

function makeBox(id: string, view: "tiles" | "rows") {
  return { id, w: "fit" as const, size: "auto" as const, view, order: null, extra: [] };
}

export function mapXlsxSectionToTab(sectionId: string): string {
  if (sectionId === "data") return "formulas";
  if (sectionId === "review" || sectionId === "view") return "insert";
  return sectionId;
}

export function computeXlsxUnpinnedFloatTop(
  el: HTMLElement,
  formulaBarEl: HTMLElement | null,
): number | null {
  if (!formulaBarEl || formulaBarEl.hidden) return null;
  const er = el.getBoundingClientRect();
  const fxr = formulaBarEl.getBoundingClientRect();
  if (fxr.height <= 0) return null;
  return Math.max(0, Math.round(fxr.bottom - er.top + 6));
}

export function mountXlsxFloatingBar<S = Record<string, unknown>>(
  host: XlsxFloatingBarHost<S>,
  lifetime: Lifetime,
): FloatingBarController {
  const dock = createOfficeDock(host.body);
  lifetime.add(() => dock.remove());

  const { cmdMap, cmdGroup } = indexOfficeSpec(host.spec);
  const curState = (): S => (host.spec.state ? host.spec.state() : ({} as S));

  const ctxSections = (): readonly OfficeSectionLike<S>[] => {
    const st = curState();
    return host.spec.sections.filter((s) => Boolean(s.ctx) && (!s.when || s.when(st)));
  };

  const formulaCategoryIds = (): readonly string[] => {
    const sec = host.spec.sections.find((s) => s.id === "formulas");
    if (!sec) return [];
    return sec.items
      .filter((c): c is Exclude<typeof c, "|"> => c !== "|" && c.id.startsWith("f-c"))
      .map((c) => c.id);
  };

  const syncFormulaFloatTop = (pinned: boolean) => {
    if (pinned) {
      host.el.style.removeProperty("--fb7-float-top");
      return;
    }
    const top = computeXlsxUnpinnedFloatTop(host.el, host.formulaBarEl);
    if (top !== null) {
      host.el.style.setProperty("--fb7-float-top", `${top}px`);
    } else {
      host.el.style.removeProperty("--fb7-float-top");
    }
  };

  const resolveItem = (id: string): FloatingBarItem | null => {
    const ctrl = cmdMap.get(id);
    if (!ctrl) return null;
    const engineOff =
      host.engine?.servesCommands && !host.engine.servesCommands()
        ? host.engine.readOnlyReason?.() ?? "Questo foglio è in sola lettura"
        : null;
    return resolveOfficeControl(ctrl, cmdGroup.get(id) ?? "act", curState(), {
      forceDisabledReason: engineOff,
      afterRun: () => host.onAfterCommand?.(),
    });
  };

  const modules = (): readonly FloatingBarModule[] => {
    const base: FloatingBarModule[] = [
      { id: "carattere", title: t("barra.xlsx.mod.carattere"), icon: "o-home", defaultView: "tiles", defaultItems: ["b", "i", "u", "ink", "fill", "bord"] },
      { id: "numero", title: t("barra.xlsx.mod.numero"), icon: "currency", defaultView: "rows", defaultItems: ["fmt", "cur", "pct", "dec+", "dec-", "s"] },
      { id: "allinea", title: t("barra.xlsx.mod.allinea"), icon: "al-left", defaultView: "rows", defaultItems: ["al-l", "al-c", "al-r", "va-t", "va-m", "va-b", "wrap"] },
      { id: "foglio", title: t("barra.xlsx.mod.foglio"), icon: "table", defaultView: "rows", defaultItems: ["sum", "sortf", "cond", "tstyle", "ins", "del", "cells", "clear", "paint", "undo", "redo"] },
      { id: "calcoli", title: t("barra.xlsx.mod.calcoli"), icon: "fx", defaultView: "tiles", defaultItems: ["f-fn", "f-sum", "f-show", "f-calc"] },
      { id: "dati", title: t("barra.xlsx.mod.dati"), icon: "o-data", defaultView: "rows", defaultItems: ["d-az", "d-za", "d-filter", "d-clear", "d-dup"] },
      { id: "funzioni", title: t("barra.xlsx.mod.funzioni"), icon: "fx", defaultView: "rows", defaultItems: formulaCategoryIds() },
      { id: "inserisci", title: t("barra.xlsx.mod.inserisci"), icon: "o-insert", defaultView: "tiles", defaultItems: ["i-table", "i-fn", "i-chk", "i-sym", "i-cm"] },
      { id: "vista", title: t("barra.xlsx.mod.vista"), icon: "eye", defaultView: "rows", defaultItems: ["v-freeze", "v-grid", "v-heads", "v-zsel"] },
      { id: "commenti", title: t("barra.xlsx.mod.commenti"), icon: "o-review", defaultView: "rows", defaultItems: ["r-new", "r-del", "r-prev", "r-next"] },
    ];
    for (const sec of ctxSections()) {
      const ids = sec.items.filter((c): c is Exclude<typeof c, "|"> => c !== "|").map((c) => c.id);
      base.push({ id: `ctx-${sec.id}`, title: sec.name, icon: sec.icon || "table", defaultView: "tiles", defaultItems: ids });
    }
    return base;
  };

  const defaultTabs = (): readonly FloatingBarTabConfig[] => [
    {
      id: "home",
      name: t("barra.xlsx.tab.home"),
      icon: "o-home",
      boxes: [makeBox("carattere", "tiles"), makeBox("numero", "rows"), makeBox("allinea", "rows"), makeBox("foglio", "rows")],
    },
    {
      id: "formulas",
      name: t("barra.xlsx.tab.formulas"),
      icon: "fx",
      boxes: [makeBox("calcoli", "tiles"), makeBox("dati", "rows"), makeBox("funzioni", "rows")],
    },
    {
      id: "insert",
      name: t("barra.xlsx.tab.insert"),
      icon: "o-insert",
      boxes: [makeBox("inserisci", "tiles"), makeBox("vista", "rows"), makeBox("commenti", "rows")],
    },
  ];

  const dockStyle = (): FloatingBarDockStyleSpec | null => {
    const inkCtrl = cmdMap.get("ink");
    const fillCtrl = cmdMap.get("fill");
    if (!inkCtrl && !fillCtrl) return null;
    const st = curState();
    const inkCol = inkCtrl?.color ? inkCtrl.color(st) ?? "currentColor" : "currentColor";
    const fillCol = fillCtrl?.color ? fillCtrl.color(st) ?? "transparent" : "transparent";
    return {
      swatchKind: "dual",
      html: `<span class="svb-dual-sw"><i class="svb-dual-fill"></i><i class="svb-dual-stroke"></i></span>`,
      vars: { "--fill": fillCol, "--stroke": inkCol },
      label: t("barra.dock.stile"),
      shortLabel: "Colore",
      run: (anchor) => {
        const target = fillCtrl ?? inkCtrl;
        if (target?.arrow) target.arrow(anchor);
        else target?.run?.(anchor);
      },
    };
  };

  let controllerRef: FloatingBarController | null = null;

  const adapter: FloatingBarAdapter = {
    key: "xlsx",
    favKey: "xlsx",
    el: host.el,
    bar: host.barObj.el,
    ribAfter: host.barObj.el,
    dock,
    stage: host.body,
    defaults: XLSX_DEFAULTS,
    keepFocus: true,
    bottomClearancePx: 38,
    custTabs: [
      ["all", t("barra.xlsx.cat.all")],
      ["fmt", t("barra.xlsx.cat.fmt")],
      ["act", t("barra.xlsx.cat.act")],
      ["hist", t("barra.xlsx.cat.hist")],
    ],
    active: () => !host.barObj.el.hasAttribute("data-quiet"),
    modules,
    defaultTabs,
    ctxTabs: () =>
      ctxSections().map((sec) => ({
        id: sec.id,
        name: sec.name,
        icon: sec.icon || "table",
        ctx: true,
        boxes: [makeBox(`ctx-${sec.id}`, "tiles")],
      })),
    resolve: (id) => resolveItem(id),
    catalog: () => {
      const seen = new Set<string>();
      const out: FloatingBarItem[] = [];
      for (const id of cmdMap.keys()) {
        if (seen.has(id)) continue;
        const item = resolveItem(id);
        if (item) {
          seen.add(id);
          out.push(item);
        }
      }
      return out;
    },
    dockStyle,
    extraExclusions: () => {
      const out: HTMLElement[] = [];
      if (host.sheetTabsEl && !host.sheetTabsEl.hidden) out.push(host.sheetTabsEl);
      return out;
    },
    onLayoutChange: (insets) => {
      syncFormulaFloatTop(Boolean(controllerRef?.state.pinned));
      host.onLayoutRelayout(insets);
    },
    onAfterRun: () => host.onAfterCommand?.(),
  };

  const ctrl = mountFloatingBar(adapter, { lifetime });
  controllerRef = ctrl;

  // Segue l'altezza viva della barra della formula `.xl-fx` quando unpinned.
  if (host.formulaBarEl && typeof ResizeObserver !== "undefined") {
    const ro = new ResizeObserver(() => syncFormulaFloatTop(ctrl.state.pinned));
    ro.observe(host.formulaBarEl);
    lifetime.add(() => ro.disconnect());
  }

  const origSync = host.barObj.sync;
  const origSay = host.barObj.say;
  const origSetSection = host.barObj.setSection;

  host.barObj.sync = () => {
    origSync();
    syncFormulaFloatTop(ctrl.state.pinned);
    ctrl.sync();
  };
  host.barObj.say = (html: string) => {
    origSay(html);
    ctrl.sync();
  };
  host.barObj.setSection = (id: string, animate?: boolean) => {
    origSetSection(id, animate);
    const mapped = mapXlsxSectionToTab(id);
    const hasTab = ctrl.state.tabs.some((tab) => tab.id === mapped) || ctxSections().some((s) => s.id === mapped);
    if (hasTab) {
      ctrl.state.lastTab = mapped;
      if (ctrl.state.pinned || ctrl.state.openTab !== null) {
        ctrl.openTab(mapped);
      }
    }
    ctrl.sync();
  };

  lifetime.add(() => {
    host.barObj.sync = origSync;
    host.barObj.say = origSay;
    host.barObj.setSection = origSetSection;
    host.el.style.removeProperty("--fb7-float-top");
  });

  syncFormulaFloatTop(ctrl.state.pinned);
  ctrl.sync();
  return ctrl;
}
