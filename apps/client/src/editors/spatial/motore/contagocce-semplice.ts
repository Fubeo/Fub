// Il contagocce del Semplice (Piano 8 T4, regola di `svzDrop`, `svg-v27.js` 722):
// legge riempimento, contorno e spessore dall'oggetto visibile più in alto sotto
// il clic; con una selezione e clic fuori applica lo stile alla selezione in un
// passo; altrimenti aggiorna lo stile con cui si disegna. Dopo il clic resta
// scelto il contagocce.

import type { Point } from "../scene/matrix";
import type { ContainerNode, DocumentModel, ElementPart } from "../scene/model";
import { t } from "../strings";
import { plainAttributes } from "../tools/arrange";
import type { SceneIndex, Unit } from "../tools/hit";
import { lookOf } from "../tools/look";
import { customColor } from "../tools/palette";

export type EyedropperFillMode = "empty" | "solid";

export interface EyedropperSample {
  readonly unit: Unit;
  readonly fill: string | "none";
  readonly stroke: string | "none";
  readonly strokeWidth: number | null;
}

export interface EyedropperApplyTarget {
  readonly selection: readonly string[];
  readonly isInsideSelection: (unit: Unit) => boolean;
  readonly applyToSelection: (sample: EyedropperSample) => void;
  readonly applyToDrawingStyle: (style: { readonly color: string | null; readonly fillMode: EyedropperFillMode; readonly strokeWidth: number | null }) => void;
  readonly announce: (message: string) => void;
}

export type EyedropperOutcome = "empty" | "applied-to-selection" | "picked-for-style";

function resolveInheritedColor(node: ElementPart, textColor: string): string {
  let cursor: ElementPart | ContainerNode | null = node;
  while (cursor !== null) {
    const attrs = plainAttributes(cursor);
    const color = attrs.get("color");
    if (color) {
      const normalized = customColor(color);
      if (normalized) return normalized;
    }
    cursor = cursor.parent;
  }
  return customColor(textColor) ?? "#000000";
}

export function normalizeEyedropperPaint(raw: string | null, node: ElementPart, textColor = "#000000"): string | "none" {
  if (raw === null) return "none";
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toLowerCase() === "none") return "none";
  if (trimmed.toLowerCase() === "currentcolor") return resolveInheritedColor(node, textColor);
  const direct = customColor(trimmed);
  if (direct) return direct;
  // Riferimento a risorsa o campione con colore di ripiego (`url(#id) #rrggbb`).
  const fallbackMatch = /#[0-9a-fA-F]{3,6}\b/.exec(trimmed);
  if (fallbackMatch) {
    const fallback = customColor(fallbackMatch[0]);
    if (fallback) return fallback;
  }
  return "none";
}

/// Legge riempimento, contorno e spessore dall'oggetto visibile e non bloccato
/// più in alto sotto `point` (anche dentro un gruppo). Su vuoto o immagine rende `null`.
export function readEyedropperSample(
  model: DocumentModel,
  index: SceneIndex,
  point: Point,
  tolerance: number,
  textColor = "#000000",
): EyedropperSample | null {
  const unit = index.deepAt(point, tolerance);
  if (unit === null) return null;
  if (unit.node.details?.role === "image") return null;

  const look = lookOf(model, [unit]);
  const fill = normalizeEyedropperPaint(look.fill.value, unit.node, textColor);
  const stroke = normalizeEyedropperPaint(look.stroke.value, unit.node, textColor);
  const strokeWidth = look.width.value !== null && Number.isFinite(look.width.value) && look.width.value > 0
    ? look.width.value
    : null;

  if (fill === "none" && stroke === "none" && strokeWidth === null) return null;
  return { unit, fill, stroke, strokeWidth };
}

/// Vero se `unit` o un suo contenitore appartiene alle chiavi della selezione `selection`.
export function unitInsideSelection(unit: Unit, selection: readonly string[]): boolean {
  if (selection.length === 0) return false;
  const selected = new Set(selection);
  if (selected.has(unit.key)) return true;
  let parent = unit.node.parent;
  while (parent !== null) {
    const id = plainAttributes(parent).get("id");
    if (id && selected.has(id)) return true;
    parent = parent.parent;
  }
  return false;
}

/// Applica il campione letto dal contagocce secondo la regola di `svzDrop`.
export function applyEyedropperSample(
  target: EyedropperApplyTarget,
  sample: EyedropperSample | null,
): EyedropperOutcome {
  if (sample === null) {
    target.announce(t("draw.cornice.eyedropper.empty"));
    return "empty";
  }
  if (target.selection.length > 0 && !target.isInsideSelection(sample.unit)) {
    target.applyToSelection(sample);
    target.announce(t("draw.cornice.eyedropper.applied"));
    return "applied-to-selection";
  }
  const color = sample.stroke !== "none" ? sample.stroke : (sample.fill !== "none" ? sample.fill : null);
  const fillMode: EyedropperFillMode = sample.fill === "none" ? "empty" : "solid";
  target.applyToDrawingStyle({ color, fillMode, strokeWidth: sample.strokeWidth });
  if (color !== null) {
    target.announce(t("draw.cornice.eyedropper.picked", { color }));
  }
  return "picked-for-style";
}
