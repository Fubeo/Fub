// Unità, conversioni, passi e limiti dello spessore del tratto (Piano 8 T11, T18),
// fedele a `PLAN-ui/sorgenti/svg-v27.js` (`svzTo`, `svzFrom`, `svzWStep`, `svzWSet`, `svzNum`).

import type { Workspace } from "../registry";

export type WidthUnit = "pt" | "px" | "mm";

export const WIDTH_UNITS: readonly WidthUnit[] = ["pt", "px", "mm"];

export const DEFAULT_WIDTH_UNIT: Readonly<Record<Workspace, WidthUnit>> = {
  simple: "px",
  full: "pt",
};

export const DEFAULT_MINE_WIDTHS: readonly number[] = [0.5, 1, 2, 4, 8, 16];

export const WIDTH_UNIT_MIN = 0.01;
export const WIDTH_UNIT_MAX = 1000;

export function isWidthUnit(value: unknown): value is WidthUnit {
  return value === "pt" || value === "px" || value === "mm";
}

/// Cicla l'unità: `pt → px → mm → pt`.
export function nextWidthUnit(unit: WidthUnit): WidthUnit {
  const i = WIDTH_UNITS.indexOf(unit);
  return WIDTH_UNITS[(i + 1) % WIDTH_UNITS.length]!;
}

/// Converte uno spessore in pixel della scena verso l'unità scelta (`svzTo`).
export function pxToUnit(px: number, unit: WidthUnit): number {
  if (unit === "pt") return px * 0.75;
  if (unit === "mm") return (px * 25.4) / 96;
  return px;
}

/// Converte uno spessore nell'unità scelta verso pixel della scena (`svzFrom`).
export function unitToPx(value: number, unit: WidthUnit): number {
  if (unit === "pt") return value / 0.75;
  if (unit === "mm") return (value * 96) / 25.4;
  return value;
}

/// Passo delle frecce sullo spessore (`svzWStep`).
export function widthStep(valueInUnit: number, shift = false): number {
  const base = valueInUnit < 1 ? 0.1 : valueInUnit < 10 ? 0.5 : valueInUnit < 100 ? 1 : 10;
  return shift ? base * 10 : base;
}

/// Porta uno spessore in pixel entro i limiti (di serie `0.01..1000` nell'unità scelta)
/// arrotondato a 3 decimali (`svzWSet`).
export function clampWidthPx(
  px: number,
  unit: WidthUnit,
  bounds?: { readonly minPx: number; readonly maxPx: number },
): number {
  const lo = bounds ? bounds.minPx : unitToPx(WIDTH_UNIT_MIN, unit);
  const hi = bounds ? bounds.maxPx : unitToPx(WIDTH_UNIT_MAX, unit);
  const clamped = Math.max(lo, Math.min(hi, px));
  return Math.round(clamped * 1000) / 1000;
}

/// Formatta il numero dello spessore (al più 2 decimali, virgola decimale come `svzNum`).
export function formatWidthNumber(value: number): string {
  return String(Math.round(value * 100) / 100).replace(".", ",");
}

/// Formatta spessore + unità (es. `"2 px"`, `"1,5 pt"`).
export function formatWidthWithUnit(px: number, unit: WidthUnit): string {
  return `${formatWidthNumber(pxToUnit(px, unit))} ${unit}`;
}

/// Legge un numero scritto dall'utente (accetta sia virgola sia punto);
/// restituisce `null` se il testo non è un numero finito.
export function parseWidthInput(raw: string): number | null {
  const cleaned = raw.trim().replace(",", ".");
  if (!cleaned || !/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}
