// Adattatore PDF per la barra fluttuante unificata `v71` (`PLAN.md` T17).
// Porting tipato di `fbAttachPdf` (`PLAN-ui/src/fub-barre.js` 4717–4797) con
// i nomi penna canonici di Fub (`PenId`), protezione sola lettura / DocMDP
// certificato e riserva esplicita per la colonna miniature `.pdv-thumbs`.

import { t } from "../../i18n/strings";
import type { PenId } from "../../ink/pens";
import { icon as shellIcon } from "../../ui/icons";
import type { Lifetime } from "../../ui/lifetime";
import { mountFloatingBar } from "../../kit/floating-bar/mount";
import type {
  DockSide,
  FloatingBarAdapter,
  FloatingBarController,
  FloatingBarDockStyleSpec,
  FloatingBarInsets,
  FloatingBarItem,
  FloatingBarModule,
  FloatingBarTabConfig,
} from "../../kit/floating-bar/types";

export type PdfBarToolId =
  | "select"
  | "hand"
  | "zoom"
  | "pen"
  | "hi"
  | "eraser"
  | "lasso"
  | "rect"
  | "ellipse"
  | "line"
  | "arrow"
  | "note"
  | "cover";

export type PdfBarStyleGroup = "pen" | "hi" | "shape" | "note" | "cover";

export interface PdfBarHandState {
  tool: PdfBarToolId;
  side: DockSide;
  penKind: PenId;
  readonly style: {
    readonly pen: { readonly c: string; readonly s: number };
    readonly hi: { readonly c: string; readonly s: number };
    readonly shape: { readonly c: string; readonly s: number };
    readonly note: { readonly c: string };
    readonly cover: { readonly c: string };
  };
}

export interface PdfBarViewState {
  readonly mode: "view" | "edit";
  readonly fit: string;
  readonly thumbsOpen?: boolean;
}

export interface PdfPenCaseBridge {
  selectTool(tool: PdfBarToolId): void;
  selectPen(pen: PenId): void;
  openStylePop(anchor: HTMLElement): void;
  canUndo(): boolean;
  canRedo(): boolean;
  undo(): void;
  redo(): void;
  tintColor?(color: string): string;
}

export interface PdfFloatingBarHost {
  readonly state: PdfBarViewState;
  readonly el: HTMLElement;
  readonly bar: HTMLElement;
  readonly dock: HTMLElement;
  readonly stage: HTMLElement;
  readonly thumbsEl: () => HTMLElement | null;
  readonly hand: PdfBarHandState;
  readonly penCase: PdfPenCaseBridge;
  readonly isWritable: () => boolean;
  readonly isCertifiedLocked: () => boolean;
  readonly onToggleThumbs: () => void;
  readonly onFitPage: () => void;
  readonly onInsetsChange: (insets: FloatingBarInsets) => void;
}

const PDF_DEFAULTS: readonly string[] = [
  "undo",
  "redo",
  "sep",
  "select",
  "pen",
  "hi",
  "eraser",
  "note",
];

const PDF_PEN_KINDS: readonly PenId[] = [
  "ballpoint",
  "fountain",
  "marker",
  "pencil",
  "brush",
  "calligraphy",
];

const PDF_PEN_META: Readonly<
  Record<
    Exclude<PenId, "highlighter">,
    { readonly icon: string; readonly label: string; readonly short: string }
  >
> = {
  ballpoint: { icon: "pen-biro", label: "Biro", short: "Biro" },
  fountain: { icon: "pen-stilo", label: "Stilografica", short: "Stilo" },
  marker: { icon: "pen-pennarello", label: "Pennarello", short: "Pennarello" },
  pencil: { icon: "pen-matita", label: "Matita", short: "Matita" },
  brush: { icon: "pen-pennello", label: "Pennello", short: "Pennello" },
  calligraphy: { icon: "pen-calli", label: "Calligrafica", short: "Calligr." },
};

type PdfShortKey =
  | "barra.pdf.short.select"
  | "barra.pdf.short.hand"
  | "barra.pdf.short.zoom"
  | "barra.pdf.short.pen"
  | "barra.pdf.short.hi"
  | "barra.pdf.short.eraser"
  | "barra.pdf.short.lasso"
  | "barra.pdf.short.rect"
  | "barra.pdf.short.ellipse"
  | "barra.pdf.short.line"
  | "barra.pdf.short.arrow"
  | "barra.pdf.short.note"
  | "barra.pdf.short.cover";

interface PdfToolMeta {
  readonly icon: string;
  readonly labelKey: PdfShortKey;
  readonly key: string;
  readonly writeOnly: boolean;
}

const PDF_TOOL_META: Readonly<Record<PdfBarToolId, PdfToolMeta>> = {
  select: { icon: "cursor", labelKey: "barra.pdf.short.select", key: "V", writeOnly: false },
  hand: { icon: "hand", labelKey: "barra.pdf.short.hand", key: "H", writeOnly: false },
  zoom: { icon: "zoom-in", labelKey: "barra.pdf.short.zoom", key: "Z", writeOnly: false },
  pen: { icon: "pen-biro", labelKey: "barra.pdf.short.pen", key: "P", writeOnly: true },
  hi: { icon: "highlighter", labelKey: "barra.pdf.short.hi", key: "M", writeOnly: true },
  eraser: { icon: "eraser", labelKey: "barra.pdf.short.eraser", key: "E", writeOnly: true },
  lasso: { icon: "lasso", labelKey: "barra.pdf.short.lasso", key: "L", writeOnly: true },
  rect: { icon: "rect", labelKey: "barra.pdf.short.rect", key: "R", writeOnly: true },
  ellipse: { icon: "ellipse", labelKey: "barra.pdf.short.ellipse", key: "O", writeOnly: true },
  line: { icon: "line", labelKey: "barra.pdf.short.line", key: "", writeOnly: true },
  arrow: { icon: "arrow-up-right", labelKey: "barra.pdf.short.arrow", key: "A", writeOnly: true },
  note: { icon: "sticky", labelKey: "barra.pdf.short.note", key: "N", writeOnly: true },
  cover: { icon: "cover", labelKey: "barra.pdf.short.cover", key: "C", writeOnly: true },
};

const PDF_CATALOG_IDS: readonly string[] = [
  "undo",
  "redo",
  "select",
  "hand",
  "zoom",
  "pen",
  "hi",
  "eraser",
  "lasso",
  "rect",
  "ellipse",
  "line",
  "arrow",
  "note",
  "cover",
  "style",
  ...PDF_PEN_KINDS.map((pk) => `pk:${pk}`),
  "thumbs",
  "fit",
];

function iconHtml(name: string): string {
  const svg = shellIcon(name);
  return svg || `<span class="ico" data-ico="${name}" aria-hidden="true"></span>`;
}

function escapeAttr(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
}

function makeBox(id: string, view: "tiles" | "rows") {
  return { id, w: "fit" as const, size: "auto" as const, view, order: null, extra: [] };
}

export function pdfStyleGroup(tool: PdfBarToolId): PdfBarStyleGroup | null {
  if (tool === "pen" || tool === "hi" || tool === "note" || tool === "cover") return tool;
  if (tool === "rect" || tool === "ellipse" || tool === "line" || tool === "arrow") return "shape";
  return null;
}

function dotVisual(
  group: PdfBarStyleGroup | null,
  hand: PdfBarHandState,
  tint: (color: string) => string,
): { readonly html: string; readonly vars?: Readonly<Record<string, string>> } {
  if (!group) {
    return { html: `<i class="pdk-dot" data-empty="1"></i>` };
  }
  if (group === "note") {
    return { html: `<i class="pdk-dot pdk-leaf" data-pn="${escapeAttr(hand.style.note.c)}"></i>` };
  }
  if (group === "cover") {
    const col = hand.style.cover.c === "carta" ? "var(--carta, #fff)" : tint(hand.style.cover.c);
    return {
      html: `<i class="pdk-dot" data-cover="1"></i>`,
      vars: { "--c": col, "--s": "10px" },
    };
  }
  const stg = hand.style[group];
  const col = group === "hi" ? stg.c : tint(stg.c);
  const sz = Math.max(4, Math.min(13, Math.round(group === "hi" ? stg.s * 0.72 : stg.s * 2 + 4)));
  return {
    html: `<i class="pdk-dot"${group === "hi" ? ' data-hi="1"' : ""}></i>`,
    vars: { "--c": col, "--s": `${sz}px` },
  };
}

export function mountPdfFloatingBar(
  host: PdfFloatingBarHost,
  lifetime: Lifetime,
): FloatingBarController {
  const tint = (c: string) => (host.penCase.tintColor ? host.penCase.tintColor(c) : c);

  const lockReason = (): string | null => {
    if (host.isCertifiedLocked()) return t("barra.pdf.reason.certified");
    if (!host.isWritable()) return t("barra.pdf.reason.readonly");
    return null;
  };

  const resolveItem = (id: string): FloatingBarItem | null => {
    const lockedWhy = lockReason();
    const g = pdfStyleGroup(host.hand.tool);

    if (id === "undo") {
      return {
        id,
        group: "hist",
        label: t("barra.modifica.annulla"),
        fullLabel: t("barra.modifica.annulla"),
        key: "Ctrl Z",
        icon: iconHtml("undo"),
        on: false,
        disabled: Boolean(lockedWhy) || !host.penCase.canUndo(),
        disabledReason: lockedWhy ?? undefined,
        isAction: true,
        run: () => host.penCase.undo(),
      };
    }

    if (id === "redo") {
      return {
        id,
        group: "hist",
        label: t("canvas.commands.redo"),
        fullLabel: t("canvas.commands.redo"),
        key: "Ctrl Maiusc Z",
        icon: iconHtml("redo"),
        on: false,
        disabled: Boolean(lockedWhy) || !host.penCase.canRedo(),
        disabledReason: lockedWhy ?? undefined,
        isAction: true,
        run: () => host.penCase.redo(),
      };
    }

    if (id === "thumbs") {
      const thumbsNode = host.thumbsEl();
      const open = host.state.thumbsOpen ?? (thumbsNode !== null && !thumbsNode.hidden);
      return {
        id,
        group: "act",
        label: "Miniature",
        short: "Miniature",
        fullLabel: "Miniature delle pagine",
        icon: iconHtml("thumbs"),
        on: open,
        disabled: false,
        isAction: true,
        run: () => host.onToggleThumbs(),
      };
    }

    if (id === "fit") {
      return {
        id,
        group: "act",
        label: "Adatta",
        short: "Adatta",
        fullLabel: "Adatta alla pagina",
        icon: iconHtml("fit"),
        on: host.state.fit === "width" || host.state.fit === "page",
        disabled: false,
        isAction: true,
        run: () => host.onFitPage(),
      };
    }

    if (id === "style") {
      const vis = dotVisual(g, host.hand, tint);
      const disabled = Boolean(lockedWhy) || !g;
      return {
        id,
        group: "fmt",
        label: t("barra.pdf.style.short"),
        short: t("barra.pdf.style.short"),
        fullLabel: g ? t("barra.pdf.style.tip") : t("barra.pdf.style.label"),
        customHtml: vis.html,
        cssVars: vis.vars,
        icon: iconHtml("drop"),
        on: false,
        disabled,
        disabledReason: lockedWhy ?? (!g ? t("barra.pdf.style.none") : undefined),
        isAction: true,
        opensPop: true,
        run: (anchor) => {
          if (!disabled) host.penCase.openStylePop(anchor);
        },
      };
    }

    if (id.startsWith("pk:")) {
      const pk = id.slice(3) as Exclude<PenId, "highlighter">;
      const meta = PDF_PEN_META[pk];
      if (!meta) return null;
      return {
        id,
        group: "fmt",
        label: meta.short,
        short: meta.short,
        fullLabel: t("barra.docx.ink.pen_named", { name: meta.label }),
        icon: iconHtml(meta.icon),
        on: host.hand.tool === "pen" && host.hand.penKind === pk,
        disabled: Boolean(lockedWhy),
        disabledReason: lockedWhy ?? undefined,
        isAction: true,
        run: () => {
          if (lockedWhy) return;
          host.penCase.selectPen(pk);
          host.penCase.selectTool("pen");
        },
      };
    }

    if (!(id in PDF_TOOL_META)) return null;
    const toolId = id as PdfBarToolId;
    const meta = PDF_TOOL_META[toolId];
    const activeNow = host.hand.tool === toolId;
    const canStyle = pdfStyleGroup(toolId) !== null;
    const disabled = meta.writeOnly && Boolean(lockedWhy);
    const penIcon =
      toolId === "pen" && host.hand.penKind !== "highlighter"
        ? PDF_PEN_META[host.hand.penKind].icon
        : meta.icon;
    const label = t(meta.labelKey);

    return {
      id: toolId,
      group: "tool",
      label,
      short: label,
      fullLabel: label,
      key: meta.key,
      icon: iconHtml(penIcon),
      on: activeNow,
      disabled,
      disabledReason: disabled ? (lockedWhy ?? undefined) : undefined,
      isAction: false,
      opensPop: activeNow && canStyle && !disabled,
      run: (anchor) => {
        if (disabled) return;
        if (host.hand.tool === toolId && canStyle) {
          host.penCase.openStylePop(anchor);
          return;
        }
        host.penCase.selectTool(toolId);
      },
    };
  };

  const modules = (): readonly FloatingBarModule[] => [
    {
      id: "ink",
      title: t("barra.pdf.mod.ink"),
      icon: "nib",
      defaultView: "tiles",
      defaultItems: ["pen", "hi", "eraser", "lasso"],
    },
    {
      id: "pens",
      title: t("barra.pdf.mod.pens"),
      icon: "pen-biro",
      defaultView: "rows",
      defaultItems: ["pk:ballpoint", "pk:fountain", "pk:marker", "pk:pencil", "pk:brush", "style"],
    },
    {
      id: "notes",
      title: t("barra.pdf.mod.notes"),
      icon: "sticky",
      defaultView: "rows",
      defaultItems: ["note", "cover", "undo", "redo"],
    },
    {
      id: "shapes",
      title: t("barra.pdf.mod.shapes"),
      icon: "shapes",
      defaultView: "tiles",
      defaultItems: ["rect", "ellipse", "line", "arrow"],
    },
    {
      id: "nav",
      title: t("barra.pdf.mod.nav"),
      icon: "cursor",
      defaultView: "tiles",
      defaultItems: ["select", "hand", "zoom"],
    },
    {
      id: "doc",
      title: t("barra.pdf.mod.doc"),
      icon: "thumbs",
      defaultView: "rows",
      defaultItems: ["thumbs", "fit", "style", "undo", "redo"],
    },
  ];

  const defaultTabs = (): readonly FloatingBarTabConfig[] => [
    {
      id: "write",
      name: t("barra.pdf.tab.write"),
      icon: "nib",
      boxes: [makeBox("ink", "tiles"), makeBox("pens", "rows"), makeBox("notes", "rows")],
    },
    {
      id: "shapes",
      name: t("barra.pdf.tab.shapes"),
      icon: "shapes",
      boxes: [makeBox("shapes", "tiles"), makeBox("nav", "tiles"), makeBox("doc", "rows")],
    },
  ];

  const dockStyle = (): FloatingBarDockStyleSpec => {
    const lockedWhy = lockReason();
    const g = pdfStyleGroup(host.hand.tool);
    const vis = dotVisual(g, host.hand, tint);
    const disabled = Boolean(lockedWhy) || !g;
    return {
      swatchKind: "dot",
      html: vis.html,
      vars: vis.vars,
      label: t("barra.pdf.style.label"),
      shortLabel: t("barra.pdf.style.short"),
      tip: lockedWhy ?? (g ? t("barra.pdf.style.tip") : t("barra.pdf.style.none")),
      disabled,
      run: (anchor) => {
        if (!disabled) host.penCase.openStylePop(anchor);
      },
    };
  };

  const adapter: FloatingBarAdapter = {
    key: "pdf",
    favKey: "pdf",
    el: host.el,
    bar: host.bar,
    ribAfter: host.bar,
    dock: host.dock,
    stage: host.stage,
    defaults: PDF_DEFAULTS,
    custTabs: [
      ["all", t("barra.pdf.cat.all")],
      ["tool", t("barra.pdf.cat.tool")],
      ["fmt", t("barra.pdf.cat.fmt")],
      ["act", t("barra.pdf.cat.act")],
      ["hist", t("barra.pdf.cat.hist")],
    ],
    active: () => host.state.mode === "edit",
    modules,
    defaultTabs,
    resolve: (id) => resolveItem(id),
    catalog: () =>
      PDF_CATALOG_IDS.map((id) => resolveItem(id)).filter((it): it is FloatingBarItem => it !== null),
    dockStyle,
    extraExclusions: () => {
      const thumbs = host.thumbsEl();
      return thumbs && !thumbs.hidden ? [thumbs] : [];
    },
    onLayoutChange: (insets) => host.onInsetsChange(insets),
  };

  return mountFloatingBar(adapter, { lifetime });
}
