import { iconEl } from "../../../../ui/icons";
import { openLifetime, type Lifetime } from "../../../../ui/lifetime";
import { t } from "../../strings";
import { barrettaSpot, type ScreenBox } from "../bar";
import type { EditorContext } from "./context";

export interface BarrettaHandle {
  readonly element: HTMLElement;
  sync(selectionBox: ScreenBox | null, area: ScreenBox): void;
  destroy(): void;
}

const BARRETTA_ICON_FALLBACK: Readonly<Record<BarrettaButtonId, string>> = {
  nodes: "draw-direct-select",
  text: "draw-text",
  dup: "draw-duplicate",
  rot: "draw-rotate",
  lock: "draw-lock",
  unlock: "draw-lock",
  del: "trash",
  more: "draw-more",
  smooth: "draw-point-smooth",
  corner: "draw-point-corner",
  rem: "draw-point-delete",
  done: "check",
};

/// Monta la barretta contestuale del Semplice sopra la scelta (Piano 8 T13,
/// `barrettaEntries` + `barSpotAbove`). Nel Completo resta nascosta (`draw-arrange`).
export function createBarretta(host: HTMLElement, ctx: EditorContext, lifetime: Lifetime): BarrettaHandle {
  const life = openLifetime();
  lifetime.add(() => life.close());
  const doc = host.ownerDocument;
  const el = doc.createElement("div");
  el.className = "draw-barretta";
  el.setAttribute("role", "group");
  el.setAttribute("aria-label", t("draw.cornice.barretta.label"));
  el.hidden = true;
  host.append(el);

  const runAction = (id: BarrettaButtonId, trigger: HTMLButtonElement): void => {
    switch (id) {
      case "dup":
        ctx.duplicateSelection();
        return;
      case "rot":
        ctx.rotateSelection(90);
        return;
      case "lock":
      case "unlock":
        ctx.flagSelection("locked");
        return;
      case "del":
        ctx.deleteSelection();
        return;
      case "nodes":
        ctx.sceltaMotore?.("directSelection");
        return;
      case "text":
        ctx.setTool("text");
        return;
      case "done":
        ctx.setTool("select");
        return;
      case "more":
        ctx.openMenu(trigger, ctx.selectionItems());
        return;
      default:
        return;
    }
  };

  let sig = "";

  const sync = (selectionBox: ScreenBox | null, area: ScreenBox): void => {
    const units = ctx.selectedUnits();
    const single = units.length === 1 ? units[0]! : null;
    const input: BarrettaInput = {
      workspace: ctx.workspace,
      mode: ctx.editable() ? "draw" : "read",
      tool: ctx.tool,
      healthy: ctx.engine.model !== null,
      dragging: ctx.current !== null || ctx.pressed !== null || ctx.zooming,
      selectionCount: units.length,
      singleEditableShape: single !== null && single.role !== "text" && single.role !== "group" && single.role !== "image",
      singleText: single !== null && single.role === "text",
      locked: units.length > 0 && units.every((u) => u.node.details?.locked === true),
      readOnly: !ctx.editable(),
      nodesMode: ctx.motoreTool === "directSelection",
    };

    const entries = barrettaEntries(input);
    el.hidden = entries.length === 0 || selectionBox === null;
    if (el.hidden) return;

    const nextSig = entries.map((e) => (e === "|" ? "|" : `${e.id}:${e.disabled ? 1 : 0}`)).join(",");
    if (nextSig !== sig) {
      sig = nextSig;
      const frag = doc.createDocumentFragment();
      for (const entry of entries) {
        if (entry === "|") {
          const sep = doc.createElement("i");
          sep.className = "draw-barretta-sep";
          sep.setAttribute("aria-hidden", "true");
          frag.append(sep);
          continue;
        }
        const btn = doc.createElement("button");
        btn.type = "button";
        btn.className = entry.textButton ? "draw-barretta-btn draw-barretta-text" : "draw-barretta-btn";
        btn.dataset.barretta = entry.id;
        btn.setAttribute("aria-label", entry.label);
        btn.title = entry.label;
        if (entry.hasMenu) btn.setAttribute("aria-haspopup", "menu");
        if (entry.disabled) btn.disabled = true;
        const ico = iconEl(BARRETTA_ICON_FALLBACK[entry.id]);
        if (ico) btn.append(ico);
        if (entry.textButton) {
          const span = doc.createElement("span");
          span.textContent = entry.label;
          btn.append(span);
        }
        btn.addEventListener("click", () => runAction(entry.id, btn));
        frag.append(btn);
      }
      el.replaceChildren(frag);
    }

    if (!selectionBox) return;
    const size = { w: el.offsetWidth || 220, h: el.offsetHeight || 42 };
    const spot = barrettaSpot(selectionBox, size, area, { nodesMode: input.nodesMode });
    el.style.transform = `translate(${spot.x}px, ${spot.y}px)`;
  };

  life.add(() => el.remove());

  return {
    element: el,
    sync,
    destroy() {
      life.close();
    },
  };
}

// decide in modo puro (senza DOM) quali pulsanti mostrare dalla scelta e dallo
// strumento, fedele a `PLAN-ui/sorgenti/svg-modi.js` 559–574 (`svxBarPaint`).

export type BarrettaButtonId =
  | "nodes"
  | "text"
  | "dup"
  | "rot"
  | "lock"
  | "unlock"
  | "del"
  | "more"
  | "smooth"
  | "corner"
  | "rem"
  | "done";

export interface BarrettaButton {
  readonly id: BarrettaButtonId;
  readonly icon: string;
  readonly label: string;
  readonly textButton?: true;
  readonly disabled?: boolean;
  readonly disabledReason?: string;
  readonly hasMenu?: true;
}

export type BarrettaEntry = BarrettaButton | "|";

export interface BarrettaInput {
  readonly workspace: "simple" | "full";
  readonly mode: "draw" | "read";
  readonly tool: string;
  readonly healthy: boolean;
  readonly dragging: boolean;
  readonly selectionCount: number;
  readonly singleEditableShape: boolean;
  readonly singleText: boolean;
  readonly locked: boolean;
  readonly readOnly: boolean;
  readonly nodesMode: boolean;
  readonly selectedNodesCount?: number;
  readonly activeNodeKind?: "corner" | "smooth" | null;
}

export function barrettaVisible(input: BarrettaInput): boolean {
  if (input.workspace !== "simple" || input.mode !== "draw" || !input.healthy || input.dragging) return false;
  if (input.selectionCount < 1) return false;
  return input.tool === "select" || input.nodesMode;
}

export function barrettaEntries(input: BarrettaInput): readonly BarrettaEntry[] {
  if (!barrettaVisible(input)) return [];

  if (input.nodesMode) {
    const none = (input.selectedNodesCount ?? 0) === 0 || input.readOnly;
    const isCorner = input.activeNodeKind !== "smooth";
    return [
      {
        id: isCorner ? "smooth" : "corner",
        icon: isCorner ? "svx-smooth" : "svx-corner",
        label: isCorner ? "Rendi curvo" : "Rendi spigolo",
        disabled: none,
      },
      {
        id: "rem",
        icon: "minus",
        label: "Togli il punto",
        disabled: none,
      },
      "|",
      {
        id: "done",
        icon: "check",
        label: "Fine",
        textButton: true,
      },
    ];
  }

  const out: BarrettaEntry[] = [];
  const mutDisabled = input.readOnly || input.locked;
  const mutReason = input.readOnly ? "read-only" : input.locked ? "locked" : undefined;

  if (input.selectionCount === 1 && input.singleEditableShape && !input.locked) {
    out.push({ id: "nodes", icon: "svx-direct", label: "Punti", disabled: input.readOnly, disabledReason: input.readOnly ? "read-only" : undefined });
  }
  if (input.selectionCount === 1 && input.singleText && !input.locked) {
    out.push({ id: "text", icon: "text", label: "Scrivi", disabled: input.readOnly, disabledReason: input.readOnly ? "read-only" : undefined });
  }

  out.push(
    { id: "dup", icon: "svx-dup", label: "Duplica", disabled: mutDisabled, disabledReason: mutReason },
    { id: "rot", icon: "svx-rot", label: "Ruota di 90°", disabled: mutDisabled, disabledReason: mutReason },
    input.locked
      ? { id: "unlock", icon: "unlock", label: "Sblocca", disabled: input.readOnly, disabledReason: input.readOnly ? "read-only" : undefined }
      : { id: "lock", icon: "lock", label: "Blocca", disabled: input.readOnly, disabledReason: input.readOnly ? "read-only" : undefined },
    { id: "del", icon: "trash", label: "Elimina", disabled: mutDisabled, disabledReason: mutReason },
    "|",
    { id: "more", icon: "more", label: "Altro", hasMenu: true },
  );
  return out;
}
