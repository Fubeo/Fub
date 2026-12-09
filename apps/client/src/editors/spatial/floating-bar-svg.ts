// Adattatore SVG (Disegno Completo e Semplice) per la barra fluttuante `v71` (`PLAN.md` T14).
// Porting fedele di `fbAttachSvg` (`PLAN-ui/src/fub-barre.js` 4342–4476) e
// `SVB_FULL_TO_SIMPLE` / `SVB_SIMPLE_TO_FULL` (`PLAN-ui/src/svg-barra.js` 6–65).

import { t } from "../../i18n/strings";
import type { Lifetime } from "../../ui/lifetime";
import { floatingBarIcon } from "../../kit/floating-bar/icons";
import { mountFloatingBar, type MountedFloatingBar } from "../../kit/floating-bar/mount";
import type {
  FloatingBarAdapter,
  FloatingBarController,
  FloatingBarInsets,
  FloatingBarItem,
  FloatingBarModule,
  FloatingBarTabConfig,
} from "../../kit/floating-bar/types";

export interface SvgToolResolution {
  readonly on: boolean;
  readonly disabled: boolean;
  readonly reason?: string;
  readonly label?: string;
  /** Il nome lungo, dove il simulatore ne ha uno (`fullLabel`); senza, `label`. */
  readonly fullLabel?: string;
  readonly key?: string;
  readonly icon?: string;
  readonly run: (anchor: HTMLElement) => void;
}

export interface SvgStylePreview {
  readonly fill: string;
  readonly stroke: string;
  readonly hasFill: boolean;
  readonly hasStroke: boolean;
  readonly openPicker: (anchor: HTMLElement) => void;
}

export interface SvgFloatingBarHost {
  readonly el: HTMLElement;
  readonly bar: HTMLElement;
  readonly dock: HTMLElement;
  readonly stage: HTMLElement;
  readonly isFull: () => boolean;
  readonly isActive: () => boolean;
  readonly isReadOnly: () => boolean;
  readonly resolveToolOrCommand: (id: string) => SvgToolResolution | null;
  readonly stylePreview: () => SvgStylePreview;
  readonly onSearch?: (anchor: HTMLElement) => void;
  readonly onMenu?: (anchor: HTMLElement) => void;
  readonly exclusions: () => readonly HTMLElement[];
  readonly onInsetsChange: (insets: FloatingBarInsets) => void;
  readonly subscribe?: (listener: () => void) => () => void;
}

export const SVB_DEFAULTS: readonly string[] = [
  "act:undo",
  "act:redo",
  "sep",
  "tool:selection",
  "tool:pen",
  "tool:rectangle",
  "tool:eraser",
  "tool:type",
  "sep",
  "tog:grid",
];

export const SVB_FULL_TO_SIMPLE: Readonly<Record<string, string>> = {
  selection: "select",
  groupSelection: "select",
  hand: "hand",
  rectangle: "rect",
  roundedRectangle: "rrect",
  ellipse: "ellipse",
  polygon: "poly",
  star: "star",
  lineSegment: "line",
  pen: "pen",
  pencil: "pen",
  ink: "pen",
  paintbrush: "pen",
  blobBrush: "mark",
  eraser: "eraser",
  type: "text",
  eyedropper: "drop",
};

export const SVB_SIMPLE_TO_FULL: Readonly<Record<string, string>> = {
  select: "selection",
  hand: "hand",
  rect: "rectangle",
  rrect: "roundedRectangle",
  ellipse: "ellipse",
  poly: "polygon",
  star: "star",
  line: "lineSegment",
  pen: "pen",
  mark: "blobBrush",
  eraser: "eraser",
  text: "type",
  drop: "eyedropper",
};

/// Normalizza gli id degli strumenti SVG verso la forma canonica del Completo così
/// `favKey: "svg"` mantiene intatti i preferiti nel cambio Completo <-> Semplice.
export function svbNormId(id: string): string {
  if (!id || !id.startsWith("tool:")) return id;
  const raw = id.slice(5);
  const mapped = SVB_SIMPLE_TO_FULL[raw];
  return mapped ? `tool:${mapped}` : id;
}

/// Traduce un id `tool:*` nello spazio corrente (`full` o `simple`).
export function svbResolveIdForSpace(id: string, full: boolean): string {
  if (!id.startsWith("tool:")) return id;
  const raw = id.slice(5);
  if (full) {
    return SVB_SIMPLE_TO_FULL[raw] ? `tool:${SVB_SIMPLE_TO_FULL[raw]}` : id;
  }
  return SVB_FULL_TO_SIMPLE[raw] ? `tool:${SVB_FULL_TO_SIMPLE[raw]}` : id;
}

const SVG_SHORT_KEY: Readonly<Record<string, string>> = {
  "tool:selection": "barra.svg.short.selection",
  "tool:directSelection": "barra.svg.short.directSelection",
  "tool:groupSelection": "barra.svg.short.groupSelection",
  "tool:lasso": "barra.svg.short.lasso",
  "tool:magicWand": "barra.svg.short.magicWand",
  "tool:pen": "barra.svg.short.pen",
  "tool:smart_pen": "barra.svg.short.smart_pen",
  "tool:curvature": "barra.svg.short.curvature",
  "tool:pencil": "barra.svg.short.pencil",
  "tool:paintbrush": "barra.svg.short.paintbrush",
  "tool:smooth": "barra.svg.short.smooth",
  "tool:join": "barra.svg.short.join",
  "tool:shared_edge": "barra.svg.short.shared_edge",
  "tool:rectangle": "barra.svg.short.rectangle",
  "tool:roundedRectangle": "barra.svg.short.roundedRectangle",
  "tool:ellipse": "barra.svg.short.ellipse",
  "tool:polygon": "barra.svg.short.polygon",
  "tool:star": "barra.svg.short.star",
  "tool:lineSegment": "barra.svg.short.lineSegment",
  "tool:arc": "barra.svg.short.arc",
  "tool:spiral": "barra.svg.short.spiral",
  "tool:rectangularGrid": "barra.svg.short.rectangularGrid",
  "tool:polarGrid": "barra.svg.short.polarGrid",
  "tool:parametric_shape": "barra.svg.short.parametric_shape",
  "tool:shaper": "barra.svg.short.shaper",
  "tool:flare": "barra.svg.short.flare",
  "tool:eraser": "barra.svg.short.eraser",
  "tool:pathEraser": "barra.svg.short.pathEraser",
  "tool:scissors": "barra.svg.short.scissors",
  "tool:knife": "barra.svg.short.knife",
  "tool:lineCut": "barra.svg.short.lineCut",
  "tool:anchor_eraser": "barra.svg.short.anchor_eraser",
  "tool:rectCut": "barra.svg.short.rectCut",
  "tool:mirrorCut": "barra.svg.short.mirrorCut",
  "tool:rotate": "barra.svg.short.rotate",
  "tool:reflect": "barra.svg.short.reflect",
  "tool:scale": "barra.svg.short.scale",
  "tool:freeTransform": "barra.svg.short.freeTransform",
  "tool:shear": "barra.svg.short.shear",
  "tool:reshape": "barra.svg.short.reshape",
  "tool:puppetWarp": "barra.svg.short.puppetWarp",
  "tool:width": "barra.svg.short.width",
  "tool:shapeBuilder": "barra.svg.short.shapeBuilder",
  "tool:livePaintBucket": "barra.svg.short.livePaintBucket",
  "tool:livePaintSelection": "barra.svg.short.livePaintSelection",
  "tool:blend": "barra.svg.short.blend",
  "tool:type": "barra.svg.short.type",
  "tool:areaType": "barra.svg.short.areaType",
  "tool:typeOnPath": "barra.svg.short.typeOnPath",
  "tool:touchType": "barra.svg.short.touchType",
  "tool:verticalType": "barra.svg.short.verticalType",
  "tool:verticalAreaType": "barra.svg.short.verticalAreaType",
  "tool:verticalTypeOnPath": "barra.svg.short.verticalTypeOnPath",
  "tool:hand": "barra.svg.short.hand",
  "tool:zoom": "barra.svg.short.zoom",
  "tool:gradient": "barra.svg.short.gradient",
  "tool:eyedropper": "barra.svg.short.eyedropper",
  "tool:mesh": "barra.svg.short.mesh",
  "tool:measure": "barra.svg.short.measure",
  "tool:rotateView": "barra.svg.short.rotateView",
  "tool:printTiling": "barra.svg.short.printTiling",
  "cmd:select.all": "barra.svg.short.select_all",
  "cmd:select.inverse": "barra.svg.short.select_inverse",
  "cmd:select.same.appearance": "barra.svg.short.select_same",
  "cmd:object.arrange.bringToFront": "barra.svg.short.front",
  "cmd:object.arrange.sendToBack": "barra.svg.short.back",
  "cmd:align.horizontalCenter": "barra.svg.short.center_h",
  "cmd:align.verticalCenter": "barra.svg.short.center_v",
  "tool:select": "barra.svg.short.selection",
  "tool:rect": "barra.svg.short.rectangle",
  "tool:rrect": "barra.svg.short.roundedRectangle",
  "tool:poly": "barra.svg.short.polygon",
  "tool:line": "barra.svg.short.lineSegment",
  "tool:arrow": "barra.svg.short.arrow",
  "tool:mark": "barra.svg.short.mark",
  "tool:text": "barra.svg.short.type",
  "tool:drop": "barra.svg.short.eyedropper",
};

/// I quadratini di riempimento e contorno (`svg-barra.js:100-111` e `fub-barre.js:4436-4446` del
/// simulatore): coppia nel Completo, pallino nel Semplice; i colori arrivano da `--c1`/`--c2`.
function fsInner(p: { hasStroke: boolean; hasFill: boolean }, full: boolean): string {
  if (!full) return '<i class="svb-fs-dot"></i>';
  return `<i class="svz-fs-f"${p.hasFill ? "" : ' data-none=""'}></i><i class="svz-fs-s"${p.hasStroke ? "" : ' data-none=""'}></i>`;
}

function fsVars(p: { stroke: string; fill: string; hasStroke: boolean; hasFill: boolean }): Record<string, string> {
  return { "--c1": p.hasFill ? p.fill : "transparent", "--c2": p.hasStroke ? p.stroke : "transparent" };
}

function iconHtml(name: string, size?: number): string {
  return floatingBarIcon(name, size);
}

function escapeAttr(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
}

function makeBox(id: string, view: "tiles" | "rows") {
  return { id, w: "fit" as const, size: "auto" as const, view, order: null, extra: [] };
}

export function svgModulesFull(): readonly FloatingBarModule[] {
  return [
    { id: "select", title: t("barra.svg.mod.select"), shortTitle: t("barra.svg.mod.select.short"), icon: "cursor", defaultView: "tiles", defaultItems: ["tool:selection", "tool:directSelection", "tool:groupSelection", "tool:lasso", "tool:magicWand"] },
    { id: "draw", title: t("barra.svg.mod.draw"), shortTitle: t("barra.svg.mod.draw.short"), icon: "nib", defaultView: "tiles", defaultItems: ["tool:pen", "tool:smart_pen", "tool:curvature", "tool:pencil", "tool:paintbrush"] },
    { id: "path-pts", title: t("barra.svg.mod.path_pts"), shortTitle: t("barra.svg.mod.path_pts.short"), icon: "pencil", defaultView: "rows", defaultItems: ["tool:addAnchor", "tool:deleteAnchor", "tool:anchorPoint", "tool:corner_tool", "tool:slide_anchor", "tool:extend_path", "tool:ink", "tool:blobBrush", "tool:smooth", "tool:join", "tool:shared_edge"] },
    { id: "select-act", title: t("barra.svg.mod.select_act"), shortTitle: t("barra.svg.mod.select_act.short"), icon: "bolt", defaultView: "rows", defaultItems: ["act:undo", "act:redo", "cmd:select.all", "cmd:select.inverse", "cmd:select.same.appearance", "cmd:edit.duplicate", "cmd:edit.clear", "cmd:object.unlockAll"] },
    { id: "shapes", title: t("barra.svg.mod.shapes"), shortTitle: t("barra.svg.mod.shapes.short"), icon: "shapes", defaultView: "tiles", defaultItems: ["tool:rectangle", "tool:roundedRectangle", "tool:ellipse", "tool:polygon", "tool:star", "tool:lineSegment"] },
    { id: "shapes-ext", title: t("barra.svg.mod.shapes_ext"), shortTitle: t("barra.svg.mod.shapes_ext.short"), icon: "wave", defaultView: "rows", defaultItems: ["tool:arc", "tool:spiral", "tool:rectangularGrid", "tool:polarGrid", "tool:parametric_shape", "tool:shaper", "tool:flare"] },
    { id: "cut", title: t("barra.svg.mod.cut"), shortTitle: t("barra.svg.mod.cut.short"), icon: "eraser", defaultView: "rows", defaultItems: ["tool:eraser", "tool:pathEraser", "tool:scissors", "tool:knife", "tool:lineCut", "tool:anchor_eraser", "tool:rectCut", "tool:mirrorCut"] },
    { id: "xform", title: t("barra.svg.mod.xform"), shortTitle: t("barra.svg.mod.xform.short"), icon: "svx-rot", defaultView: "tiles", defaultItems: ["tool:rotate", "tool:reflect", "tool:scale", "tool:freeTransform"] },
    { id: "arrange", title: t("barra.svg.mod.arrange"), shortTitle: t("barra.svg.mod.arrange.short"), icon: "layers", defaultView: "rows", defaultItems: ["cmd:object.group", "cmd:object.ungroup", "cmd:object.arrange.bringToFront", "cmd:object.arrange.sendToBack", "cmd:align.horizontalCenter", "cmd:align.verticalCenter", "cmd:object.lock", "cmd:object.hide", "cmd:object.rotate"] },
    { id: "deform", title: t("barra.svg.mod.deform"), shortTitle: t("barra.svg.mod.deform.short"), icon: "bolt", defaultView: "rows", defaultItems: ["tool:shear", "tool:reshape", "tool:puppetWarp", "tool:width", "tool:warp", "tool:twirl", "tool:pucker", "tool:bloat", "tool:scallop", "tool:crystallize", "tool:wrinkle", "tool:shapeBuilder", "tool:livePaintBucket", "tool:livePaintSelection", "tool:blend"] },
    { id: "type", title: t("barra.svg.mod.type"), shortTitle: t("barra.svg.mod.type.short"), icon: "text", defaultView: "tiles", defaultItems: ["tool:type", "tool:areaType", "tool:typeOnPath", "tool:touchType"] },
    { id: "type-v", title: t("barra.svg.mod.type_v"), shortTitle: t("barra.svg.mod.type_v.short"), icon: "text", defaultView: "rows", defaultItems: ["tool:verticalType", "tool:verticalAreaType", "tool:verticalTypeOnPath"] },
    { id: "view", title: t("barra.svg.mod.view"), shortTitle: t("barra.svg.mod.view.short"), icon: "hand", defaultView: "tiles", defaultItems: ["tool:hand", "tool:zoom", "tool:gradient", "tool:eyedropper", "act:fs"] },
    { id: "aids", title: t("barra.svg.mod.aids"), shortTitle: t("barra.svg.mod.aids.short"), icon: "gridlines", defaultView: "rows", defaultItems: ["tog:grid", "tog:snap", "tog:guides", "tog:outline", "tool:mesh", "tool:measure", "tool:rotateView", "tool:printTiling"] },
  ];
}

export function svgModulesSimple(): readonly FloatingBarModule[] {
  return [
    { id: "s-select", title: t("barra.svg.mod.s_select"), shortTitle: t("barra.svg.mod.s_select.short"), icon: "cursor", defaultView: "tiles", defaultItems: ["tool:select", "tool:hand"] },
    { id: "s-shapes", title: t("barra.svg.mod.s_shapes"), shortTitle: t("barra.svg.mod.s_shapes.short"), icon: "shapes", defaultView: "tiles", defaultItems: ["tool:rect", "tool:rrect", "tool:ellipse", "tool:poly", "tool:star"] },
    { id: "s-draw", title: t("barra.svg.mod.s_draw"), shortTitle: t("barra.svg.mod.s_draw.short"), icon: "nib", defaultView: "rows", defaultItems: ["tool:line", "tool:arrow", "tool:pen", "tool:mark", "tool:eraser"] },
    { id: "s-type", title: t("barra.svg.mod.s_type"), shortTitle: t("barra.svg.mod.s_type.short"), icon: "text", defaultView: "tiles", defaultItems: ["tool:text", "tool:drop", "act:fs"] },
    { id: "s-act", title: t("barra.svg.mod.s_act"), shortTitle: t("barra.svg.mod.s_act.short"), icon: "gridlines", defaultView: "rows", defaultItems: ["act:undo", "act:redo", "cmd:select.all", "cmd:edit.duplicate", "cmd:edit.clear", "tog:grid", "tog:guides"] },
  ];
}

function groupForItem(id: string): string {
  if (id.startsWith("tool:")) return "tool";
  if (id.startsWith("tog:")) return "view";
  if (id === "act:undo" || id === "act:redo") return "hist";
  return "act";
}

function shortLabelFor(id: string, fallback: string): string {
  const key = SVG_SHORT_KEY[id];
  return key ? t(key as Parameters<typeof t>[0]) : fallback;
}

export function mountSvgFloatingBar(
  host: SvgFloatingBarHost,
  lifetime: Lifetime,
): FloatingBarController {
  const { el, bar, dock, stage, isFull, isActive, isReadOnly, resolveToolOrCommand, stylePreview, exclusions, onInsetsChange } = host;

  const resolveItem = (rawId: string): FloatingBarItem | null => {
    const id = svbResolveIdForSpace(rawId, isFull());
    if (id === "act:fs") {
      const preview = stylePreview();
      return {
        id,
        group: "act",
        label: t("barra.svg.style.label"),
        short: t("barra.svg.style.short"),
        fullLabel: t("barra.svg.style.label"),
        icon: iconHtml("drop"),
        isFs: true,
        fsHtml: fsInner(preview, isFull()),
        cssVars: fsVars(preview),
        disabled: isReadOnly(),
        isAction: true,
        opensPop: true,
        run: (anchor) => preview.openPicker(anchor),
      };
    }

    const res = resolveToolOrCommand(id);
    if (!res) return null;
    const baseLabel = res.label ?? id.replace(/^(tool|cmd|act|tog):/, "");
    return {
      id,
      group: groupForItem(id),
      label: baseLabel,
      short: shortLabelFor(id, baseLabel),
      fullLabel: res.fullLabel ?? baseLabel,
      key: res.key ?? "",
      icon: iconHtml(res.icon ?? "shapes"),
      on: res.on,
      disabled: res.disabled || (isReadOnly() && groupForItem(id) !== "view"),
      disabledReason: res.reason,
      isAction: !id.startsWith("tool:"),
      run: res.run,
    };
  };

  const modules = () => (isFull() ? svgModulesFull() : svgModulesSimple());

  const defaultTabs = (): readonly FloatingBarTabConfig[] =>
    isFull()
      ? [
          { id: "draw", name: t("barra.svg.tab.draw"), icon: "nib", boxes: [makeBox("select", "tiles"), makeBox("draw", "tiles"), makeBox("path-pts", "rows"), makeBox("select-act", "rows")] },
          { id: "shapes", name: t("barra.svg.tab.shapes"), icon: "shapes", boxes: [makeBox("shapes", "tiles"), makeBox("shapes-ext", "rows"), makeBox("cut", "rows")] },
          { id: "xform", name: t("barra.svg.tab.xform"), icon: "svx-rot", boxes: [makeBox("xform", "tiles"), makeBox("arrange", "rows"), makeBox("deform", "rows")] },
          { id: "typeview", name: t("barra.svg.tab.typeview"), icon: "text", boxes: [makeBox("type", "tiles"), makeBox("view", "tiles"), makeBox("aids", "rows"), makeBox("type-v", "rows")] },
        ]
      : [
          { id: "s-draw", name: t("barra.svg.tab.s_draw"), icon: "shapes", boxes: [makeBox("s-select", "tiles"), makeBox("s-shapes", "tiles"), makeBox("s-draw", "rows")] },
          { id: "s-more", name: t("barra.svg.tab.s_more"), icon: "text", boxes: [makeBox("s-type", "tiles"), makeBox("s-act", "rows")] },
        ];

  const adapter: FloatingBarAdapter = {
    key: isFull() ? "svg-full" : "svg-simple",
    favKey: "svg",
    groupKey: "svg",
    el,
    bar,
    ribAfter: bar,
    dock,
    stage,
    popHost: el,
    defaults: SVB_DEFAULTS,
    bottomClearancePx: 36,
    normId: svbNormId,
    custTabs: [
      ["all", t("barra.svg.cat.all")],
      ["tool", t("barra.svg.cat.tool")],
      ["act", t("barra.svg.cat.act")],
      ["view", t("barra.svg.cat.view")],
      ["hist", t("barra.svg.cat.hist")],
    ],
    active: () => isActive(),
    modules,
    defaultTabs,
    resolve: (id) => resolveItem(id),
    catalog: () => {
      const seen = new Set<string>();
      const out: FloatingBarItem[] = [];
      for (const mod of modules()) {
        for (const itemId of mod.defaultItems) {
          const canon = svbResolveIdForSpace(itemId, isFull());
          if (seen.has(canon)) continue;
          seen.add(canon);
          const item = resolveItem(canon);
          if (item) out.push(item);
        }
      }
      return out;
    },
    utilHtml: () => {
      const searchLabel = escapeAttr(t("barra.svg.util.search"));
      const menuLabel = escapeAttr(t("barra.svg.util.menu"));
      return {
        html:
          `<button type="button" class="gb" data-fb-u="search" aria-haspopup="dialog" aria-label="${searchLabel}" data-tip="${searchLabel}|Ctrl /">${iconHtml("search", 15)}</button>`
          + (isFull()
            ? `<button type="button" class="gb" data-fb-u="menu" aria-haspopup="menu" aria-label="${menuLabel}" data-tip="${menuLabel}">${iconHtml("menu", 15)}</button>`
            : ""),
      };
    },
    onUtil: (actionKey, anchor) => {
      if (actionKey === "search") host.onSearch?.(anchor);
      if (actionKey === "menu") host.onMenu?.(anchor);
    },
    dockStyle: () => {
      const preview = stylePreview();
      return {
        swatchKind: isFull() ? "pair" : "dot",
        html: isFull() ? `<span class="fb7-sw-box">${fsInner(preview, true)}</span>` : fsInner(preview, false),
        fallbackHtml: fsInner(preview, isFull()),
        fallbackCls: "svb-fs",
        vars: fsVars(preview),
        label: t("barra.svg.style.label"),
        shortLabel: t("barra.svg.style.short"),
        tip: t("barra.svg.style.tip"),
        disabled: isReadOnly(),
        run: (anchor) => preview.openPicker(anchor),
      };
    },
    extraExclusions: () => exclusions(),
    onLayoutChange: (insets) => {
      stage.style.setProperty("--fb-inset-top", `${insets.top}px`);
      stage.style.setProperty("--fb-inset-right", `${insets.right}px`);
      stage.style.setProperty("--fb-inset-bottom", `${insets.bottom}px`);
      stage.style.setProperty("--fb-inset-left", `${insets.left}px`);
      onInsetsChange(insets);
    },
  };

  const mounted: MountedFloatingBar = mountFloatingBar(adapter, { lifetime });
  // Spenta la barra (o rimontata per un altro spazio), la tela non tiene i
  // margini della barra che non c'è più.
  lifetime.add(() => {
    for (const lato of ["top", "right", "bottom", "left"]) stage.style.removeProperty(`--fb-inset-${lato}`);
  });
  if (host.subscribe) lifetime.add(host.subscribe(() => mounted.sync()));
  return mounted;
}
