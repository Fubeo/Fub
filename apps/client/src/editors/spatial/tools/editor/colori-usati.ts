// Colori usati nel disegno (con conteggio separato riempimenti/contorni) e
// ricolorazione globale in un passo solo della cronologia (`PLAN.md` Piano 8 T15).
// Modulo puro, senza DOM: memorizza i conteggi per revisione del `DocumentModel`.

import type { Role } from "../../scene/analysis";
import { elementChildren, type ContainerNode, type DocumentModel, type ElementPart } from "../../scene/model";
import type { Op } from "../../scene/ops";
import { Plan, plainAttributes } from "../arrange";
import type { NewIds } from "../edit";
import { FILLED, INKED, OUTLINED, paintText } from "../look";
import type { UsedColor } from "../swatches";

export const COLORI_USATI_DESIGN_MAX = 8;
export const COLORI_USATI_PICKER_MAX = 12;

export interface ColoriUsatiEntry extends UsedColor {
  readonly color: string;
  readonly uses: number;
  readonly fills: number;
  readonly strokes: number;
}

export interface RecolorResult {
  readonly ops: readonly Op[];
  readonly changed: number;
  readonly lockedSkipped: number;
}

const NOT_DRAWN: ReadonlySet<Role> = new Set(["defs", "title", "desc", "paper", "board", "resource"]);

interface MutableCounts {
  uses: number;
  fills: number;
  strokes: number;
}

const cacheByModel = new WeakMap<DocumentModel, readonly ColoriUsatiEntry[]>();

/// Normalizza un valore colore CSS/SVG in `#rrggbb` minuscolo; restituisce `null`
/// per `none`, `currentColor`, `url(...)` o valori non riconosciuti.
export function normalizzaColoreHex(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toLowerCase() === "none" || trimmed.toLowerCase() === "currentcolor") {
    return null;
  }
  const normalized = paintText(trimmed);
  if (!normalized.startsWith("#") || normalized.length !== 7) return null;
  return normalized.toLowerCase();
}

function collectAllColors(model: DocumentModel): readonly ColoriUsatiEntry[] {
  const cached = cacheByModel.get(model);
  if (cached !== undefined) return cached;

  const counts = new Map<string, MutableCounts>();
  const bump = (hex: string, channel: "fill" | "stroke") => {
    let entry = counts.get(hex);
    if (!entry) {
      entry = { uses: 0, fills: 0, strokes: 0 };
      counts.set(hex, entry);
    }
    if (channel === "fill") entry.fills += 1;
    else entry.strokes += 1;
  };

  const walk = (container: ContainerNode, inheritedFill: string | null, inheritedStroke: string | null): void => {
    for (const child of elementChildren(container)) {
      const details = child.details;
      if (!details || NOT_DRAWN.has(details.role)) continue;
      const attrs = plainAttributes(child);
      const rawFill = attrs.get("fill");
      const rawStroke = attrs.get("stroke");
      const nextFill = rawFill !== undefined ? normalizzaColoreHex(rawFill) : inheritedFill;
      const nextStroke = rawStroke !== undefined ? normalizzaColoreHex(rawStroke) : inheritedStroke;

      if (child.kind === "container") {
        walk(child, nextFill, nextStroke);
        continue;
      }

      const role = details.role;
      const seenOnEl = new Set<string>();
      const hasFill = role === "text" || FILLED.has(role) || INKED.has(role);
      const hasStroke = OUTLINED.has(role);

      if (hasFill && nextFill !== null) {
        bump(nextFill, "fill");
        seenOnEl.add(nextFill);
      }
      if (hasStroke && nextStroke !== null) {
        bump(nextStroke, "stroke");
        seenOnEl.add(nextStroke);
      }
      for (const hex of seenOnEl) {
        counts.get(hex)!.uses += 1;
      }
    }
  };

  const rootAttrs = plainAttributes(model.root);
  walk(
    model.root,
    normalizzaColoreHex(rootAttrs.get("fill")),
    normalizzaColoreHex(rootAttrs.get("stroke")),
  );

  const list: ColoriUsatiEntry[] = [...counts.entries()].map(([color, c]) => ({
    color,
    uses: c.uses,
    fills: c.fills,
    strokes: c.strokes,
  }));
  list.sort((a, b) => b.uses - a.uses);
  cacheByModel.set(model, list);
  return list;
}

/// I colori scritti nel disegno (esclusi `none`, `currentColor` e campioni),
/// ordinati dal più usato con conteggio separato di riempimenti e contorni.
export function coloriUsatiNelDisegno(
  model: DocumentModel,
  limit = COLORI_USATI_DESIGN_MAX,
): readonly ColoriUsatiEntry[] {
  const all = collectAllColors(model);
  return limit > 0 ? all.slice(0, limit) : all;
}

/// Produce in un solo `Plan` le operazioni `set` che sostituiscono ogni
/// riempimento e contorno scritto con `fromColor` nel nuovo `toColor`,
/// saltando gli oggetti (o livelli/gruppi) bloccati.
export function ricoloraColoreOps(
  model: DocumentModel,
  fromColor: string,
  toColor: string,
  ids: NewIds,
): RecolorResult {
  const fromHex = normalizzaColoreHex(fromColor);
  const toHex = normalizzaColoreHex(toColor);
  if (fromHex === null || toHex === null || fromHex === toHex) {
    return { ops: [], changed: 0, lockedSkipped: 0 };
  }

  const plan = new Plan(model, ids);
  let changed = 0;
  let lockedSkipped = 0;

  const visit = (node: ElementPart, locked: boolean): void => {
    const details = node.details;
    if (!details || NOT_DRAWN.has(details.role)) return;
    const isLocked = locked || details.locked === true;
    const attrs = plainAttributes(node);
    const patch: Record<string, string> = {};

    for (const channel of ["fill", "stroke"] as const) {
      const raw = attrs.get(channel);
      if (raw === undefined) continue;
      if (normalizzaColoreHex(raw) !== fromHex) continue;
      if (isLocked) {
        lockedSkipped += 1;
      } else {
        patch[channel] = toHex;
        changed += 1;
      }
    }

    if (Object.keys(patch).length > 0) {
      const id = plan.idOf(node, details.role === "layer" ? "layer" : "object");
      plan.ops.push({ op: "set", id, attrs: patch });
    }

    if (node.kind === "container") {
      for (const child of elementChildren(node)) {
        visit(child, isLocked);
      }
    }
  };

  for (const child of elementChildren(model.root)) {
    visit(child, false);
  }

  return {
    ops: plan.finish([]).ops,
    changed,
    lockedSkipped,
  };
}
