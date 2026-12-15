import { DURATION, animate } from "../../../../moto";
import { iconEl } from "../../../../ui/icons";
import { openLifetime, type Lifetime } from "../../../../ui/lifetime";
import { attachTooltip } from "../../../../ui/tooltip";
import { COMANDO_CONVERTI_PUNTI, COMANDO_TOGLI_PUNTI, comandoSuiPunti, puntiScelti } from "../../motore/comando-punti";
import { t } from "../../strings";
import { barrettaSpot, type ScreenBox } from "../bar";
import type { EditorContext } from "./context";

/// Un pulsante della barretta per il catalogo dei comandi (la ricerca e il
/// radiale): c'è finché si vede.
export interface BarrettaCommand {
  readonly id: string;
  readonly label: string;
  readonly icon: string;
  readonly hint: string | null;
  readonly disabled: boolean;
  readonly run: () => void;
}

export interface BarrettaHandle {
  readonly element: HTMLElement;
  /// I pulsanti che si vedono adesso, «Altro» escluso; vuoto se è nascosta.
  commands(): readonly BarrettaCommand[];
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

/// Il tasto dei pulsanti che ne hanno uno, come nel menu della selezione.
const BARRETTA_HINT: Partial<Record<BarrettaButtonId, string>> = {
  dup: "Mod-d",
  del: "Delete",
};

/// Ciò che la barretta non deve coprire, in pixel di `host`: gli strumenti
/// che galleggiano sulla tavola (la barra fluttuante e la sua fila dei
/// preferiti, o la colonna), come `hitsDock` di `svxBarPaint`.
function obstaclesOf(host: HTMLElement): ScreenBox[] {
  const root = host.closest(".draw-editor") ?? host;
  const base = host.getBoundingClientRect();
  const out: ScreenBox[] = [];
  for (const dock of root.querySelectorAll<HTMLElement>(".pdk, .draw-rail")) {
    if (dock.hidden || dock.closest("[hidden]") !== null) continue;
    const r = dock.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    out.push({ x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height });
  }
  return out;
}

/// Monta la barretta contestuale del Semplice sopra la scelta (Piano 8 T13,
/// `barrettaEntries` + `barSpotAbove`). Nel Completo resta nascosta (`draw-arrange`).
///
/// Un pulsante che adesso non vale resta raggiungibile (`aria-disabled`): il
/// suggerimento dice perché, e premuto lo dice a chi ascolta, come la fila dei
/// punti (`opzioni-punto.ts`). Il simulatore lo spegne con `disabled`, che
/// toglie anche il suggerimento: il perché non si vedrebbe mai.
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
      case "smooth":
      case "corner":
        void comandoSuiPunti(ctx, COMANDO_CONVERTI_PUNTI, { to: id });
        return;
      case "rem":
        void comandoSuiPunti(ctx, COMANDO_TOGLI_PUNTI, {});
        return;
    }
  };

  let sig = "";
  /// I pulsanti di adesso, per il catalogo dei comandi.
  let shown: BarrettaCommand[] = [];
  /// Gli smontaggi dei suggerimenti dei pulsanti di adesso.
  let tips: (() => void)[] = [];
  const dropTips = (): void => {
    for (const drop of tips) drop();
    tips = [];
  };
  life.add(dropTips);
  /// Lo stato dello strumento cambia i punti scelti, e con loro i pulsanti: la
  /// barretta si rifà con l'ultima scelta e l'ultima area.
  let last: { box: ScreenBox | null; area: ScreenBox } | null = null;
  let listening = false;

  const sync = (selectionBox: ScreenBox | null, area: ScreenBox): void => {
    last = { box: selectionBox, area };
    if (!listening && ctx.ascoltaStati) {
      listening = true;
      life.add(ctx.ascoltaStati(() => {
        if (last !== null && !life.closed) sync(last.box, last.area);
      }));
    }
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
      selectedNodesCount: puntiScelti(ctx).length,
      // Il motore non dice se il punto scelto è curvo o spigolo: come il
      // simulatore senza tipo (`svxSelKind` nullo), si offre «Rendi curvo».
      activeNodeKind: null,
    };

    const entries = barrettaEntries(input);
    const was = el.hidden;
    el.hidden = entries.length === 0 || selectionBox === null;
    if (el.hidden) {
      shown = [];
      return;
    }

    const nextSig = entries.map((e) => (e === "|" ? "|" : `${e.id}:${e.label}:${e.disabledReason ?? ""}`)).join(",");
    if (nextSig !== sig) {
      sig = nextSig;
      dropTips();
      shown = [];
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
        if (entry.hasMenu) btn.setAttribute("aria-haspopup", "menu");
        const why = entry.disabled ? (entry.disabledReason ?? "") : "";
        if (entry.disabled) btn.setAttribute("aria-disabled", "true");
        // Il bottone con la parola la dice già: niente suggerimento uguale.
        if (!entry.textButton || why !== "") tips.push(attachTooltip(btn, entry.label, why === "" ? undefined : { lunga: why }));
        const ico = iconEl(BARRETTA_ICON_FALLBACK[entry.id]);
        if (ico) btn.append(ico);
        if (entry.textButton) {
          const span = doc.createElement("span");
          span.textContent = entry.label;
          btn.append(span);
        }
        const press = (): void => {
          if (entry.disabled) {
            if (why !== "") ctx.announce(`${entry.label}: ${why}`);
            return;
          }
          runAction(entry.id, btn);
        };
        btn.addEventListener("click", press);
        if (entry.id !== "more") {
          shown.push({ id: `draw.barretta.${entry.id}`, label: entry.label, icon: BARRETTA_ICON_FALLBACK[entry.id], hint: BARRETTA_HINT[entry.id] ?? null, disabled: entry.disabled === true, run: press });
        }
        frag.append(btn);
      }
      el.replaceChildren(frag);
    }

    if (!selectionBox) return;
    const size = { w: el.offsetWidth || 220, h: el.offsetHeight || 42 };
    const spot = barrettaSpot(selectionBox, size, area, { nodesMode: input.nodesMode, obstacles: obstaclesOf(host) });
    // In `left` e `top`, come `svxBarPaint`: il `transform` resta libero per
    // l'entrata.
    el.style.left = `${spot.x}px`;
    el.style.top = `${spot.y}px`;
    // Entra salendo di 4 px in 140 ms (`svg-modi.js` 588); col moto ridotto
    // compare subito, come il simulatore (niente corsa nemmeno d'opacità).
    if (was) animate(el, { from: { opacity: 0, y: 4 }, duration: DURATION.swap, easing: "ease-out", whenReduced: "none", lifetime: life });
  };

  life.add(() => el.remove());

  return {
    element: el,
    commands: () => (el.hidden ? [] : shown),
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
  /// Perché è spento, detto a chi disegna (suggerimento e annuncio).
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
    const why = input.readOnly
      ? t("draw.cornice.barretta.why.read_only")
      : (input.selectedNodesCount ?? 0) === 0
        ? t("draw.cornice.barretta.why.no_point")
        : undefined;
    const none = why !== undefined;
    const isCorner = input.activeNodeKind !== "smooth";
    return [
      {
        id: isCorner ? "smooth" : "corner",
        icon: isCorner ? "svx-smooth" : "svx-corner",
        label: t(isCorner ? "draw.cornice.barretta.smooth" : "draw.cornice.barretta.corner"),
        disabled: none,
        disabledReason: why,
      },
      {
        id: "rem",
        icon: "minus",
        label: t("draw.cornice.barretta.remove_point"),
        disabled: none,
        disabledReason: why,
      },
      "|",
      {
        id: "done",
        icon: "check",
        label: t("draw.cornice.barretta.done"),
        textButton: true,
      },
    ];
  }

  const out: BarrettaEntry[] = [];
  const readOnlyWhy = input.readOnly ? t("draw.cornice.barretta.why.read_only") : undefined;
  const mutDisabled = input.readOnly || input.locked;
  const mutReason = readOnlyWhy ?? (input.locked ? t("draw.cornice.barretta.why.locked") : undefined);

  if (input.selectionCount === 1 && input.singleEditableShape && !input.locked) {
    out.push({ id: "nodes", icon: "svx-direct", label: t("draw.cornice.barretta.nodes"), disabled: input.readOnly, disabledReason: readOnlyWhy });
  }
  if (input.selectionCount === 1 && input.singleText && !input.locked) {
    out.push({ id: "text", icon: "text", label: t("draw.cornice.barretta.text"), disabled: input.readOnly, disabledReason: readOnlyWhy });
  }

  out.push(
    { id: "dup", icon: "svx-dup", label: t("draw.cornice.barretta.duplicate"), disabled: mutDisabled, disabledReason: mutReason },
    { id: "rot", icon: "svx-rot", label: t("draw.cornice.barretta.rotate90"), disabled: mutDisabled, disabledReason: mutReason },
    input.locked
      ? { id: "unlock", icon: "unlock", label: t("draw.cornice.barretta.unlock"), disabled: input.readOnly, disabledReason: readOnlyWhy }
      : { id: "lock", icon: "lock", label: t("draw.cornice.barretta.lock"), disabled: input.readOnly, disabledReason: readOnlyWhy },
    { id: "del", icon: "trash", label: t("draw.cornice.barretta.delete"), disabled: mutDisabled, disabledReason: mutReason },
    "|",
    { id: "more", icon: "more", label: t("draw.cornice.barretta.more"), hasMenu: true },
  );
  return out;
}
