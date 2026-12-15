// Lo stile con cui nasce una forma nuova nel disegno (Piano 8 T23, regola di
// `svkPaintAttrs`, `PLAN-ui/sorgenti/svg-v28.js` 143).
//
// Funzione pura condivisa dalle tre strade di creazione: il gesto del motore
// (`motore/gesti.ts`), il gesto del client (`tools/editor/selection-gestures.ts`)
// e l'inserimento da tastiera (`tools/editor/inserts.ts`).

import type { DrawingStyle, DrawingTool } from "../../../host/contract";
import type { ShapeStyle, ShapeTool } from "../tools/shapes";
import type { Riempimento } from "../tools/editor/types";

export const TINTA_OPACITY = 0.14;

export interface StileFormaInput {
  readonly color: string;
  readonly width: number;
  readonly shapeFill: Riempimento;
  readonly fillOpacity?: number;
  readonly strokeOpacity?: number;
  readonly fillColor?: string | null;
  readonly strokeNone?: boolean;
  readonly fullWorkspace?: boolean;
  readonly isPdfFolio?: boolean;
}

const ENGINE_SHAPES: ReadonlySet<string> = new Set([
  "rectangle",
  "roundedRectangle",
  "ellipse",
  "polygon",
  "star",
]);

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function clampUnit(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return 1;
  return Math.max(0, Math.min(1, value));
}

function isNonePaint(value: string | null | undefined): boolean {
  return typeof value === "string" && value.trim().toLowerCase() === "none";
}

/// Vero se `tool` è una delle cinque forme chiuse che prendono Vuoto / Tinta / Pieno.
export function formaConRiempimento(tool: DrawingTool | ShapeTool | string): boolean {
  if (typeof tool === "string") {
    return tool === "rect" || tool === "roundedRect" || tool === "ellipse" || tool === "polygon" || tool === "star";
  }
  return ENGINE_SHAPES.has(tool.engine.id);
}

/// Vero se lo strumento in mano disegna una forma chiusa: quello del motore
/// (`motoreTool`, un id come `rectangle`) se c'è, altrimenti quello di Fub.
export function strumentoConRiempimento(tool: string, motoreTool: string | null | undefined): boolean {
  return motoreTool ? ENGINE_SHAPES.has(motoreTool) : formaConRiempimento(tool);
}

/// Stile per `DrawingStyle` del motore (`motore/gesti.ts`, `baseDelGesto`).
export function stilePerMotore(tool: DrawingTool, input: StileFormaInput): DrawingStyle {
  const fillAlpha = clampUnit(input.fillOpacity);
  const strokeAlpha = clampUnit(input.strokeOpacity);
  const stroke = input.fullWorkspace && input.strokeNone ? "none" : input.color;
  const strokeOpacity = stroke !== "none" && strokeAlpha < 1 ? round3(strokeAlpha) : undefined;
  const fillColor = input.fullWorkspace && input.fillColor ? input.fillColor : input.color;
  // Il motore vuole `fill: null` per nessun riempimento: «none» non è un
  // colore che sa leggere, da qualunque parte arrivi.
  const fillNone = isNonePaint(fillColor);

  if (input.isPdfFolio || !formaConRiempimento(tool) || input.shapeFill === "vuoto" || fillNone) {
    return {
      stroke,
      width: input.width,
      fill: null,
      ...(strokeOpacity !== undefined ? { stroke_opacity: strokeOpacity } : {}),
    };
  }

  const effectiveFillAlpha = round3((input.shapeFill === "tinta" ? TINTA_OPACITY : 1) * fillAlpha);
  return {
    stroke,
    width: input.width,
    fill: fillColor,
    ...(effectiveFillAlpha < 1 ? { fill_opacity: effectiveFillAlpha } : {}),
    ...(strokeOpacity !== undefined ? { stroke_opacity: strokeOpacity } : {}),
  };
}

/// Stile per `shapeElem` del client (`selection-gestures.ts` e `inserts.ts`).
export function stilePerFormaClient(tool: ShapeTool, input: StileFormaInput): ShapeStyle {
  // La copertura dei PDF e le annotazioni sul foglio PDF restano identiche a oggi.
  if (tool === "cover" || input.isPdfFolio || !formaConRiempimento(tool)) {
    return { color: input.color, width: input.width };
  }
  const fillAlpha = clampUnit(input.fillOpacity);
  const strokeAlpha = clampUnit(input.strokeOpacity);
  const strokeOpacity = strokeAlpha < 1 ? round3(strokeAlpha) : undefined;
  const fullFillNone = input.fullWorkspace === true && isNonePaint(input.fillColor);

  if (input.shapeFill === "vuoto" || fullFillNone) {
    return {
      color: input.color,
      width: input.width,
      fill: "none",
      ...(strokeOpacity !== undefined ? { strokeOpacity } : {}),
    };
  }

  const fillColor = (input.fullWorkspace && input.fillColor) ? input.fillColor : input.color;
  const effectiveFillAlpha = round3((input.shapeFill === "tinta" ? TINTA_OPACITY : 1) * fillAlpha);
  return {
    color: input.color,
    width: input.width,
    fill: fillColor,
    ...(effectiveFillAlpha < 1 ? { fillOpacity: effectiveFillAlpha } : {}),
    ...(strokeOpacity !== undefined ? { strokeOpacity } : {}),
  };
}
