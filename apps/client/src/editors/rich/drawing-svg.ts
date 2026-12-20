// La misura, la tavola vuota e il PNG di ripiego di un disegno di FubDraw in
// un documento: senza il motore del testo, così li usano i due editor.

import { rasterize } from "../spatial/tools/png";

/// La tavola di un disegno nuovo: 12 × 8 cm in pixel CSS.
export const NEW_DRAWING_PX = { w: 454, h: 302 } as const;
/// Punti tipografici per pixel CSS.
export const PT = 3 / 4;
/// L'editor non sta in meno di così, anche sopra un disegno piccolo.
export const EDITOR_MIN_PX = { w: 720, h: 480 } as const;
/// Un PNG trasparente di un pixel: il ripiego quando il browser non disegna.
export const BLANK_PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGBgAAAABQABpfZFQAAAAABJRU5ErkJggg==";

/// Il documento nuovo dell'editor dei disegni, alla misura di una tavola nel
/// documento: radice, titolo, carta e «Livello 1».
export function blankDrawingSvg(): string {
  const { w, h } = NEW_DRAWING_PX;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">`,
    "  <title></title>",
    `  <rect id="fub-paper" fub:role="paper" x="0" y="0" width="${w}" height="${h}" fill="#ffffff"/>`,
    '  <g id="livello-1" fub:layer="Livello 1">',
    "  </g>",
    "</svg>",
    "",
  ].join("\n");
}

/// Punti per unità delle misure di un SVG.
const UNITS: Readonly<Record<string, number>> = { "": PT, px: PT, pt: 1, pc: 12, in: 72, cm: 72 / 2.54, mm: 72 / 25.4 };

function length(value: string | null): number | null {
  const match = value?.trim().match(/^([0-9]*\.?[0-9]+(?:e[+-]?[0-9]+)?)\s*([a-z]*)$/i);
  if (!match) return null;
  const unit = UNITS[match[2]!.toLowerCase()];
  const number = Number(match[1]);
  return unit === undefined || !(number > 0) ? null : number * unit;
}

/// La misura in punti di un documento SVG: `width` e `height` della radice,
/// o la sua `viewBox` in pixel. `null` se non è un SVG o non ha misura.
export function drawingSize(svg: string): { w: number; h: number } | null {
  let root: Element | null;
  try {
    root = new DOMParser().parseFromString(svg, "image/svg+xml").documentElement;
  } catch {
    return null;
  }
  if (!root || root.localName !== "svg" || root.namespaceURI !== "http://www.w3.org/2000/svg") return null;
  const box = root.getAttribute("viewBox")?.trim().split(/[\s,]+/).map(Number);
  const boxed = box && box.length === 4 && box[2]! > 0 && box[3]! > 0 ? { w: box[2]! * PT, h: box[3]! * PT } : null;
  const w = length(root.getAttribute("width")) ?? boxed?.w ?? null;
  const h = length(root.getAttribute("height")) ?? boxed?.h ?? null;
  if (w === null || h === null) return null;
  return { w: Math.round(w * 100) / 100, h: Math.round(h * 100) / 100 };
}

/// Il PNG di ripiego, in base64, dal browser.
export async function browserPng(svg: string): Promise<string | null> {
  const blob = await rasterize(svg);
  if (!blob) return null;
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
