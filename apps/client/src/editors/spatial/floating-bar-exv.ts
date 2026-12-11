// Adattatore Excalidraw (`exv`) per la barra fluttuante `v71` (`PLAN.md` T18).
// Porting fedele di `fbAttachExv` (`PLAN-ui/src/fub-barre.js` 4800–4873).

import { t } from "../../i18n/strings";
import { icon as shellIcon } from "../../ui/icons";
import type { Lifetime } from "../../ui/lifetime";
import { mountFloatingBar, type MountedFloatingBar } from "../../kit/floating-bar/mount";
import type {
  FloatingBarAdapter,
  FloatingBarController,
  FloatingBarItem,
  FloatingBarModule,
  FloatingBarTabConfig,
} from "../../kit/floating-bar/types";
import type { ExvSurfaceHost, ExvToolId } from "./exv-host";

export interface MountExvFloatingBarOptions {
  readonly el: HTMLElement;
  readonly bar: HTMLElement;
  readonly dock: HTMLElement;
  readonly stage: HTMLElement;
  readonly splitEl: () => HTMLElement | null;
  readonly host: ExvSurfaceHost;
  readonly openStylePop: (anchor: HTMLElement) => void;
  readonly lifetime: Lifetime;
}

const EXV_DEFAULTS: readonly string[] = [
  "undo",
  "redo",
  "sep",
  "select",
  "rectangle",
  "arrow",
  "freedraw",
  "text",
  "eraser",
];

const EXV_CATALOG_IDS: readonly string[] = [
  "undo",
  "redo",
  "select",
  "hand",
  "rectangle",
  "diamond",
  "ellipse",
  "arrow",
  "line",
  "freedraw",
  "text",
  "eraser",
  "style",
  "lock",
  "fit",
  "split",
];

interface ExvToolMeta {
  readonly icon: string;
  readonly labelKey:
    | "barra.exv.short.select"
    | "barra.exv.short.hand"
    | "barra.exv.short.rectangle"
    | "barra.exv.short.diamond"
    | "barra.exv.short.ellipse"
    | "barra.exv.short.arrow"
    | "barra.exv.short.line"
    | "barra.exv.short.freedraw"
    | "barra.exv.short.text"
    | "barra.exv.short.eraser";
  readonly shortcut: string;
}

const EXV_TOOL_META: Readonly<Record<ExvToolId, ExvToolMeta>> = {
  select: { icon: "cursor", labelKey: "barra.exv.short.select", shortcut: "V" },
  hand: { icon: "hand", labelKey: "barra.exv.short.hand", shortcut: "H" },
  rectangle: { icon: "rect", labelKey: "barra.exv.short.rectangle", shortcut: "R" },
  diamond: { icon: "diamond", labelKey: "barra.exv.short.diamond", shortcut: "D" },
  ellipse: { icon: "ellipse", labelKey: "barra.exv.short.ellipse", shortcut: "O" },
  arrow: { icon: "arrow-up-right", labelKey: "barra.exv.short.arrow", shortcut: "A" },
  line: { icon: "line", labelKey: "barra.exv.short.line", shortcut: "L" },
  freedraw: { icon: "nib", labelKey: "barra.exv.short.freedraw", shortcut: "P" },
  text: { icon: "text", labelKey: "barra.exv.short.text", shortcut: "T" },
  eraser: { icon: "eraser", labelKey: "barra.exv.short.eraser", shortcut: "E" },
};

function iconHtml(name: string, size?: number): string {
  const svg = shellIcon(name);
  if (!svg) return `<span class="ico" data-ico="${name}" aria-hidden="true"></span>`;
  return size === undefined ? svg : svg.replace(/ width="\d+" height="\d+"/, ` width="${size}" height="${size}"`);
}

function escapeAttr(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
}

function makeBox(id: string, view: "tiles" | "rows") {
  return { id, w: "fit" as const, size: "auto" as const, view, order: null, extra: [] };
}

export function mountExvFloatingBar(opts: MountExvFloatingBarOptions): FloatingBarController {
  const { el, bar, dock, stage, splitEl, host, openStylePop, lifetime } = opts;

  const activeStyle = () => host.selectionStyle() ?? host.style();

  const resolveItem = (id: string): FloatingBarItem | null => {
    if (id === "undo") {
      return {
        id,
        group: "hist",
        label: t("barra.modifica.annulla"),
        fullLabel: t("barra.modifica.annulla"),
        key: "Ctrl Z",
        icon: iconHtml("undo"),
        on: false,
        disabled: !host.canUndo(),
        isAction: true,
        run: () => host.undo(),
      };
    }
    if (id === "redo") {
      return {
        id,
        group: "hist",
        label: t("canvas.commands.redo"),
        fullLabel: t("canvas.commands.redo"),
        key: "Ctrl Shift Z",
        icon: iconHtml("redo"),
        on: false,
        disabled: !host.canRedo(),
        isAction: true,
        run: () => host.redo(),
      };
    }
    if (id === "lock") {
      const locked = host.toolLocked();
      return {
        id,
        group: "act",
        label: t("barra.exv.lock.short"),
        short: t("barra.exv.lock.short"),
        fullLabel: locked ? t("barra.exv.lock.on") : t("barra.exv.lock.off"),
        key: "Q",
        icon: iconHtml(locked ? "lock" : "unlock"),
        on: locked,
        disabled: false,
        isAction: true,
        run: () => host.setToolLocked(!host.toolLocked()),
      };
    }
    if (id === "fit") {
      return {
        id,
        group: "act",
        label: t("barra.exv.fit.short"),
        short: t("barra.exv.fit.short"),
        fullLabel: t("barra.exv.fit.full"),
        key: "Shift 1",
        icon: iconHtml("fit"),
        on: false,
        disabled: false,
        isAction: true,
        run: () => host.setZoom("fit"),
      };
    }
    if (id === "split") {
      if (host.isCard) return null;
      return {
        id,
        group: "act",
        label: t("barra.exv.split.short"),
        short: t("barra.exv.split.short"),
        fullLabel: t("barra.exv.split.full"),
        key: "Ctrl U",
        icon: iconHtml("code"),
        on: host.splitOpen(),
        disabled: false,
        isAction: true,
        run: () => host.toggleSplit(),
      };
    }
    if (id === "style") {
      const st = activeStyle();
      const hasSel = host.selectionCount() > 0;
      return {
        id,
        group: "fmt",
        label: t("barra.exv.style.short"),
        short: t("barra.exv.style.short"),
        fullLabel: hasSel ? t("barra.exv.style.selected") : t("barra.exv.style.drawing"),
        key: "",
        customHtml: '<i class="pdk-dot exk-dot"></i>',
        icon: iconHtml("drop"),
        cssVars: {
          "--c": st.stroke,
          "--b": st.bg === "transparent" ? "transparent" : st.bg,
        },
        on: false,
        disabled: false,
        isAction: true,
        opensPop: true,
        run: (anchor) => openStylePop(anchor),
      };
    }

    const meta = (EXV_TOOL_META as Partial<Record<string, ExvToolMeta>>)[id];
    if (!meta) return null;
    const toolId = id as ExvToolId;
    const label = t(meta.labelKey);
    return {
      id,
      group: "tool",
      label,
      short: label,
      fullLabel: label,
      key: meta.shortcut,
      icon: iconHtml(meta.icon),
      on: host.tool() === toolId,
      disabled: false,
      isAction: false,
      run: () => host.setTool(toolId),
    };
  };

  const modules = (): readonly FloatingBarModule[] => [
    { id: "shapes", title: t("barra.exv.mod.shapes"), icon: "shapes", defaultView: "tiles", defaultItems: ["rectangle", "diamond", "ellipse"] },
    { id: "lines", title: t("barra.exv.mod.lines"), icon: "arrow-up-right", defaultView: "tiles", defaultItems: ["arrow", "line"] },
    { id: "draw", title: t("barra.exv.mod.draw"), icon: "nib", defaultView: "rows", defaultItems: ["freedraw", "text", "eraser", "style"] },
    { id: "nav", title: t("barra.exv.mod.nav"), icon: "cursor", defaultView: "tiles", defaultItems: ["select", "hand"] },
    {
      id: "actions",
      title: t("barra.exv.mod.actions"),
      icon: "fit",
      defaultView: "rows",
      defaultItems: host.isCard ? ["lock", "fit", "undo", "redo"] : ["lock", "fit", "split", "undo", "redo"],
    },
  ];

  const defaultTabs = (): readonly FloatingBarTabConfig[] => [
    {
      id: "draw",
      name: t("barra.exv.tab.draw"),
      icon: "shapes",
      boxes: [makeBox("shapes", "tiles"), makeBox("lines", "tiles"), makeBox("draw", "rows")],
    },
    {
      id: "nav",
      name: t("barra.exv.tab.nav"),
      icon: "cursor",
      boxes: [makeBox("nav", "tiles"), makeBox("actions", "rows")],
    },
  ];

  const adapter: FloatingBarAdapter = {
    key: "exv",
    favKey: "exv",
    el,
    bar,
    ribAfter: bar,
    dock,
    stage,
    popHost: el,
    defaults: EXV_DEFAULTS,
    custTabs: [
      ["all", t("barra.exv.cat.all")],
      ["tool", t("barra.exv.cat.tool")],
      ["fmt", t("barra.exv.cat.fmt")],
      ["act", t("barra.exv.cat.act")],
      ["hist", t("barra.exv.cat.hist")],
    ],
    active: () => !host.isCard && host.mode() === "draw",
    modules,
    defaultTabs,
    resolve: (id) => resolveItem(id),
    catalog: () => EXV_CATALOG_IDS.map((id) => resolveItem(id)).filter((x): x is FloatingBarItem => x !== null),
    utilHtml: () => {
      const locked = host.toolLocked();
      const tip = locked ? t("barra.exv.lock.on") : t("barra.exv.lock.off");
      return {
        html: `<button type="button" class="gb" data-fb-u="lock" aria-pressed="${locked}" aria-label="${escapeAttr(tip)}" data-tip="${escapeAttr(tip)}|Q">${iconHtml(locked ? "lock" : "unlock", 15)}</button>`,
      };
    },
    onUtil: (actionKey) => {
      if (actionKey === "lock") host.setToolLocked(!host.toolLocked());
    },
    dockStyle: () => {
      const st = activeStyle();
      const hasSel = host.selectionCount() > 0;
      return {
        swatchKind: "dot",
        html: '<i class="pdk-dot exk-dot"></i>',
        vars: {
          "--c": st.stroke,
          "--b": st.bg === "transparent" ? "transparent" : st.bg,
        },
        label: t("barra.exv.style.short"),
        shortLabel: t("barra.exv.style.short"),
        tip: hasSel ? t("barra.exv.style.selected") : t("barra.exv.style.drawing"),
        disabled: false,
        run: (anchor) => openStylePop(anchor),
      };
    },
    extraExclusions: () => {
      const sp = splitEl();
      return sp && !sp.hidden ? [sp] : [];
    },
    onLayoutChange: (insets) => {
      host.applyRoomInsets(insets);
    },
  };

  const mounted: MountedFloatingBar = mountFloatingBar(adapter, { lifetime });
  const stopHost = host.subscribe(() => mounted.sync());
  lifetime.add(stopHost);
  return mounted;
}
