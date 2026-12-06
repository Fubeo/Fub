// Adattatore Documenti di testo (`docx`/`odt`/`rtf`) per la barra fluttuante `v71` (`PLAN.md` T15).
// Porting tipato di `fbAttachOffice('docx', ...)` (`PLAN-ui/src/fub-barre.js` 4494–4714).

import { t } from "../../i18n/strings";
import type { PenId } from "../../ink/pens";
import type { Lifetime } from "../../ui/lifetime";
import { mountFloatingBar } from "../../kit/floating-bar/mount";
import {
  createOfficeDock,
  indexOfficeSpec,
  officeIconHtml,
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

export type DocxInkToolId = "select" | "pen" | "hi" | "eraser" | "lasso";

export interface DocxInkBridge {
  readonly activeTool: () => DocxInkToolId | null;
  readonly activePen: () => PenId;
  readonly styleColor: (tool: "pen" | "hi") => string;
  readonly styleSize: (tool: "pen" | "hi") => number;
  setUnifiedDock(unified: boolean): void;
  selectTool(tool: DocxInkToolId | null): void;
  selectPen(pen: PenId): void;
  openStylePop(anchor: HTMLElement): void;
}

export interface DocxFloatingBarHost<S = Record<string, unknown>> {
  readonly el: HTMLElement;
  readonly body: HTMLElement;
  readonly scroll: HTMLElement;
  readonly barObj: OfficeBarControllerLike;
  readonly spec: OfficeBarSpecLike<S>;
  readonly isBroken: () => boolean;
  readonly isReadOnly: () => boolean;
  readonly mode: () => "pagina" | "scrittura" | "lettura";
  readonly inkHost: DocxInkBridge | null;
  readonly bandsEl: () => HTMLElement | null;
  readonly compact?: boolean;
  readonly onLayoutRelayout: (insets: FloatingBarInsets) => void;
  readonly onAfterCommand: () => void;
}

const DOCX_DEFAULTS: readonly string[] = [
  "undo",
  "redo",
  "sep",
  "b",
  "i",
  "u",
  "ink",
  "hl",
  "sep",
  "ul",
  "link",
  "cm",
];

const DOCX_INK_PENS: readonly Exclude<PenId, "highlighter">[] = [
  "ballpoint",
  "fountain",
  "marker",
  "pencil",
  "brush",
  "calligraphy",
];

const DOCX_PEN_META: Readonly<
  Record<Exclude<PenId, "highlighter">, { readonly icon: string; readonly name: string; readonly short: string }>
> = {
  ballpoint: { icon: "pen-biro", name: "Biro", short: "Biro" },
  fountain: { icon: "pen-stilo", name: "Stilografica", short: "Stilo" },
  marker: { icon: "pen-pennarello", name: "Pennarello", short: "Pennarello" },
  pencil: { icon: "pen-matita", name: "Matita", short: "Matita" },
  brush: { icon: "pen-pennello", name: "Pennello", short: "Pennello" },
  calligraphy: { icon: "pen-calli", name: "Calligrafica", short: "Calligr." },
};

const DOCX_INK_TOOLS: Readonly<
  Record<DocxInkToolId, { readonly icon: string; readonly label: string; readonly key: string }>
> = {
  select: { icon: "cursor", label: "Selezione", key: "V" },
  pen: { icon: "pen-biro", label: "Penna", key: "P" },
  hi: { icon: "highlighter", label: "Evidenzia", key: "M" },
  eraser: { icon: "eraser", label: "Gomma", key: "E" },
  lasso: { icon: "lasso", label: "Lazo", key: "L" },
};

function makeBox(id: string, view: "tiles" | "rows") {
  return { id, w: "fit" as const, size: "auto" as const, view, order: null, extra: [] };
}

export function mapDocxSectionToTab(sectionId: string): string {
  if (sectionId === "layout") return "insert";
  if (sectionId === "review") return "draw";
  return sectionId;
}

export function mountDocxFloatingBar<S = Record<string, unknown>>(
  host: DocxFloatingBarHost<S>,
  lifetime: Lifetime,
): FloatingBarController {
  const dock = createOfficeDock(host.body);
  lifetime.add(() => dock.remove());

  if (host.inkHost) {
    host.inkHost.setUnifiedDock(true);
    lifetime.add(() => host.inkHost?.setUnifiedDock(false));
  }

  const { cmdMap, cmdGroup } = indexOfficeSpec(host.spec);

  const curState = (): S => (host.spec.state ? host.spec.state() : ({} as S));

  const ctxSections = (): readonly OfficeSectionLike<S>[] => {
    const st = curState();
    return host.spec.sections.filter((s) => Boolean(s.ctx) && (!s.when || s.when(st)));
  };

  const resolveInkItem = (id: string): FloatingBarItem | null => {
    const ink = host.inkHost;
    const dead = host.isBroken() || host.isReadOnly() || host.mode() === "lettura";
    const why = host.isBroken()
      ? "il documento non è modificabile"
      : host.isReadOnly()
        ? "il file si legge soltanto"
        : "";
    const sub = id.slice(4);

    if (sub === "style") {
      const tool = ink?.activeTool() ?? null;
      const styled = tool === "pen" || tool === "hi";
      const col = styled && ink ? ink.styleColor(tool) : "";
      const sz = styled && ink ? Math.max(4, Math.min(13, Math.round(ink.styleSize(tool) * 2 + 4))) : 8;
      return {
        id,
        group: "tool",
        label: "Colore e tratto",
        short: "Tratto",
        fullLabel: "Penna, colore e spessore",
        customHtml: `<i class="pdk-dot"${tool === "hi" ? ' data-hi="1"' : ""}></i>`,
        cssVars: styled ? { "--c": col, "--s": `${sz}px` } : undefined,
        icon: officeIconHtml("drop"),
        on: false,
        disabled: dead || !styled,
        disabledReason: !styled ? t("barra.docx.ink.need_pen") : why || undefined,
        isAction: true,
        opensPop: true,
        run: (anchor) => {
          if (!dead && styled) ink?.openStylePop(anchor);
        },
      };
    }

    if (sub.startsWith("pk:")) {
      const pk = sub.slice(3) as Exclude<PenId, "highlighter">;
      const meta = DOCX_PEN_META[pk];
      if (!meta) return null;
      const short = pk === "fountain" ? t("barra.docx.ink.stilo") : pk === "calligraphy" ? t("barra.docx.ink.calli") : meta.short;
      return {
        id,
        group: "tool",
        label: short,
        short,
        fullLabel: t("barra.docx.ink.pen_named", { name: meta.name }),
        icon: officeIconHtml(meta.icon),
        on: ink?.activeTool() === "pen" && ink.activePen() === pk,
        disabled: dead,
        disabledReason: why || undefined,
        isAction: true,
        run: () => {
          if (dead || !ink) return;
          ink.selectPen(pk);
          ink.selectTool("pen");
          host.onAfterCommand();
        },
      };
    }

    if (!(sub in DOCX_INK_TOOLS)) return null;
    const toolId = sub as DocxInkToolId;
    const meta = DOCX_INK_TOOLS[toolId];
    const activeNow = (ink?.activeTool() ?? "select") === toolId;
    const hasTrace = toolId === "pen" || toolId === "hi";
    const label =
      toolId === "eraser"
        ? t("barra.docx.ink.eraser")
        : toolId === "hi"
          ? t("barra.docx.ink.hi")
          : meta.label;
    return {
      id,
      group: "tool",
      label,
      short: label,
      fullLabel: label,
      key: meta.key,
      icon: officeIconHtml(meta.icon),
      on: activeNow,
      disabled: dead,
      disabledReason: why || undefined,
      isAction: false,
      opensPop: activeNow && hasTrace && !dead,
      run: (anchor) => {
        if (dead || !ink) return;
        if (ink.activeTool() === toolId && hasTrace) {
          ink.openStylePop(anchor);
          return;
        }
        ink.selectTool(toolId);
        host.onAfterCommand();
      },
    };
  };

  const resolveItem = (id: string): FloatingBarItem | null => {
    if (id.startsWith("dxk:")) return resolveInkItem(id);
    const ctrl = cmdMap.get(id);
    if (!ctrl) return null;
    return resolveOfficeControl(ctrl, cmdGroup.get(id) ?? "act", curState(), {
      beforeRun: (cid) => {
        if (host.inkHost?.activeTool() && !cid.startsWith("k-")) {
          host.inkHost.selectTool(null);
        }
      },
      afterRun: () => host.onAfterCommand(),
    });
  };

  const modules = (): readonly FloatingBarModule[] => {
    const base: FloatingBarModule[] = [
      { id: "carattere", title: t("barra.docx.mod.carattere"), icon: "o-home", defaultView: "tiles", defaultItems: ["b", "i", "u", "ink", "hl", "style"] },
      { id: "testo", title: t("barra.docx.mod.testo"), icon: "text", defaultView: "rows", defaultItems: ["font", "size", "s", "sub", "sup", "clear"] },
      { id: "paragrafo", title: t("barra.docx.mod.paragrafo"), icon: "al-left", defaultView: "rows", defaultItems: ["ul", "ol", "al-l", "al-c", "al-r", "al-j", "ind-", "ind+", "ls"] },
      { id: "cronologia", title: t("barra.docx.mod.cronologia"), icon: "undo", defaultView: "rows", defaultItems: ["undo", "redo"] },
      { id: "inserisci", title: t("barra.docx.mod.inserisci"), icon: "o-insert", defaultView: "tiles", defaultItems: ["table", "img", "draw", "shape", "link"] },
      { id: "blocchi", title: t("barra.docx.mod.blocchi"), icon: "box", defaultView: "rows", defaultItems: ["box", "eq", "fn", "en", "pb", "toc", "pfield"] },
      { id: "pagina", title: t("barra.docx.mod.pagina"), icon: "o-layout", defaultView: "rows", defaultItems: ["marg", "orient", "paper", "head", "foot", "pnum"] },
      { id: "inchiostro", title: t("barra.docx.mod.inchiostro"), icon: "nib", defaultView: "tiles", defaultItems: ["dxk:select", "dxk:pen", "dxk:hi", "dxk:eraser", "dxk:lasso"] },
      { id: "penne", title: t("barra.docx.mod.penne"), icon: "pen-biro", defaultView: "rows", defaultItems: ["dxk:pk:ballpoint", "dxk:pk:fountain", "dxk:pk:marker", "dxk:pk:pencil", "dxk:pk:brush", "dxk:style"] },
      { id: "revisioni", title: t("barra.docx.mod.revisioni"), icon: "o-review", defaultView: "rows", defaultItems: ["track", "rv-a", "rv-r", "cm", "rv-p", "rv-n", "rv-all"] },
      { id: "segni", title: t("barra.docx.mod.segni"), icon: "replay", defaultView: "rows", defaultItems: ["k-play", "k-shape", "k-auto", "k-hide"] },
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
      name: t("barra.docx.tab.home"),
      icon: "o-home",
      boxes: [makeBox("carattere", "tiles"), makeBox("testo", "rows"), makeBox("paragrafo", "rows"), makeBox("cronologia", "rows")],
    },
    {
      id: "insert",
      name: t("barra.docx.tab.insert"),
      icon: "o-insert",
      boxes: [makeBox("inserisci", "tiles"), makeBox("blocchi", "rows"), makeBox("pagina", "rows")],
    },
    {
      id: "draw",
      name: t("barra.docx.tab.draw"),
      icon: "nib",
      boxes: [makeBox("inchiostro", "tiles"), makeBox("penne", "rows"), makeBox("revisioni", "rows"), makeBox("segni", "rows")],
    },
  ];

  const dockStyle = (): FloatingBarDockStyleSpec | null => {
    const ink = host.inkHost;
    const tool = ink?.activeTool() ?? null;
    if (ink && (tool === "pen" || tool === "hi")) {
      const col = ink.styleColor(tool);
      const sz = Math.max(4, Math.min(13, Math.round(ink.styleSize(tool) * 2 + 4)));
      return {
        swatchKind: "dot",
        html: `<i class="pdk-dot"${tool === "hi" ? ' data-hi="1"' : ""}></i>`,
        vars: { "--c": col, "--s": `${sz}px` },
        label: t("barra.dock.stile"),
        shortLabel: "Tratto",
        run: (anchor) => ink.openStylePop(anchor),
      };
    }
    const inkCtrl = cmdMap.get("ink");
    if (!inkCtrl) return null;
    const col = inkCtrl.color ? inkCtrl.color(curState()) ?? "currentColor" : "currentColor";
    return {
      swatchKind: "swatch",
      html: `<i class="pdk-dot"></i>`,
      vars: { "--c": col, "--s": "10px" },
      label: t("barra.dock.stile"),
      shortLabel: "Colore",
      run: (anchor) => {
        if (inkCtrl.arrow) inkCtrl.arrow(anchor);
        else inkCtrl.run?.(anchor);
      },
    };
  };

  let controllerRef: FloatingBarController | null = null;

  const adapter: FloatingBarAdapter = {
    key: "docx",
    favKey: "docx",
    el: host.el,
    bar: host.barObj.el,
    ribAfter: host.barObj.el,
    dock,
    stage: host.body,
    defaults: DOCX_DEFAULTS,
    keepFocus: true,
    custTabs: [
      ["all", t("barra.docx.cat.all")],
      ["fmt", t("barra.docx.cat.fmt")],
      ["tool", t("barra.docx.cat.tool")],
      ["act", t("barra.docx.cat.act")],
      ["hist", t("barra.docx.cat.hist")],
    ],
    active: () =>
      !host.compact &&
      !host.isBroken() &&
      host.mode() !== "lettura" &&
      !host.barObj.el.hasAttribute("data-quiet"),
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
      const add = (id: string) => {
        if (seen.has(id)) return;
        const item = resolveItem(id);
        if (item) {
          seen.add(id);
          out.push(item);
        }
      };
      for (const id of cmdMap.keys()) add(id);
      for (const id of ["dxk:select", "dxk:pen", "dxk:hi", "dxk:eraser", "dxk:lasso", "dxk:style"]) add(id);
      for (const pk of DOCX_INK_PENS) add(`dxk:pk:${pk}`);
      return out;
    },
    dockStyle,
    extraExclusions: () => {
      const bands = host.bandsEl();
      return bands && !bands.hidden ? [bands] : [];
    },
    onLayoutChange: (insets) => {
      const st = controllerRef?.state;
      const safeTop = st?.pinned ? (st.ribLabels ? 102 : 84) : 16;
      host.scroll.style.setProperty("--dx-scroll-pad-top", `${safeTop}px`);
      host.onLayoutRelayout(insets);
    },
    onAfterRun: () => host.onAfterCommand(),
  };

  const ctrl = mountFloatingBar(adapter, { lifetime });
  controllerRef = ctrl;

  // Avvolgimento pulito di barObj.sync, barObj.say, barObj.setSection con ripristino al teardown.
  const origSync = host.barObj.sync;
  const origSay = host.barObj.say;
  const origSetSection = host.barObj.setSection;

  host.barObj.sync = () => {
    origSync();
    ctrl.sync();
  };
  host.barObj.say = (html: string) => {
    origSay(html);
    ctrl.sync();
  };
  host.barObj.setSection = (id: string, animate?: boolean) => {
    origSetSection(id, animate);
    const mapped = mapDocxSectionToTab(id);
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
  });

  ctrl.sync();
  return ctrl;
}
