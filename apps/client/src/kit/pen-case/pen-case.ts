// L'astuccio flottante condiviso (`.pdk`), portato da `PLAN-ui/src/pdf-tools.js` (T19).
// Non conosce né PDF né catalogo testi: riceve testo, stato e callback da chi lo monta.
import type { PenId } from "../../ink/pens";
import { animate } from "../../moto/animate";
import { motionLevel } from "../../moto/level";
import { enter, prepareExit } from "../../moto/presence";
import { iconEl } from "../../ui/icons";
import { openLifetime, type Lifetime } from "../../ui/lifetime";
import { showContextMenu } from "../../ui/menu";
import { FLYOUT_HOLD_MS } from "../tool-rail";
import { usePenCaseIcons } from "./icons";
import { penSwatch } from "./swatch";

export type PenCaseSide = "sinistra" | "basso" | "destra";
export type PenCaseTool =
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
export type PenCaseGroup = "pen" | "hi" | "shape" | "note" | "cover";

export interface PenCaseText {
  readonly toolbar: string;
  readonly move: string;
  readonly sideTitle: string;
  readonly sides: Readonly<Record<PenCaseSide, string>>;
  readonly undo: string;
  readonly redo: string;
  readonly stylePen: string;
  readonly styleColorWidth: string;
  readonly styleColor: string;
  readonly styleNone: string;
  readonly groupColor: string;
  readonly groupWidth: string;
  readonly groupPen: string;
  readonly familyNav: string;
  readonly familyShape: string;
  readonly familyMore: (name: string) => string;
  /// La riga delle penne salvate, il bottone che salva la penna in mano, la voce del menu che
  /// ne toglie una e il nome di quel menu.
  readonly groupSaved: string;
  readonly savePen: string;
  readonly unsavePen: string;
  readonly savedPen: string;
  readonly tools: Readonly<Record<PenCaseTool, string>>;
  readonly pens: Readonly<Record<PenId, string>>;
  readonly colors: Readonly<Record<string, string>>;
}

/// Una penna salvata come la mostra l'astuccio.
export interface PenCaseSavedPen {
  /// Una delle sei penne, o `highlighter` per l'evidenziatore.
  readonly pen: PenId;
  /// Il colore del campione come sta sulla carta (di notte l'inchiostro scuro schiarisce).
  readonly color: string;
  /// Lo spessore, in punti.
  readonly width: number;
  readonly name: string;
  /// Ha la penna, il colore e lo spessore di ciò che si ha in mano.
  readonly pressed: boolean;
}

/// Le penne salvate in fondo alla finestrella della penna e dell'evidenziatore (`pdkSaved`).
export interface PenCaseSaved {
  readonly pens: readonly PenCaseSavedPen[];
  /// Sono già il massimo: «Salva questa penna» è spento.
  readonly full: boolean;
}

export interface PenCaseSnapshot {
  readonly tool: PenCaseTool;
  readonly nav: "hand" | "zoom";
  readonly shape: "rect" | "ellipse" | "line" | "arrow";
  readonly side: PenCaseSide;
  readonly penKind: PenId;
  readonly color: string | null;
  readonly width: number | null;
  readonly group: PenCaseGroup | null;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly writable: boolean;
  /// Il colore della penna e dell'evidenziatore come stanno sulla carta (di
  /// notte l'inchiostro scuro schiarisce): il segno sotto la punta dei loro
  /// bottoni. Senza, i bottoni non lo mostrano.
  readonly trace?: { readonly pen: string; readonly hi: string };
  /// Le penne salvate, per la penna e l'evidenziatore. Senza, la finestrella non ha la loro riga.
  readonly saved?: PenCaseSaved;
}

export interface PenCaseOptions {
  readonly stage: HTMLElement;
  readonly text: PenCaseText;
  readonly read: () => PenCaseSnapshot;
  readonly onTool: (tool: PenCaseTool) => void;
  readonly onSide: (side: PenCaseSide) => void;
  readonly onPenKind: (pen: PenId) => void;
  readonly onColor: (color: string) => void;
  readonly onWidth: (width: number) => void;
  readonly onUndo: () => void;
  readonly onRedo: () => void;
  /// Prende la penna salvata `index`: la penna (o l'evidenziatore), il colore e lo spessore.
  readonly onUseSaved?: (index: number) => void;
  /// Salva la penna in mano; chi la salva dice perché non si può, se non si può.
  readonly onSave?: () => void;
  /// Toglie la penna salvata `index`.
  readonly onUnsave?: (index: number) => void;
  /// `false`: niente famiglie (mano e lente, forme, foglietto, copertura): Seleziona, le quattro
  /// dell'inchiostro e il colore, come l'astuccio dei documenti (`dxkMake` del prototipo).
  readonly families?: false;
  readonly life: Lifetime;
}

export interface PenCaseHandle {
  readonly element: HTMLDivElement;
  paint(): void;
  show(visible: boolean): void;
  closePop(): void;
  /// Riscrive i nomi quando cambia la lingua; una finestrella aperta, coi nomi di prima, si chiude.
  setText(text: PenCaseText): void;
}

export const PDK_FOLD = 532;

const TOOL_ICON: Readonly<Record<PenCaseTool, string>> = {
  select: "cursor",
  hand: "hand",
  zoom: "zoom-in",
  pen: "nib",
  hi: "highlighter",
  eraser: "eraser",
  lasso: "lasso",
  rect: "rect",
  ellipse: "ellipse",
  line: "line",
  arrow: "arrow-up-right",
  note: "sticky",
  cover: "cover",
};

const PEN_ICON: Readonly<Record<PenId, string>> = {
  ballpoint: "pen-biro",
  fountain: "nib",
  brush: "pen-brush",
  marker: "pen-marker",
  pencil: "pencil",
  calligraphy: "pen-calli",
  highlighter: "highlighter",
};

const PEN_KINDS: readonly PenId[] = ["ballpoint", "fountain", "brush", "marker", "pencil", "calligraphy"];
const INK_COLORS = ["#1c1f1e", "#d2332b", "#1f6fd0", "#1d8a4e", "#e07a12", "#7d4cc2"];
const HI_COLORS = ["#ffe45c", "#a8ee9a", "#ffb3d0", "#9fdcff", "#ffc98a"];
const COVER_COLORS = ["carta", "#1c1f1e"];
const NOTE_COLORS = ["giallo", "menta", "rosa", "azzurro", "lilla", "pesca"];
const WIDTHS: Readonly<Record<PenCaseGroup, readonly number[] | null>> = {
  pen: [0.75, 1.25, 2, 3],
  hi: [8, 12, 18],
  shape: [1, 2, 3.5, 6],
  note: null,
  cover: null,
};

const SIDE_ICONS: readonly (readonly [PenCaseSide, string])[] = [
  ["sinistra", "dock-left"],
  ["basso", "dock-bottom"],
  ["destra", "dock-right"],
];

const DRAW_TOOLS: ReadonlySet<string> = new Set([
  "pen", "hi", "eraser", "lasso", "shape", "note", "cover", "style",
]);

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

const SVG_NS = "http://www.w3.org/2000/svg";
/// Il segno sotto la punta: un'onda per la penna, una riga dritta per
/// l'evidenziatore (`pdkTrace` del prototipo).
const TRACE_PATH = {
  pen: "M7.6 20.4c1.9 1.35 3.5-1.35 5.6-.1 1.9 1.15 3.5 1.2 5.6-.3",
  hi: "M10.25 20.6h9.25",
} as const;

/// Il segno del colore che la penna o l'evidenziatore hanno in questo momento,
/// sotto la loro punta nella barra (`pdkTrace` del prototipo).
function makeTrace(kind: "pen" | "hi", pen: PenId, color: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "pdk-tr");
  svg.dataset.k = kind;
  svg.dataset.pen = kind === "hi" ? "highlighter" : pen;
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "20");
  svg.setAttribute("height", "20");
  svg.setAttribute("aria-hidden", "true");
  svg.style.setProperty("--c", color);
  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", TRACE_PATH[kind]);
  svg.append(path);
  return svg;
}

function makeSep(extra = ""): HTMLElement {
  const i = document.createElement("i");
  i.className = extra ? `pdk-sep ${extra}` : "pdk-sep";
  i.setAttribute("aria-hidden", "true");
  return i;
}

function makeBtn(key: string, extra = ""): HTMLButtonElement {
  const b = document.createElement("button");
  b.type = "button";
  b.className = extra ? `pdk-b ${extra}` : "pdk-b";
  b.dataset.pdk = key;
  return b;
}

function makeGroup(children: HTMLElement[], extra = ""): HTMLSpanElement {
  const g = document.createElement("span");
  g.className = extra ? `pdk-g ${extra}` : "pdk-g";
  g.append(...children);
  return g;
}

export function mountPenCase(options: PenCaseOptions): PenCaseHandle {
  const { stage, read, life } = options;
  let { text } = options;
  life.add(usePenCaseIcons());

  const dock = document.createElement("div");
  dock.className = "pdk";
  dock.hidden = true;
  dock.setAttribute("role", "toolbar");
  dock.setAttribute("aria-label", text.toolbar);

  const grip = document.createElement("button");
  grip.type = "button";
  grip.className = "pdk-grip";
  grip.setAttribute("aria-label", text.move);
  grip.setAttribute("aria-haspopup", "dialog");

  const histGroup = makeGroup([makeBtn("undo"), makeBtn("redo")], "pdk-hist");
  const families = options.families !== false;
  const navGroup = makeGroup(families ? [makeBtn("select"), makeBtn("nav", "pdk-fam")] : [makeBtn("select")]);
  const inkGroup = makeGroup([makeBtn("pen"), makeBtn("hi"), makeBtn("eraser"), makeBtn("lasso")]);
  const styleGroup = makeGroup([makeBtn("style", "pdk-style")]);

  dock.append(grip, histGroup, makeSep("pdk-hist"), navGroup, makeSep(), inkGroup, makeSep());
  if (families) {
    dock.append(makeGroup([makeBtn("shape", "pdk-fam"), makeBtn("note"), makeBtn("cover")]), makeSep());
  }
  dock.append(styleGroup);
  stage.append(dock);

  let pop: HTMLDivElement | null = null;
  let popKind: "style" | "side" | "family-nav" | "family-shape" | null = null;
  let popAnchor: HTMLElement | null = null;
  let popOutside: ((e: PointerEvent) => void) | null = null;
  let holdTimer: ReturnType<typeof setTimeout> | null = null;
  let held = false;
  let dragged = false;

  const isFolded = (side: PenCaseSide): boolean => {
    const dim = side === "basso" ? stage.clientWidth : stage.clientHeight;
    return dim > 0 && dim < PDK_FOLD;
  };
  /// Lo strumento che il pulsante delle forme mostra: ripiegata, la barra vi
  /// raccoglie anche la nota e la copertura.
  const shownShape = (snap: PenCaseSnapshot): PenCaseTool =>
    isFolded(snap.side) && (snap.tool === "note" || snap.tool === "cover") ? snap.tool : snap.shape;

  let popLife: Lifetime | null = null;
  const closePop = (): void => {
    if (!pop) return;
    pop.remove();
    pop = null;
    popKind = null;
    if (popAnchor) {
      popAnchor.removeAttribute("aria-expanded");
      popAnchor = null;
    }
    popLife?.close();
    popLife = null;
    popOutside = null;
  };

  const placePop = (el: HTMLElement, anchor: HTMLElement, side: PenCaseSide): void => {
    const s = stage.getBoundingClientRect();
    const dk = dock.getBoundingClientRect();
    const a = anchor.getBoundingClientRect();
    const w = el.offsetWidth || 180;
    const h = el.offsetHeight || 80;
    const x =
      side === "basso"
        ? a.left + a.width / 2 - s.left - w / 2
        : side === "sinistra"
          ? dk.right - s.left + 8
          : dk.left - s.left - 8 - w;
    const y =
      side === "basso"
        ? dk.top - s.top - 8 - h
        : a.top + a.height / 2 - s.top - h / 2;
    el.style.setProperty("left", `${clamp(x, 8, Math.max(8, (s.width || 600) - w - 8))}px`);
    el.style.setProperty("top", `${clamp(y, 8, Math.max(8, (s.height || 400) - h - 8))}px`);
    // Entra con la molla Scatto, dalla parte dell'astuccio (`pdkPlace` del simulatore, pdf-tools.js 157-159).
    if (motionLevel() !== "reduced") {
      const dx = side === "sinistra" ? -6 : side === "destra" ? 6 : 0;
      const dy = side === "basso" ? 6 : 0;
      animate(el, { from: { opacity: 0, x: dx, y: dy, scale: 0.96 }, spring: "snap" });
    }
  };

  // L'astuccio che compare (Modifica, o un lato nuovo) arriva dal suo bordo con la molla Morbida
  // (`pdkEnter` del simulatore, pdf-tools.js 196-199); col moto ridotto c'è e basta.
  const enterDock = (): void => {
    if (motionLevel() === "reduced" || dock.hidden) return;
    const side = read().side;
    const dx = side === "sinistra" ? -14 : side === "destra" ? 14 : 0;
    const dy = side === "basso" ? 14 : 0;
    enter(dock, { from: { opacity: 0, x: dx, y: dy, scale: 0.96 }, spring: "soft" });
  };

  /// La finestrella della penna, dell'evidenziatore o di ciò che ha un colore: i sei tipi di
  /// penna, i colori, gli spessori e, per la penna e l'evidenziatore, le penne salvate
  /// (`pdkPopFill` del prototipo).
  const fillStyle = (el: HTMLElement, snap: PenCaseSnapshot): void => {
    const g = snap.group!;
    el.setAttribute("aria-label", text.groupColor);
    if (g === "pen") {
      const kindsRow = document.createElement("div");
      kindsRow.className = "pdk-row pdk-kinds";
      kindsRow.setAttribute("role", "group");
      kindsRow.setAttribute("aria-label", text.groupPen);
      for (const pk of PEN_KINDS) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "pdk-k";
        b.dataset.pen = pk;
        b.setAttribute("aria-pressed", String(snap.penKind === pk));
        b.setAttribute("aria-label", text.pens[pk]);
        const svg = iconEl(PEN_ICON[pk]);
        if (svg) b.append(svg);
        const dot = document.createElement("i");
        dot.className = "pdk-kd";
        b.append(dot);
        b.addEventListener("click", () => {
          options.onPenKind(pk);
          paint();
          refillStyle(`button[data-pen="${pk}"]`);
        });
        kindsRow.append(b);
      }
      el.append(kindsRow);
    }

    const cols = g === "hi" ? HI_COLORS : g === "cover" ? COVER_COLORS : g === "note" ? NOTE_COLORS : INK_COLORS;
    const colRow = document.createElement("div");
    colRow.className = "pdk-row";
    colRow.setAttribute("role", "group");
    colRow.setAttribute("aria-label", text.groupColor);
    for (const c of cols) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "pdk-c";
      b.dataset.c = c;
      if (g === "note") b.dataset.pn = c;
      else b.style.setProperty("--c", c === "carta" ? "#ffffff" : c);
      b.setAttribute("aria-pressed", String(snap.color === c));
      b.setAttribute("aria-label", text.colors[c] ?? c);
      b.addEventListener("click", () => {
        options.onColor(c);
        paint();
        refillStyle(`[data-c="${c}"]`);
      });
      colRow.append(b);
    }
    el.append(colRow);

    const widths = WIDTHS[g];
    if (widths) {
      const wRow = document.createElement("div");
      wRow.className = "pdk-row";
      wRow.setAttribute("role", "group");
      wRow.setAttribute("aria-label", text.groupWidth);
      for (const s of widths) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "pdk-s";
        b.dataset.s = String(s);
        b.setAttribute("aria-pressed", String(snap.width === s));
        b.setAttribute("aria-label", `${s} pt`);
        const bar = document.createElement("i");
        bar.style.setProperty("height", `${Math.min(14, g === "hi" ? s * 0.8 : Math.max(1, s * 1.5))}px`);
        b.append(bar);
        b.addEventListener("click", () => {
          options.onWidth(s);
          paint();
          refillStyle(`[data-s="${s}"]`);
        });
        wRow.append(b);
      }
      el.append(wRow);
    }
    if ((g === "pen" || g === "hi") && snap.saved) el.append(savedRow(snap.saved));
  };

  /// Ogni scelta riempie di nuovo la finestrella sul posto e rimette il fuoco sul bottone
  /// premuto (`pdkAll` e `back` del prototipo): il tipo di penna scelto, i colori e le penne
  /// salvate premute seguono la mano.
  const refillStyle = (focus: string | null): void => {
    if (!pop || popKind !== "style") return;
    const snap = read();
    if (!snap.group) {
      closePop();
      return;
    }
    pop.replaceChildren();
    fillStyle(pop, snap);
    if (focus) pop.querySelector<HTMLElement>(focus)?.focus({ preventScroll: true });
  };

  /// Le penne salvate, fino al massimo, e in fondo «Salva questa penna» (`pdkSaved`).
  const savedRow = (saved: PenCaseSaved): HTMLElement => {
    const row = document.createElement("div");
    row.className = "pdk-row pdk-saved";
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", text.groupSaved);
    saved.pens.forEach((p, k) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "pdk-k";
      b.dataset.saved = String(k);
      b.setAttribute("aria-pressed", String(p.pressed));
      b.setAttribute("aria-label", p.name);
      b.setAttribute("aria-keyshortcuts", "Delete");
      b.append(penSwatch(p.pen, p.width, p.color));
      b.addEventListener("click", (e) => useSaved(k, e.detail === 0));
      row.append(b);
    });
    const add = document.createElement("button");
    add.type = "button";
    add.className = "pdk-k pdk-add";
    add.dataset.save = "1";
    add.setAttribute("aria-label", text.savePen);
    add.disabled = saved.full;
    const plus = iconEl("plus");
    if (plus) {
      plus.setAttribute("width", "16");
      plus.setAttribute("height", "16");
      add.append(plus);
    }
    add.addEventListener("click", () => {
      options.onSave?.();
      paint();
      refillStyle("[data-save]");
    });
    row.append(add);
    return row;
  };

  /// Prende una penna salvata. Se cambia l'attrezzo (dalla penna all'evidenziatore o il
  /// contrario) la finestrella si riapre per lui dal bottone dello stile (`pdkTake`); il fuoco
  /// resta sulla penna presa.
  const useSaved = (k: number, kb: boolean): void => {
    const before = read().tool;
    options.onUseSaved?.(k);
    paint();
    const focus = `[data-saved="${k}"]`;
    if (read().tool === before) {
      refillStyle(focus);
      return;
    }
    closePop();
    const anchor = dock.querySelector<HTMLElement>('[data-pdk="style"]');
    if (anchor) openPop("style", anchor, kb);
    pop?.querySelector<HTMLElement>(focus)?.focus({ preventScroll: true });
  };

  /// Toglie una penna salvata e porta il fuoco sulla successiva, o su «Salva questa penna».
  const unsave = (k: number): void => {
    options.onUnsave?.(k);
    paint();
    const left = read().saved?.pens.length ?? 0;
    refillStyle(left > 0 ? `[data-saved="${Math.min(k, left - 1)}"]` : "[data-save]");
  };

  const openPop = (
    kind: "style" | "side" | "family-nav" | "family-shape",
    anchor: HTMLElement,
    kb: boolean,
  ): void => {
    if (pop && popKind === kind) {
      closePop();
      return;
    }
    closePop();
    const snap = read();
    if (kind === "style" && !snap.group) return;

    const el = document.createElement("div");
    el.className = "pdk-pop";
    el.dataset.kind = kind;
    el.setAttribute("role", "dialog");

    if (kind === "side") {
      el.setAttribute("aria-label", text.sideTitle);
      const row = document.createElement("div");
      row.className = "pdk-row";
      row.setAttribute("role", "group");
      row.setAttribute("aria-label", text.sideTitle);
      for (const [side, iconName] of SIDE_ICONS) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "pdk-sd";
        b.dataset.side = side;
        b.setAttribute("aria-pressed", String(snap.side === side));
        b.setAttribute("aria-label", text.sides[side]);
        const svg = iconEl(iconName);
        if (svg) b.append(svg);
        b.addEventListener("click", () => {
          const moved = read().side !== side;
          options.onSide(side);
          closePop();
          paint();
          if (moved) enterDock();
        });
        row.append(b);
      }
      el.append(row);
    } else if (kind === "family-nav" || kind === "family-shape") {
      const items: PenCaseTool[] =
        kind === "family-nav"
          ? ["hand", "zoom"]
          : ["rect", "ellipse", "line", "arrow", ...(isFolded(snap.side) ? (["note", "cover"] as PenCaseTool[]) : [])];
      el.setAttribute("aria-label", kind === "family-nav" ? text.familyNav : text.familyShape);
      const row = document.createElement("div");
      row.className = "pdk-row";
      row.setAttribute("role", "group");
      for (const tool of items) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "pdk-k";
        b.dataset.famTool = tool;
        b.setAttribute("aria-pressed", String(snap.tool === tool));
        b.setAttribute("aria-label", text.tools[tool]);
        const svg = iconEl(TOOL_ICON[tool]);
        if (svg) b.append(svg);
        b.addEventListener("click", () => {
          options.onTool(tool);
          closePop();
          paint();
        });
        row.append(b);
      }
      el.append(row);
    } else {
      fillStyle(el, snap);
    }

    el.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        closePop();
        anchor.focus({ preventScroll: true });
        return;
      }
      // Canc (o il tasto che torna indietro) toglie la penna salvata col fuoco.
      const saved = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-saved]");
      if (saved && (e.key === "Delete" || e.key === "Backspace")) {
        e.preventDefault();
        e.stopPropagation();
        unsave(Number(saved.dataset.saved));
      }
    });
    // Il tasto destro su una penna salvata: il menu che la toglie.
    el.addEventListener("contextmenu", (e) => {
      const saved = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-saved]");
      if (!saved) return;
      e.preventDefault();
      const k = Number(saved.dataset.saved);
      showContextMenu(saved, [{ label: text.unsavePen, icon: "trash", danger: true, run: () => unsave(k) }], { label: text.savedPen });
    });

    pop = el;
    popKind = kind;
    popAnchor = anchor;
    anchor.setAttribute("aria-expanded", "true");
    stage.append(el);
    placePop(el, anchor, snap.side);

    popOutside = (e: PointerEvent) => {
      const node = e.target as Node | null;
      // Il menu di una penna salvata sta fuori dalla finestrella, ma è suo.
      if (node instanceof Element && node.closest('[role="menu"]')) return;
      if (node && !el.contains(node) && !anchor.contains(node)) closePop();
    };
    popLife = openLifetime();
    popLife.listen(window, "pointerdown", popOutside, { capture: true });

    if (kb) {
      const focusTarget = el.querySelector<HTMLElement>('[aria-pressed="true"], button');
      focusTarget?.focus({ preventScroll: true });
    }
  };

  const paint = (): void => {
    const snap = read();
    dock.dataset.side = snap.side;
    for (const btn of dock.querySelectorAll<HTMLButtonElement>("[data-pdk]")) {
      const key = btn.dataset.pdk ?? "";
      btn.replaceChildren();
      if (key === "undo" || key === "redo") {
        const svg = iconEl(key);
        if (svg) btn.append(svg);
        btn.setAttribute("aria-label", key === "undo" ? text.undo : text.redo);
        btn.disabled = key === "undo" ? !snap.canUndo : !snap.canRedo;
      } else if (key === "style") {
        const dot = document.createElement("i");
        dot.className = snap.group === "note" ? "pdk-dot pdk-leaf" : "pdk-dot";
        if (snap.group === "note" && snap.color) {
          dot.dataset.pn = snap.color;
        } else if (snap.color) {
          dot.style.setProperty("--c", snap.color === "carta" ? "#ffffff" : snap.color);
        }
        btn.append(dot);
        btn.disabled = !snap.group || !snap.writable;
        btn.setAttribute(
          "aria-label",
          snap.group === "pen"
            ? text.stylePen
            : snap.group && WIDTHS[snap.group]
              ? text.styleColorWidth
              : snap.group
                ? text.styleColor
                : text.styleNone,
        );
      } else {
        const fam = key === "nav" || key === "shape";
        const tool: PenCaseTool =
          key === "nav"
            ? snap.nav
            : key === "shape"
              ? shownShape(snap)
              : (key as PenCaseTool);
        const iconName = tool === "pen" ? PEN_ICON[snap.penKind] : TOOL_ICON[tool];
        if (snap.trace && (key === "pen" || key === "hi")) {
          btn.append(makeTrace(key, snap.penKind, snap.trace[key]));
        }
        const svg = iconEl(iconName);
        if (svg) btn.append(svg);
        if (fam) {
          const more = document.createElement("i");
          more.className = "pdk-more";
          btn.append(more);
          btn.setAttribute("aria-haspopup", "menu");
          btn.setAttribute("aria-label", text.familyMore(text.tools[tool]));
        } else {
          btn.setAttribute("aria-label", text.tools[tool]);
        }
        btn.setAttribute("aria-pressed", String(snap.tool === tool));
        btn.disabled = !snap.writable && DRAW_TOOLS.has(key);
      }
    }
  };

  // Clic sulla barra
  const onClick = (e: MouseEvent): void => {
    const target = e.target as HTMLElement | null;
    if (target?.closest(".pdk-grip")) {
      if (dragged) {
        dragged = false;
        return;
      }
      openPop("side", grip, e.detail === 0);
      return;
    }
    const btn = target?.closest<HTMLButtonElement>("[data-pdk]");
    if (!btn || btn.disabled) return;
    if (held) {
      held = false;
      return;
    }
    const key = btn.dataset.pdk ?? "";
    const snap = read();
    const kb = e.detail === 0;
    if (key === "undo") {
      options.onUndo();
    } else if (key === "redo") {
      options.onRedo();
    } else if (key === "style") {
      openPop("style", btn, kb);
    } else if (key === "nav" || key === "shape") {
      const shown = key === "nav" ? snap.nav : shownShape(snap);
      if (snap.tool === shown) {
        openPop(key === "nav" ? "family-nav" : "family-shape", btn, kb);
      } else {
        options.onTool(shown);
        closePop();
        paint();
      }
    } else if (snap.tool === key && (key === "pen" || key === "hi" || key === "note" || key === "cover")) {
      openPop("style", btn, kb);
    } else {
      options.onTool(key as PenCaseTool);
      closePop();
      paint();
    }
  };

  // Pressione lunga (FLYOUT_HOLD_MS) e tasto destro sulle famiglie
  const onPointerDown = (e: PointerEvent): void => {
    const target = e.target as HTMLElement | null;
    if (target?.closest(".pdk-grip") && e.button === 0) {
      dragged = false;
      const x0 = e.clientX;
      const y0 = e.clientY;
      const onMove = (m: PointerEvent): void => {
        if (!dragged && Math.hypot(m.clientX - x0, m.clientY - y0) < 5) return;
        dragged = true;
        closePop();
        dock.dataset.drag = "";
        const s = stage.getBoundingClientRect();
        const f = s.width > 0 ? (m.clientX - s.left) / s.width : 0.5;
        const side: PenCaseSide = f < 0.25 ? "sinistra" : f > 0.75 ? "destra" : "basso";
        options.onSide(side);
        paint();
      };
      const onUp = (): void => {
        grip.removeEventListener("pointermove", onMove);
        grip.removeEventListener("pointerup", onUp);
        grip.removeEventListener("pointercancel", onUp);
        delete dock.dataset.drag;
      };
      try {
        grip.setPointerCapture(e.pointerId);
      } catch {
        // Test environment
      }
      grip.addEventListener("pointermove", onMove);
      grip.addEventListener("pointerup", onUp);
      grip.addEventListener("pointercancel", onUp);
      return;
    }

    const famBtn = target?.closest<HTMLButtonElement>(".pdk-fam");
    if (!famBtn || e.button !== 0) return;
    held = false;
    if (holdTimer !== null) clearTimeout(holdTimer);
    holdTimer = setTimeout(() => {
      holdTimer = null;
      held = true;
      const k = famBtn.dataset.pdk === "nav" ? "family-nav" : "family-shape";
      openPop(k, famBtn, false);
    }, FLYOUT_HOLD_MS);
    const cancelHold = (): void => {
      if (holdTimer !== null) {
        clearTimeout(holdTimer);
        holdTimer = null;
      }
      famBtn.removeEventListener("pointerup", cancelHold);
      famBtn.removeEventListener("pointercancel", cancelHold);
      famBtn.removeEventListener("pointerleave", cancelHold);
    };
    famBtn.addEventListener("pointerup", cancelHold);
    famBtn.addEventListener("pointercancel", cancelHold);
    famBtn.addEventListener("pointerleave", cancelHold);
  };

  const onContextMenu = (e: MouseEvent): void => {
    const famBtn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>(".pdk-fam");
    if (!famBtn) return;
    e.preventDefault();
    const k = famBtn.dataset.pdk === "nav" ? "family-nav" : "family-shape";
    openPop(k, famBtn, false);
  };

  dock.addEventListener("click", onClick);
  dock.addEventListener("pointerdown", onPointerDown);
  dock.addEventListener("contextmenu", onContextMenu);

  life.add(() => {
    if (holdTimer !== null) clearTimeout(holdTimer);
    closePop();
    dock.removeEventListener("click", onClick);
    dock.removeEventListener("pointerdown", onPointerDown);
    dock.removeEventListener("contextmenu", onContextMenu);
    dock.remove();
  });

  paint();

  return {
    element: dock,
    paint,
    show(visible: boolean) {
      const was = !dock.hidden;
      if (!visible) {
        closePop();
        // In Lettura l'astuccio sfuma in 110 ms (`pdkMode` del simulatore, pdf-tools.js 640): sfuma la
        // sua immagine, mentre il vero è già nascosto e non si preme più.
        const ghost = was ? prepareExit(dock) : null;
        dock.hidden = true;
        ghost?.play({ to: { opacity: 0 }, duration: 110, easing: "cubic-bezier(0.25, 0.1, 0.25, 1)" });
        return;
      }
      dock.hidden = false;
      paint();
      if (!was) enterDock();
    },
    closePop,
    setText(next: PenCaseText) {
      text = next;
      closePop();
      dock.setAttribute("aria-label", text.toolbar);
      grip.setAttribute("aria-label", text.move);
      paint();
    },
  };
}
