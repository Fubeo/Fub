// Adattatore Lavagna (`.canvas`) per la barra fluttuante `v71` (`PLAN.md` T19).
// Porting fedele di `fbAttachCanvas` (`PLAN-ui/src/fub-barre.js` 4876–4925).

import { t } from "../../i18n/strings";
import { icon as shellIcon } from "../../ui/icons";
import type { Lifetime } from "../../ui/lifetime";
import { mountFloatingBar, type MountedFloatingBar } from "../../kit/floating-bar/mount";
import type {
  FloatingBarAdapter,
  FloatingBarController,
  FloatingBarInsets,
  FloatingBarItem,
  FloatingBarModule,
  FloatingBarTabConfig,
} from "../../kit/floating-bar/types";

export type CanvasBarToolId = "select" | "hand" | "text" | "link";
export type CanvasAddKind = "file" | "link" | "group" | "draw";

export interface CanvasEngineBarPort {
  tool(): CanvasBarToolId;
  setTool(tool: CanvasBarToolId): void;
  canEdit(): boolean;
  canUndo(): boolean;
  canRedo(): boolean;
  undo(): void;
  redo(): void;
  fit(): void;
  add(kind: CanvasAddKind, anchor: HTMLElement): void;
  activeColor(): string | null;
  openStylePop?(anchor: HTMLElement): void;
  subscribe(listener: () => void): () => void;
}

export interface CanvasFloatingBarHost {
  readonly el: HTMLElement;
  readonly bar: HTMLElement;
  readonly dock: HTMLElement;
  readonly stage: HTMLElement;
  readonly isActive: () => boolean;
  readonly isWritingCard: () => boolean;
  readonly engine: CanvasEngineBarPort;
  readonly inspectorEl: () => HTMLElement | null;
  readonly navigatorEl: () => HTMLElement | null;
  readonly onInsetsChange: (insets: FloatingBarInsets) => void;
}

const CANVAS_DEFAULTS: readonly string[] = [
  "undo",
  "redo",
  "sep",
  "select",
  "hand",
  "text",
  "link",
  "sep",
  "+file",
  "+group",
  "+draw",
];

const CANVAS_CATALOG_IDS: readonly string[] = [
  "undo",
  "redo",
  "select",
  "hand",
  "text",
  "link",
  "+file",
  "+link",
  "+group",
  "+draw",
  "fit",
];

function iconHtml(name: string): string {
  const svg = shellIcon(name);
  return svg || `<span class="ico" data-ico="${name}" aria-hidden="true"></span>`;
}

function makeBox(id: string, view: "tiles" | "rows") {
  return { id, w: "fit" as const, size: "auto" as const, view, order: null, extra: [] };
}

export function mountCanvasFloatingBar(
  host: CanvasFloatingBarHost,
  lifetime: Lifetime,
): FloatingBarController {
  const { el, bar, dock, stage, engine, inspectorEl, navigatorEl, onInsetsChange } = host;

  const resolveItem = (id: string): FloatingBarItem | null => {
    const editable = engine.canEdit();
    if (id === "undo") {
      return {
        id,
        group: "hist",
        label: t("barra.modifica.annulla"),
        fullLabel: t("barra.modifica.annulla"),
        key: "Ctrl Z",
        icon: iconHtml("undo"),
        on: false,
        disabled: !engine.canUndo(),
        isAction: true,
        run: () => engine.undo(),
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
        disabled: !engine.canRedo(),
        isAction: true,
        run: () => engine.redo(),
      };
    }
    if (id === "fit") {
      return {
        id,
        group: "act",
        label: t("barra.canvas.fit.short"),
        short: t("barra.canvas.fit.short"),
        fullLabel: t("barra.canvas.fit.full"),
        key: "Shift 1",
        icon: iconHtml("fit"),
        on: false,
        disabled: false,
        isAction: true,
        run: () => engine.fit(),
      };
    }

    if (id.startsWith("+")) {
      const kind = id.slice(1) as CanvasAddKind;
      const meta: Partial<
        Record<CanvasAddKind, { icon: string; key: "barra.canvas.add.file" | "barra.canvas.add.link" | "barra.canvas.add.group" | "barra.canvas.add.draw"; pop: boolean }>
      > = {
        file: { icon: "file", key: "barra.canvas.add.file", pop: true },
        link: { icon: "link", key: "barra.canvas.add.link", pop: true },
        group: { icon: "group", key: "barra.canvas.add.group", pop: false },
        draw: { icon: "nib", key: "barra.canvas.add.draw", pop: false },
      };
      const spec = meta[kind];
      if (!spec) return null;
      const label = t(spec.key);
      return {
        id,
        group: "act",
        label,
        short: label,
        fullLabel: label,
        icon: iconHtml(spec.icon),
        on: false,
        disabled: !editable,
        isAction: true,
        opensPop: spec.pop,
        run: (anchor) => engine.add(kind, anchor),
      };
    }

    const toolMeta: Partial<
      Record<CanvasBarToolId, { icon: string; key: "barra.canvas.short.select" | "barra.canvas.short.hand" | "barra.canvas.short.text" | "barra.canvas.short.link"; shortcut: string; needsEdit: boolean }>
    > = {
      select: { icon: "cursor", key: "barra.canvas.short.select", shortcut: "V", needsEdit: false },
      hand: { icon: "hand", key: "barra.canvas.short.hand", shortcut: "H", needsEdit: false },
      text: { icon: "text", key: "barra.canvas.short.text", shortcut: "T", needsEdit: true },
      link: { icon: "link", key: "barra.canvas.short.link", shortcut: "L", needsEdit: true },
    };
    const spec = toolMeta[id as CanvasBarToolId];
    if (!spec) return null;
    const toolId = id as CanvasBarToolId;
    const label = t(spec.key);
    return {
      id,
      group: "tool",
      label,
      short: label,
      fullLabel: label,
      key: spec.shortcut,
      icon: iconHtml(spec.icon),
      on: engine.tool() === toolId,
      disabled: spec.needsEdit && !editable,
      isAction: false,
      run: () => {
        engine.setTool(toolId);
        stage.focus({ preventScroll: true });
      },
    };
  };

  const modules = (): readonly FloatingBarModule[] => [
    { id: "nav", title: t("barra.canvas.mod.nav"), icon: "cursor", defaultView: "tiles", defaultItems: ["select", "hand", "text", "link"] },
    { id: "add", title: t("barra.canvas.mod.add"), icon: "plus", defaultView: "tiles", defaultItems: ["+file", "+link", "+group", "+draw"] },
    { id: "vista", title: t("barra.canvas.mod.vista"), icon: "fit", defaultView: "rows", defaultItems: ["undo", "redo", "fit"] },
  ];

  const defaultTabs = (): readonly FloatingBarTabConfig[] => [
    {
      id: "lavagna",
      name: t("barra.canvas.tab.lavagna"),
      icon: "grid",
      boxes: [makeBox("nav", "tiles"), makeBox("add", "tiles"), makeBox("vista", "rows")],
    },
  ];

  const adapter: FloatingBarAdapter = {
    key: "canvas",
    favKey: "canvas",
    el,
    bar,
    ribAfter: bar,
    dock,
    stage,
    popHost: el,
    defaults: CANVAS_DEFAULTS,
    custTabs: [
      ["all", t("barra.canvas.cat.all")],
      ["tool", t("barra.canvas.cat.tool")],
      ["act", t("barra.canvas.cat.act")],
      ["hist", t("barra.canvas.cat.hist")],
    ],
    active: () => host.isActive(),
    modules,
    defaultTabs,
    resolve: (id) => resolveItem(id),
    catalog: () =>
      CANVAS_CATALOG_IDS.map((id) => resolveItem(id)).filter((x): x is FloatingBarItem => x !== null),
    dockStyle: () => {
      const color = engine.activeColor();
      if (!engine.openStylePop) return null;
      return {
        swatchKind: "dot",
        html: '<i class="pdk-dot"></i>',
        vars: color ? { "--c": color } : undefined,
        label: t("barra.dock.stile"),
        shortLabel: t("barra.dock.stile"),
        disabled: !engine.canEdit(),
        run: (anchor) => engine.openStylePop?.(anchor),
      };
    },
    extraExclusions: () => {
      const out: HTMLElement[] = [];
      const insp = inspectorEl();
      if (insp && !insp.hidden) out.push(insp);
      return out;
    },
    onLayoutChange: (insets) => {
      const nav = navigatorEl();
      if (nav) {
        nav.style.setProperty("--fb-inset-right", `${insets.right}px`);
        nav.style.setProperty("--fb-inset-bottom", `${insets.bottom}px`);
      }
      stage.style.setProperty("--fb-inset-top", `${insets.top}px`);
      stage.style.setProperty("--fb-inset-right", `${insets.right}px`);
      stage.style.setProperty("--fb-inset-bottom", `${insets.bottom}px`);
      stage.style.setProperty("--fb-inset-left", `${insets.left}px`);
      onInsetsChange(insets);
    },
  };

  // Quando si scrive dentro una scheda live, le scorciatoie della barra non rubano i tasti.
  lifetime.listen(el, "keydown", (ev) => {
    const ke = ev as KeyboardEvent;
    if (host.isWritingCard()) return;
    if (ke.ctrlKey || ke.metaKey || ke.altKey) return;
    const k = ke.key.toLowerCase();
    const map: Partial<Record<string, CanvasBarToolId>> = { v: "select", h: "hand", t: "text", l: "link" };
    const next = map[k];
    if (!next) return;
    if ((next === "text" || next === "link") && !engine.canEdit()) return;
    ke.preventDefault();
    engine.setTool(next);
  });

  const mounted: MountedFloatingBar = mountFloatingBar(adapter, { lifetime });
  lifetime.add(engine.subscribe(() => mounted.sync()));
  return mounted;
}
